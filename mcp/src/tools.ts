// The tools Ripple offers an agent (run B3, A2). Each one asks the running
// app over HTTP and returns a one-line summary plus JSON. USD values come as
// a low and a high end; every result names the scenario file it read from.
import type {
  AgentToolName,
  Comparison,
  CompareRow,
  CypherResult,
  HitDetail,
  HitRow,
  Meta,
  RunProgress,
  ScenarioMeta,
  ScenarioResults,
  ScenarioSettings,
  SettingsPreview,
} from "@ripple/shared";
import {
  AGENT_TEXT,
  API,
  FIX_TEXT,
  SAME_CHANGE_USD,
  agentCreatedSummary,
  agentCypherSummary,
  agentExplainSummary,
  agentFindSummary,
  agentFixOnFixText,
  agentListSummary,
  agentNotHitText,
  agentPreviewSummary,
  agentResultsSummary,
  agentRunningSummary,
  agentScenarioSummary,
  agentSettingsSummary,
  agentUnknownCountryText,
  expectedRunSeconds,
  fixRunCaps,
  formatLossPctRange,
  formatUsd,
  formatUsdChange,
  formatUsdRange,
  highEndNote,
  isExactRun,
  isHitThroughOthers,
  nextFixName,
  orderLabel,
  orderSplitParts,
  routeLabel,
} from "@ripple/shared";
import { RippleHttp, ToolError } from "./http.js";
import { findIndustries, resolveCountry } from "./industries.js";
import { RunTracker, type TrackedRun } from "./runs.js";
import { isServerWriteRefusal, isWriteQuery, MAX_ROWS } from "./cypher.js";
import {
  ToolInputError,
  onlyKeys,
  optionalEnum,
  optionalInteger,
  optionalObject,
  optionalString,
  requireObject,
  requireString,
  type Args,
} from "./validate.js";

export interface ToolResult {
  summary: string;
  data: unknown;
  /** The scenario or fix this call created, for the app's "Open". */
  createdId?: string | null;
}

export interface ToolContext {
  http: RippleHttp;
  runs: RunTracker;
  /** How long a run tool waits before handing back a runId: 50 s (shorter in tests). */
  waitMs: number;
  /** How often get_run polls a run this process did not start. */
  pollMs: number;
  cache: { meta?: Promise<Meta> };
}

export interface JsonSchema {
  type: "object";
  properties: Record<string, unknown>;
  required?: string[];
  additionalProperties: false;
}

export interface ToolDef {
  name: AgentToolName;
  /** True when the tool only reads. */
  readOnly: boolean;
  inputSchema: JsonSchema;
  run(ctx: ToolContext, args: Args): Promise<ToolResult>;
}

export const WAIT_MS = 50_000;
/** get_settings lists a setting's options only when there are this many or fewer. */
const MAX_OPTIONS = 12;

/* ----------------------------------------------------------- helpers */

const usd = (low: number, high: number) => ({ low, high, text: formatUsdRange(low, high) });
const share = (low: number, high: number) => ({ low, high, text: formatLossPctRange(low, high) });
const round3 = (value: number) => Math.round(value * 1000) / 1000;

function schema(properties: Record<string, unknown>, required: string[] = []): JsonSchema {
  return { type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false };
}

const SCENARIO_ID = { type: "string", description: "A scenario id from list_scenarios, for example taiwan-chips-40." };

export type ScenarioKind = "preset" | "comparison preset" | "user" | "fix";

/** A preset with the same shock as an earlier preset is offered as a comparison (the Thin chip stocks preset). */
export function kindOf(meta: ScenarioMeta, all: ScenarioMeta[]): ScenarioKind {
  if (meta.fix) return "fix";
  if (!meta.preset) return "user";
  const shock = JSON.stringify(meta.shock);
  const index = all.indexOf(meta);
  return all.some((other, k) => other.preset && k < index && JSON.stringify(other.shock) === shock) ? "comparison preset" : "preset";
}

function meta(ctx: ToolContext, tool: AgentToolName): Promise<Meta> {
  ctx.cache.meta ??= ctx.http.request<Meta>(tool, API.meta).catch((error: unknown) => {
    ctx.cache.meta = undefined;
    throw error;
  });
  return ctx.cache.meta;
}

function list(ctx: ToolContext, tool: AgentToolName): Promise<ScenarioMeta[]> {
  return ctx.http.request<ScenarioMeta[]>(tool, API.scenarios);
}

function results(ctx: ToolContext, tool: AgentToolName, id: string): Promise<ScenarioResults> {
  return ctx.http.request<ScenarioResults>(tool, API.results(id));
}

/** The headline numbers of a scenario, as get_summary returns them. */
export function summaryData(r: ScenarioResults) {
  const t = r.totals;
  return {
    scenarioId: r.scenario.id,
    name: r.scenario.name,
    file: r.scenario.path,
    shock: r.scenario.sentence,
    durationDays: t.durationDays,
    directHitUsd: { value: t.directHitUsd, text: formatUsd(t.directHitUsd) },
    knockOnLossUsd: usd(t.knockOnLowUsd, t.knockOnHighUsd),
    worldOutputChange: { low: -t.worldPctLow, high: -t.worldPctHigh, text: `${formatLossPctRange(t.worldPctLow, t.worldPctHigh)} during the shock` },
    industriesHit: t.industriesHitAny ?? t.hitIndustries,
    industriesOverUsd1MHighEnd: t.hitIndustries,
    countriesHit: t.hitCountries,
    effectByStep: orderSplitParts(t.orderSplit).map((part, k) => ({ step: part.label, lowUsd: t.orderSplit[k] ?? 0, share: round3(part.share) })),
    cutOffUsd: t.thresholdUsd,
    notTracedBelowCutOffUsd: usd(t.untracedLowUsd, t.untracedHighUsd),
    sentence: r.summary,
  };
}

function hitRowData(row: HitRow) {
  return {
    industryId: row.industryId,
    name: `${row.countryName} ${row.name}`,
    lossUsd: usd(row.lossLowUsd, row.lossHighUsd),
    shareOfOutput: share(row.lossLowPct, row.lossHighPct),
    firstShortDay: Math.round(row.firstShortDay),
    buysDirectlyFromShock: row.direct,
    hitMostlyThroughOthers: isHitThroughOthers(row),
  };
}

/** The outcome of a run tool: done, failed (a ToolError) or still running with a runId. */
async function runOutcome(ctx: ToolContext, tool: AgentToolName, run: TrackedRun, extra: Record<string, unknown> = {}): Promise<ToolResult> {
  if (run.error) throw run.error instanceof ToolError ? run.error : new ToolError(run.error.message);
  if (run.result) return doneOutcome(run.result, run.runId, ctx.runs.secondsTaken(run), extra);
  const progress = await ctx.http.request<RunProgress>(tool, API.progress(run.runId)).catch(() => null);
  const left = Math.max(0, Math.round(ctx.runs.secondsLeft(run)));
  return {
    summary: agentRunningSummary(progress?.round ?? 0, left),
    data: { runId: run.runId, status: "running", expectedSeconds: left, round: progress?.round ?? 0, industriesHitSoFar: progress?.industriesHit ?? 0 },
  };
}

function doneOutcome(result: ScenarioResults, runId: string, seconds: number, extra: Record<string, unknown> = {}): ToolResult {
  const s = result.scenario;
  return {
    summary: `${agentCreatedSummary(s.name, s.path, seconds)} ${agentScenarioSummary(s.name, result.totals)}`,
    data: { runId, status: "done", seconds: Math.round(seconds * 10) / 10, parentId: s.parentId, fix: s.fix, ...summaryData(result), ...extra },
    createdId: s.id,
  };
}

/** Checks a fix's shape before it goes to the server (the server checks it again). */
export function checkFixInput(fix: Record<string, unknown>): Record<string, unknown> {
  onlyKeys(fix, ["kind", "days", "share", "from", "to", "amountUsd"]);
  const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  switch (fix.kind) {
    case "stock":
      if (!finite(fix.days) || fix.days < 0 || fix.days > 365) throw new ToolInputError("A stock fix needs days from 0 to 365.");
      return { kind: "stock", days: fix.days };
    case "substitution":
      if (!finite(fix.share) || fix.share < 0 || fix.share > 1) throw new ToolInputError("A substitution fix needs share from 0 to 1 (0.25 is 25%).");
      return { kind: "substitution", share: fix.share };
    case "move":
      if (typeof fix.from !== "string" || typeof fix.to !== "string" || !finite(fix.amountUsd) || fix.amountUsd <= 0) {
        throw new ToolInputError("A move fix needs from and to (industry ids of direct buyers of the shocked industry) and amountUsd above 0.");
      }
      return { kind: "move", from: fix.from.toUpperCase(), to: fix.to.toUpperCase(), amountUsd: fix.amountUsd };
    default:
      throw new ToolInputError('fix.kind must be "stock", "substitution" or "move".');
  }
}

function changeRow(row: CompareRow) {
  return {
    industryId: row.id,
    name: `${row.countryName} ${row.name}`,
    changeUsd: { low: row.deltaLowUsd, high: row.deltaHighUsd, text: `${formatUsdChange(row.deltaLowUsd)} to ${formatUsdChange(row.deltaHighUsd)}` },
  };
}

/* ------------------------------------------------------------- tools */

export const TOOLS: ToolDef[] = [
  {
    name: "list_scenarios",
    readOnly: true,
    inputSchema: schema({}),
    async run(ctx, args) {
      onlyKeys(args, []);
      const all = await list(ctx, "list_scenarios");
      const scenarios = all.map((s) => ({
        id: s.id,
        name: s.name,
        file: s.path,
        kind: kindOf(s, all),
        parentId: s.parentId,
        shock: s.sentence,
        ...(s.fix ? { fix: s.fix } : {}),
      }));
      const count = (kind: ScenarioKind) => scenarios.filter((s) => s.kind === kind).length;
      return {
        summary: agentListSummary({ preset: count("preset"), comparison: count("comparison preset"), user: count("user"), fix: count("fix") }),
        data: { scenarios },
      };
    },
  },
  {
    name: "find_industry",
    readOnly: true,
    inputSchema: schema(
      {
        query: { type: "string", description: "Words from the industry's name, for example 'motor vehicles' or 'chips'." },
        country: { type: "string", description: "Optional country name or ISO3 code, for example 'Germany' or 'DEU'." },
      },
      ["query"],
    ),
    async run(ctx, args) {
      onlyKeys(args, ["query", "country"]);
      const query = requireString(args, "query");
      const countryText = optionalString(args, "country");
      const m = await meta(ctx, "find_industry");
      const country = countryText ? resolveCountry(m.countries, countryText) : null;
      if (countryText && !country) throw new ToolError(agentUnknownCountryText(countryText));
      const matches = findIndustries(m, query, country);
      const best = matches[0];
      return {
        summary: agentFindSummary(query, matches.length, best ? { label: best.name, id: best.id } : null),
        data: { file: m.baseFile, industries: matches },
      };
    },
  },
  {
    name: "get_summary",
    readOnly: true,
    inputSchema: schema({ scenarioId: SCENARIO_ID }, ["scenarioId"]),
    async run(ctx, args) {
      onlyKeys(args, ["scenarioId"]);
      const r = await results(ctx, "get_summary", requireString(args, "scenarioId"));
      return { summary: agentScenarioSummary(r.scenario.name, r.totals), data: summaryData(r) };
    },
  },
  {
    name: "get_results",
    readOnly: true,
    inputSchema: schema(
      {
        scenarioId: SCENARIO_ID,
        country: { type: "string", description: "Optional country name or ISO3 code: only that country's industries." },
        sort: { type: "string", enum: ["usd", "share"], description: "usd (default): by USD lost, low end. share: by share of the industry's output lost, low end." },
        limit: { type: "integer", minimum: 1, maximum: 50, description: "How many rows, 1 to 50 (default 10)." },
      },
      ["scenarioId"],
    ),
    async run(ctx, args) {
      onlyKeys(args, ["scenarioId", "country", "sort", "limit"]);
      const id = requireString(args, "scenarioId");
      const countryText = optionalString(args, "country");
      const sort = optionalEnum(args, "sort", ["usd", "share"] as const, "usd");
      const limit = optionalInteger(args, "limit", 1, 50, 10);
      let country: string | null = null;
      if (countryText) {
        const found = resolveCountry((await meta(ctx, "get_results")).countries, countryText);
        if (!found) throw new ToolError(agentUnknownCountryText(countryText));
        country = found.iso3;
      }
      const r = await results(ctx, "get_results", id);
      const rows = r.hits
        .filter((row) => country === null || row.country === country)
        .sort((a, b) => (sort === "share" ? b.lossLowPct - a.lossLowPct : b.lossLowUsd - a.lossLowUsd) || a.industryId.localeCompare(b.industryId))
        .slice(0, limit);
      const first = rows[0];
      return {
        summary: agentResultsSummary(
          rows.length,
          first ? { label: `${first.countryName} ${first.name}`, lowUsd: first.lossLowUsd, highUsd: first.lossHighUsd, pctLow: first.lossLowPct, pctHigh: first.lossHighPct } : null,
          sort,
        ),
        data: { scenarioId: r.scenario.id, file: r.scenario.path, country, sort, durationDays: r.totals.durationDays, industries: rows.map(hitRowData) },
      };
    },
  },
  {
    name: "explain_industry",
    readOnly: true,
    inputSchema: schema(
      {
        scenarioId: SCENARIO_ID,
        industryId: { type: "string", description: "An industry id from find_industry, for example DEU_C29." },
      },
      ["scenarioId", "industryId"],
    ),
    async run(ctx, args) {
      onlyKeys(args, ["scenarioId", "industryId"]);
      const id = requireString(args, "scenarioId");
      const industryId = requireString(args, "industryId").toUpperCase();
      const r = await results(ctx, "explain_industry", id);
      let detail: HitDetail;
      try {
        detail = await ctx.http.request<HitDetail>("explain_industry", API.hit(id, industryId));
      } catch (error) {
        if (error instanceof ToolError && error.status === 404) throw new ToolError(agentNotHitText(industryId, id));
        throw error;
      }
      const row = detail.row;
      const label = `${row.countryName} ${row.name}`;
      const routes = detail.paths.map((path) => ({
        route: routeLabel(path.chain),
        industryIds: path.chain.map((node) => node.id),
        lowUsd: path.usd,
        share: round3(path.share),
        startDay: path.startDay,
      }));
      const top = routes[0];
      return {
        summary: agentExplainSummary(label, row.lossLowUsd, row.lossHighUsd, row.firstShortDay, top ? { label: top.route, share: top.share } : null),
        data: {
          scenarioId: id,
          file: r.scenario.path,
          industryId,
          name: label,
          rank: detail.rank,
          lossUsd: usd(row.lossLowUsd, row.lossHighUsd),
          shareOfOutput: share(row.lossLowPct, row.lossHighPct),
          firstShortDay: Math.round(row.firstShortDay),
          mostLossFromDay: Math.round(row.startDay),
          whyHighEnd: highEndNote(row),
          criticalInput: row.highReason,
          buysDirectlyFromShock: r.firstHop.some((hop) => hop.industryId === industryId),
          mainStep: orderLabel(row.mainOrder),
          routes,
          otherRoutesShare: round3(detail.otherShare),
          sentence: detail.sentence,
          cypher: { query: detail.cypher.query, params: detail.cypher.params, ms: detail.cypher.ms },
        },
      };
    },
  },
  {
    name: "get_settings",
    readOnly: true,
    inputSchema: schema({ scenarioId: SCENARIO_ID }, ["scenarioId"]),
    async run(ctx, args) {
      onlyKeys(args, ["scenarioId"]);
      const id = requireString(args, "scenarioId");
      const s = await ctx.http.request<ScenarioSettings>("get_settings", API.scenarioSettings(id));
      const scenario = (await list(ctx, "get_settings")).find((entry) => entry.id === s.scenarioId);
      const effective = new Map(s.effective.map((e) => [e.id, e]));
      const settings = s.schema
        .filter((d) => d.applies)
        .map((d) => {
          const e = effective.get(d.id);
          return {
            id: d.id,
            label: d.label,
            type: d.type,
            section: d.section,
            value: e?.value ?? d.default,
            default: d.default,
            setBy: e?.setBy ?? "default",
            ...(d.min !== undefined ? { min: d.min } : {}),
            ...(d.max !== undefined ? { max: d.max } : {}),
            ...(d.unit ? { unit: d.unit } : {}),
            // Long lists (every country for destinations) are left out; ISO3 codes or "all" are the values.
            ...(d.options && d.options.length <= MAX_OPTIONS ? { options: d.options.map((o) => o.value) } : {}),
            ...(e?.options ? { stockOptions: e.options.map((o) => ({ name: o.name, days: o.days })) } : {}),
          };
        });
      return {
        summary: agentSettingsSummary(settings.length),
        data: { scenarioId: s.scenarioId, file: scenario?.path ?? null, nameOfNextRun: s.name, exposure: s.exposure ?? null, settings },
      };
    },
  },
  {
    name: "preview_settings",
    readOnly: true,
    inputSchema: schema(
      {
        scenarioId: SCENARIO_ID,
        patch: { type: "object", description: "Changes keyed by setting id, for example {\"shock.cut\": 1, \"shock.durationDays\": 90}." },
      },
      ["scenarioId", "patch"],
    ),
    async run(ctx, args) {
      onlyKeys(args, ["scenarioId", "patch"]);
      const id = requireString(args, "scenarioId");
      const patch = requireObject(args, "patch");
      if (Object.keys(patch).length === 0) throw new ToolInputError(AGENT_TEXT.emptyPatch);
      const p = await ctx.http.request<SettingsPreview>("preview_settings", API.settingsPreview(id), { method: "POST", body: { patch } });
      return {
        summary: agentPreviewSummary(p.changes),
        data: { scenarioId: id, valid: true, changes: p.changes, shock: p.shock, caps: p.caps, nameOfRun: p.name, exposure: p.exposure ?? null },
      };
    },
  },
  {
    name: "create_scenario",
    readOnly: false,
    inputSchema: schema(
      {
        baseScenarioId: { type: "string", description: "The scenario whose settings the new one starts from, for example taiwan-chips-40." },
        patch: { type: "object", description: "Changes keyed by setting id, as for preview_settings." },
      },
      ["baseScenarioId", "patch"],
    ),
    async run(ctx, args) {
      onlyKeys(args, ["baseScenarioId", "patch"]);
      const base = requireString(args, "baseScenarioId");
      const patch = requireObject(args, "patch");
      if (Object.keys(patch).length === 0) throw new ToolInputError(AGENT_TEXT.emptyPatch);
      const runId = ctx.runs.newRunId();
      const work = ctx.http.request<ScenarioResults>("create_scenario", API.settingsRun(base), { method: "POST", body: { patch, runId } });
      const run = ctx.runs.start(runId, expectedRunSeconds(patch["caps.thresholdUsd"] === 0), work);
      await ctx.runs.wait(run, ctx.waitMs);
      return runOutcome(ctx, "create_scenario", run);
    },
  },
  {
    name: "test_fix",
    readOnly: false,
    inputSchema: schema(
      {
        scenarioId: { type: "string", description: "The baseline scenario to fix, for example taiwan-chips-40." },
        fix: {
          type: "object",
          description:
            'One of {"kind": "stock", "days": 60}, {"kind": "substitution", "share": 0.25} or {"kind": "move", "from": "SGP_C26", "to": "USA_C29", "amountUsd": 100000000}.',
        },
      },
      ["scenarioId", "fix"],
    ),
    async run(ctx, args) {
      onlyKeys(args, ["scenarioId", "fix"]);
      const id = requireString(args, "scenarioId");
      const fix = checkFixInput(requireObject(args, "fix"));
      const all = await list(ctx, "test_fix");
      const baseline = all.find((s) => s.id === id);
      if (!baseline) throw new ToolError(`Unknown scenario ${id}`);
      if (baseline.fix && baseline.parentId) throw new ToolError(agentFixOnFixText(id, baseline.parentId));
      if (all.filter((s) => s.parentId === id && s.fix).length >= 3) throw new ToolError(FIX_TEXT.max);
      const name = nextFixName(baseline.file, all.map((s) => s.id));
      const runId = ctx.runs.newRunId();
      const work = ctx.http.request<ScenarioResults>("test_fix", API.fix(id), { method: "POST", body: { name, fix, runId } });
      const run = ctx.runs.start(runId, expectedRunSeconds(isExactRun(fixRunCaps(baseline.caps))), work);
      await ctx.runs.wait(run, ctx.waitMs);
      return runOutcome(ctx, "test_fix", run, { baselineId: id });
    },
  },
  {
    name: "get_run",
    readOnly: true,
    inputSchema: schema({ runId: { type: "string", description: "The runId create_scenario or test_fix returned." } }, ["runId"]),
    async run(ctx, args) {
      onlyKeys(args, ["runId"]);
      const runId = requireString(args, "runId");
      const tracked = ctx.runs.get(runId);
      if (tracked) {
        await ctx.runs.wait(tracked, ctx.waitMs);
        return runOutcome(ctx, "get_run", tracked);
      }
      // A run another session of this server started: follow the app's progress.
      const until = Date.now() + ctx.waitMs;
      for (;;) {
        let progress: RunProgress;
        try {
          progress = await ctx.http.request<RunProgress>("get_run", API.progress(runId));
        } catch (error) {
          if (error instanceof ToolError && error.status === 404) throw new ToolError(AGENT_TEXT.unknownRun);
          throw error;
        }
        if (progress.stage === "error") throw new ToolError(progress.message ?? AGENT_TEXT.failed);
        if (progress.stage === "done" && progress.scenarioId) {
          return doneOutcome(await results(ctx, "get_run", progress.scenarioId), runId, progress.elapsedMs / 1000);
        }
        if (Date.now() + ctx.pollMs > until) {
          return { summary: agentRunningSummary(progress.round, 0), data: { runId, status: "running", round: progress.round, industriesHitSoFar: progress.industriesHit } };
        }
        await new Promise((resolve) => setTimeout(resolve, ctx.pollMs));
      }
    },
  },
  {
    name: "compare",
    readOnly: true,
    inputSchema: schema(
      {
        baselineId: { type: "string", description: "The baseline scenario id." },
        fixId: { type: "string", description: "The fix (or other scenario) to compare with it." },
      },
      ["baselineId", "fixId"],
    ),
    async run(ctx, args) {
      onlyKeys(args, ["baselineId", "fixId"]);
      const a = requireString(args, "baselineId");
      const b = requireString(args, "fixId");
      const c = await ctx.http.request<Comparison>("compare", API.compare(a, b));
      const better = c.industries.filter((row) => row.deltaLowUsd <= -SAME_CHANGE_USD);
      const worse = c.industries.filter((row) => row.deltaLowUsd >= SAME_CHANGE_USD);
      return {
        summary: c.sentence,
        data: {
          baselineId: c.a.id,
          fixId: c.b.id,
          files: { baseline: c.a.path, fix: c.b.path },
          fix: c.b.fix,
          sentence: c.sentence,
          knockOnChangeUsd: { low: c.world.deltaLowUsd, high: c.world.deltaHighUsd, text: `${formatUsdChange(c.world.deltaLowUsd)} to ${formatUsdChange(c.world.deltaHighUsd)}` },
          baselineKnockOnUsd: usd(c.world.baseLowUsd, c.world.baseHighUsd),
          fixKnockOnUsd: usd(c.world.fixLowUsd, c.world.fixHighUsd),
          worldShareChangePp: { low: c.world.deltaLowPp, high: c.world.deltaHighPp },
          industriesBetter: better.length,
          industriesWorse: worse.length,
          largestGainers: [...better].sort((x, y) => x.deltaLowUsd - y.deltaLowUsd).slice(0, 5).map(changeRow),
          largestLosers: [...worse].sort((x, y) => y.deltaLowUsd - x.deltaLowUsd).slice(0, 5).map(changeRow),
        },
      };
    },
  },
  {
    name: "run_cypher",
    readOnly: true,
    inputSchema: schema(
      {
        scenarioId: SCENARIO_ID,
        query: { type: "string", description: "A read-only Cypher query." },
        params: { type: "object", description: "Optional query parameters, for example {\"target\": \"DEU_C29\"}." },
      },
      ["scenarioId", "query"],
    ),
    async run(ctx, args) {
      onlyKeys(args, ["scenarioId", "query", "params"]);
      const id = requireString(args, "scenarioId");
      const query = requireString(args, "query");
      const params = optionalObject(args, "params");
      if (isWriteQuery(query)) throw new ToolError(AGENT_TEXT.cypherReadOnly);
      const result = await ctx.http.request<CypherResult>("run_cypher", API.cypher(id), { method: "POST", body: { query, params } });
      if (result.error) throw new ToolError(isServerWriteRefusal(result.error) ? AGENT_TEXT.cypherReadOnly : result.error);
      const scenario = (await list(ctx, "run_cypher")).find((entry) => entry.id === id);
      const rows = result.rows.slice(0, MAX_ROWS);
      return {
        summary: agentCypherSummary(rows.length, result.rows.length, result.ms),
        data: { scenarioId: id, file: scenario?.path ?? result.file, columns: result.columns, rows, rowCount: result.rows.length, truncated: rows.length < result.rows.length, ms: result.ms },
      };
    },
  },
];

export function toolByName(name: string): ToolDef | undefined {
  return TOOLS.find((tool) => tool.name === name);
}
