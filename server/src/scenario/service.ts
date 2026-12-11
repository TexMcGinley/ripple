// The scenario use cases behind the HTTP routes: create, read results, detail,
// read-only Cypher, fix and compare. New scenarios and fixes run the Cypher
// engine inside their own store; results are read back from the store with
// Cypher and cached. Stores made before the Cypher engine are read through
// the TypeScript engine, which gives their old numbers.
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import type {
  CountryFocus,
  IndustryRoute,
  Assumptions,
  Comparison,
  CompareRow,
  CountryTotal,
  CypherResult,
  ExportersResult,
  Fix,
  HitDetail,
  HitRow,
  IndustryExposure,
  Indicators,
  Meta,
  RunCaps,
  ScenarioMeta,
  RoundReach,
  RunProgress,
  ScenarioSettings,
  SettingPatch,
  SettingsContext,
  SettingsPreview,
  SettingsSchema,
  UpstreamResult,
  ScenarioResults,
  Shock,
  StockRule,
} from "@ripple/shared";
import { buildModel, runScenario, type Model } from "@ripple/engine";
import {
  COMPARE_WORLD_LABEL,
  withStockFloors,
  agentBusyText,
  applySettingPatch,
  checkRunCaps,
  cloneAssumptions,
  compareSentence,
  defaultAssumptions,
  defaultRunCaps,
  effectiveSettings,
  expectedRunSeconds,
  fixRunCaps,
  fixSettingPatch,
  FIX_TEXT,
  isExactRun,
  moveFixOf,
  previewSettings as buildSettingsPreview,
  readableScenarioName,
  settingSchema,
  uniqueScenarioName,
  validateSettingPatch,
} from "@ripple/shared";
import type { BaseData } from "../data/types.js";
import type { StaticData } from "../data/static.js";
import { exportersResult, indicatorsResult, metaFromData } from "../data/static.js";
import { ScenarioRegistry } from "./registry.js";
import { loadPresets, type PresetBundle } from "./presets.js";
import { newScenarioPaths, shockSentenceFor, sourceIndustryId as sourceIdOf } from "./meta.js";
import { buildScenarioResults, buildWritePayload, scenarioNodeFor } from "./results.js";
import { buildHitDetail, PATH_QUERY } from "./paths.js";
import { ScenarioStoreRegistry, type StoreAccess } from "../store/registry.js";
import type { EngineProgress } from "../store/protocol.js";
import { pathQuery, UPSTREAM_QUERY } from "../store/child/engine-queries.mjs";

/**
 * Trace upstream as the Cypher tab shows it (run B4, T5): the links, order
 * and limit of UPSTREAM_QUERY, read as the supplier's country and industry
 * name (stored on the Country and Industry nodes) and the USD it passed on,
 * rounded. The id comes last, for the tour's top answer.
 */
export const UPSTREAM_SHOWN_QUERY =
  "MATCH (s:Industry)-[r:SUPPLIES|SHOCK_LINK]->(k:Industry {id: $target}) WHERE s <> k " +
  "WITH s, coalesce(r.lost_low_usd, 0.0) AS usd WHERE usd >= 10000.0 " +
  "MATCH (c:Country {iso3: s.country}) " +
  "RETURN c.name + ' ' + s.name AS supplier, round(usd) AS usdLost, s.id AS id " +
  "ORDER BY usdLost DESC LIMIT 3";
import { APP_THRESHOLD_USD, buildRunInput, stockOverrides } from "./run-input.js";
import { readStoreOutcome, readStoreRounds, SCENARIO_QUERY } from "./store-results.js";
import { focusChains, reachRound, type IndustryNames } from "./reach.js";
import { assembleResults } from "./assemble.js";
import { countryExposure, shockExposure, warmExposure } from "../data/exposure.js";

/** "cypher" (default): runs in the scenario store. "typescript": the old engine, kept as a fallback. */
export type EngineKind = "cypher" | "typescript";

const PROGRESS_KEEP_MS = 5 * 60_000;
/** Industries country focus adds to the ripple graph. */
export const FOCUS_INDUSTRIES = 15;

export interface ScenarioServiceOptions {
  root: string;
  base: BaseData;
  baseStorePath: string;
  scenariosDir: string;
  registryPath: string;
  presetsPath: string;
  childScript: string;
  staticData: StaticData;
  maxChildren?: number;
  dataVersion?: string;
  registry?: ScenarioRegistry;
  presets?: PresetBundle;
  /** Default days of stock (data/model/stock_cover.json), offered to new scenarios. */
  stockRules?: StockRule[];
  /** Default assumptions to compare settings against (tests and unusual bases). */
  defaults?: { industry: Assumptions; product: Assumptions };
  engine?: EngineKind;
  /** Pruning threshold for scenarios made in the app. */
  thresholdUsd?: number;
}

interface RunCacheEntry {
  results: ScenarioResults;
  /** True when the results were read from a store the Cypher engine computed. */
  fromStore: boolean;
  /** Rounds with their REACHED lists, read once on request. */
  rounds?: RoundReach[];
}

export class NotFoundError extends Error {}
export class BadRequestError extends Error {}

/** The request is valid but the server refuses it (for example deleting a preset). */
export class ForbiddenError extends Error {}

/** A run is already going: one run at a time (run B3). Answered with 409. */
export class BusyError extends Error {}

const WRITE_KEYWORDS = /\b(CREATE|MERGE|SET|DELETE|DETACH|REMOVE|DROP|LOAD|FOREACH|CALL)\b/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export class ScenarioService {
  readonly model: Model;
  readonly base: BaseData;
  private readonly root: string;
  private readonly baseStorePath: string;
  private readonly scenariosDir: string;
  private readonly dataVersion: string;
  private readonly registry: ScenarioRegistry;
  private readonly presets: PresetBundle;
  private readonly stores: ScenarioStoreRegistry;
  private readonly staticData: StaticData;
  private readonly stockRules: StockRule[];
  private readonly defaults: { industry: Assumptions; product: Assumptions };
  private readonly engine: EngineKind;
  private readonly thresholdUsd: number;
  private readonly cache = new Map<string, RunCacheEntry>();
  private readonly reading = new Map<string, Promise<RunCacheEntry>>();
  private readonly progressById = new Map<string, RunProgress>();
  private readonly names: IndustryNames;
  /** The run going now, if any: one run at a time, for the app and agents alike. */
  private active: { startedMs: number; expectedSeconds: number } | null = null;

  constructor(options: ScenarioServiceOptions) {
    this.root = options.root;
    this.base = options.base;
    this.baseStorePath = options.baseStorePath;
    this.scenariosDir = options.scenariosDir;
    this.dataVersion = options.dataVersion ?? "v1";
    this.staticData = options.staticData;
    this.stockRules = options.stockRules ?? [];
    const baseDefaults = defaultAssumptions();
    const withStock = (assumptions: Assumptions): Assumptions => ({
      ...cloneAssumptions(assumptions),
      ...(this.stockRules.length > 0 ? { stock: this.stockRules.map((rule) => ({ ...rule })) } : {}),
    });
    this.defaults = options.defaults
      ? {
          industry: withStock(options.defaults.industry),
          product: withStock(options.defaults.product),
        }
      : { industry: withStock(baseDefaults), product: withStock(baseDefaults) };
    this.engine = options.engine ?? (process.env.RIPPLE_ENGINE === "typescript" ? "typescript" : "cypher");
    this.thresholdUsd = options.thresholdUsd ?? APP_THRESHOLD_USD;
    this.model = buildModel(options.base.input);
    warmExposure(options.base);
    this.names = new Map(options.base.industries.map((row) => [row.id, { name: row.name, countryName: row.countryName }]));
    this.registry = options.registry ?? new ScenarioRegistry(options.registryPath);
    this.presets = options.presets ?? loadPresets(options.presetsPath, options.base);
    this.stores = new ScenarioStoreRegistry({
      childScript: options.childScript,
      baseSource: options.baseStorePath,
      maxChildren: options.maxChildren,
    });
  }

  liveStoreCount(): number {
    return this.stores.liveCount();
  }

  liveStoreFiles(): string[] {
    return this.stores.liveFiles();
  }

  /** Timings from the most recent scenario store write (measurement only). */
  lastWriteTimings() {
    return this.stores.lastWriteTimings();
  }

  closeAll(): Promise<void> {
    return this.stores.closeAll();
  }

  listScenarios(): ScenarioMeta[] {
    return [...this.presets.metas, ...this.registry.list()];
  }

  meta(): Meta {
    return metaFromData(this.base, this.presets.infos, this.staticData, this.stockRules);
  }

  /** Latest progress of a run the app started with this id, or null. */
  progress(runId: string): RunProgress | null {
    return this.progressById.get(runId) ?? null;
  }

  /** The settings schema, shown for the first preset or a neutral default shock. */
  settingsSchema(): SettingsSchema {
    const preset = this.presets.metas[0];
    const ctx = preset
      ? this.contextFor(preset.shock, preset.assumptions, preset.caps)
      : this.contextFor(this.defaultShock(), cloneAssumptions(this.defaults.industry), undefined);
    return { schema: settingSchema(ctx) };
  }

  /** Effective settings for one scenario, with basis and set-by. */
  settings(id: string): ScenarioSettings {
    const meta = this.findMeta(id);
    const ctx = this.contextFor(meta.shock, meta.assumptions, meta.caps);
    const name = uniqueScenarioName(readableScenarioName(meta.shock, meta.assumptions, ctx), this.usedNames());
    return {
      scenarioId: meta.id,
      name,
      schema: settingSchema(ctx),
      effective: effectiveSettings(ctx),
      exposure: shockExposure(meta.shock, this.base),
    };
  }

  /** Apply a patch keyed by setting ids and return effective values and plain-language changes. */
  previewSettings(id: string, patch: SettingPatch): SettingsPreview {
    const meta = this.findMeta(id);
    const ctx = this.contextFor(meta.shock, meta.assumptions, meta.caps);
    this.checkPatch(ctx, patch);
    const preview = buildSettingsPreview(ctx, patch);
    preview.name = uniqueScenarioName(preview.name, this.usedNames());
    preview.exposure = shockExposure(preview.shock, this.base);
    return preview;
  }

  /** Run a scenario from a validated settings patch (a new scenario, a child of this one). */
  async runSettings(
    id: string,
    body: { patch: SettingPatch; name?: string; runId?: string },
  ): Promise<ScenarioResults> {
    const meta = this.findMeta(id);
    const ctx = this.contextFor(meta.shock, meta.assumptions, meta.caps);
    this.checkPatch(ctx, body.patch);
    const applied = applySettingPatch(ctx, body.patch);
    if (applied.shock.kind === "industry" && !this.model.indexOf.has(applied.shock.source)) {
      throw new BadRequestError(`Unknown industry: ${applied.shock.source}.`);
    }
    const caps = checkRunCaps(applied.caps);
    if (!caps.ok) throw new BadRequestError(caps.error);
    const readable = readableScenarioName(applied.shock, applied.assumptions, ctx);
    const name = body.name?.trim() || uniqueScenarioName(readable, this.usedNames());
    return this.create({
      name,
      shock: applied.shock,
      assumptions: applied.assumptions,
      parentId: meta.id,
      runId: body.runId,
      caps: applied.caps,
    });
  }

  private checkPatch(ctx: SettingsContext, patch: SettingPatch): void {
    const check = validateSettingPatch(ctx, patch);
    if (!check.ok) throw new BadRequestError(check.errors.join(" "));
  }

  private defaultShock(): Shock {
    const country = this.base.countries[0]?.iso3 ?? "";
    const sector = this.base.sectors[0]?.code ?? "";
    return { kind: "industry", source: `${country}_${sector}`, cut: 0.4, destinations: "all" };
  }

  private contextFor(shock: Shock, assumptions: Assumptions, caps: RunCaps | undefined): SettingsContext {
    return {
      shock,
      assumptions,
      caps: caps ?? defaultRunCaps(),
      defaultAssumptions: shock.kind === "product" ? this.defaults.product : this.defaults.industry,
      defaultCaps: defaultRunCaps(),
      sectors: this.base.sectors,
      products: this.base.products,
      countries: this.base.countries,
    };
  }

  /**
   * Opens every preset store in its child and reads its results, so the first
   * preset view and hit click are fast. Runs in the background at start.
   */
  async warmPresets(): Promise<void> {
    for (const meta of this.presets.metas) {
      try {
        await this.entry(meta);
      } catch (error) {
        console.error(`Could not read preset ${meta.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  findMeta(id: string): ScenarioMeta {
    const meta = this.presets.metas.find((entry) => entry.id === id) ?? this.registry.get(id);
    if (!meta) throw new NotFoundError(`Unknown scenario ${id}`);
    return meta;
  }

  async results(id: string): Promise<ScenarioResults> {
    return (await this.entry(this.findMeta(id))).results;
  }

  /**
   * Deletes a user scenario: the store's child is closed first (Node cannot
   * close a Relate store in process, issue #1135), then the registry entry and
   * the file go. Presets are read-only and refused. Deleting while the
   * scenario is open is safe; the cached results are dropped.
   */
  async deleteScenario(id: string): Promise<{ id: string; file: string; path: string }> {
    const meta = this.findMeta(id);
    if (meta.preset) throw new ForbiddenError("Presets cannot be deleted.");
    const file = this.absoluteFile(meta);
    await this.stores.close(file);
    this.cache.delete(id);
    this.reading.delete(id);
    this.registry.remove(id);
    rmSync(file, { force: true });
    return { id, file: meta.file, path: meta.path };
  }

  /**
   * The scenario store on disk, for the export download. Presets included.
   * The child is closed first: on Windows a Relate store holds an exclusive
   * lock, so the file cannot be read while open (issue #1135). A later query
   * reopens it.
   */
  async scenarioFile(id: string): Promise<{ absolutePath: string; filename: string }> {
    const meta = this.findMeta(id);
    const absolutePath = this.absoluteFile(meta);
    if (!existsSync(absolutePath)) throw new NotFoundError(`The store file for ${id} is missing.`);
    await this.stores.close(absolutePath);
    return { absolutePath, filename: meta.file };
  }

  /**
   * The rounds of a run with the industries each one reached, read with
   * Cypher from the scenario file. Files made before REACHED existed give [].
   */
  async rounds(id: string): Promise<RoundReach[]> {
    const meta = this.findMeta(id);
    const entry = await this.entry(meta);
    if (entry.rounds) return entry.rounds;
    let rounds: RoundReach[] = [];
    if (entry.fromStore) {
      const file = this.absoluteFile(meta);
      const read = (query: string, params: Record<string, unknown> = {}) =>
        this.stores.query(file, this.accessFor(meta), query, params, 30_000);
      rounds = await readStoreRounds(read, this.names);
    }
    entry.rounds = rounds;
    return rounds;
  }

  /**
   * Country focus: the country's largest hits (results list, by low-end loss)
   * with their main-route chains to the shock, read from the scenario file.
   * The app draws the ones it has not drawn yet.
   */
  async focus(id: string, country: string, max = FOCUS_INDUSTRIES): Promise<CountryFocus> {
    const meta = this.findMeta(id);
    const entry = await this.entry(meta);
    const hits = entry.results.hits.filter((hit) => hit.country === country);
    const countryName =
      entry.results.countries.find((row) => row.iso3 === country)?.name ??
      this.base.countries.find((row) => row.iso3 === country)?.name ??
      country;
    const out: CountryFocus = { country, countryName, hitCount: hits.length, chains: [] };
    if (!entry.fromStore || hits.length === 0) return out;
    const targets = [...hits]
      .sort((a, b) => b.lossLowUsd - a.lossLowUsd || a.industryId.localeCompare(b.industryId))
      .slice(0, max)
      .map((hit) => hit.industryId);
    const file = this.absoluteFile(meta);
    const read = (query: string, params: Record<string, unknown> = {}) =>
      this.stores.query(file, this.accessFor(meta), query, params, 30_000);
    const source = String((await read(SCENARIO_QUERY)).rows[0]?.source ?? "");
    if (!source) return out;
    out.chains = await focusChains(targets, source, read, this.names);
    return out;
  }

  /**
   * One industry's main route to the shock, read from the scenario file with
   * the same rule as country focus (the largest stored lost link at each step).
   * The map joins it to the graph's own chain where the two meet.
   */
  async route(id: string, industryId: string): Promise<IndustryRoute> {
    const meta = this.findMeta(id);
    const entry = await this.entry(meta);
    const out: IndustryRoute = { id: industryId, source: "", chain: [] };
    if (!entry.fromStore) return out;
    const file = this.absoluteFile(meta);
    const read = (query: string, params: Record<string, unknown> = {}) =>
      this.stores.query(file, this.accessFor(meta), query, params, 30_000);
    const source = String((await read(SCENARIO_QUERY)).rows[0]?.source ?? "");
    out.source = source;
    if (!source || industryId === source) return out;
    const [found] = await focusChains([industryId], source, read, this.names);
    out.chain = found?.chain ?? [];
    return out;
  }

  async create(body: {
    name: string;
    shock: Shock;
    assumptions: Assumptions;
    parentId?: string | null;
    runId?: string;
    caps?: unknown;
  }): Promise<ScenarioResults> {
    if (!body.name.trim()) throw new Error("A scenario needs a name");
    if (!body.shock || !isRecord(body.shock)) throw new Error("A scenario needs a shock");
    if (!body.assumptions || !isRecord(body.assumptions)) throw new Error("A scenario needs assumptions");
    const caps = checkRunCaps(body.caps);
    if (!caps.ok) throw new Error(caps.error);
    const used = this.usedIds();
    const paths = newScenarioPaths(body.name, used);
    const meta: ScenarioMeta = {
      id: paths.id,
      name: body.name,
      file: paths.file,
      path: paths.path,
      parentId: body.parentId ?? null,
      created: new Date().toISOString(),
      shock: cleanShock(body.shock),
      assumptions: body.assumptions,
      fix: null,
      preset: false,
      sentence: shockSentenceFor(body.shock, this.base),
      caps: caps.caps,
    };
    const entry = await this.runNew(meta, body.runId);
    this.registry.add(meta);
    return entry.results;
  }

  /**
   * Runs a fix as a child of a scenario, with the parent's caps. A move fix
   * reaches the engine as is; a stock or substitution fix is the parent's
   * assumptions with one setting changed (the same setting ids as Scenario
   * settings). Fix schema: docs/settings-api.md.
   */
  async fix(id: string, body: { name: string; fix: Fix; runId?: string }): Promise<ScenarioResults> {
    if (typeof body.name !== "string" || !body.name.trim()) throw new BadRequestError("A scenario needs a name");
    const parent = this.findMeta(id);
    const fix = checkFix(body.fix);
    let assumptions = parent.assumptions;
    if (fix.kind === "move") {
      if (!this.model.indexOf.has(fix.from) || !this.model.indexOf.has(fix.to)) throw new BadRequestError("Unknown industry in fix");
      if (fix.from === fix.to) throw new BadRequestError("A fix needs two different industries");
    } else {
      const ctx = this.contextFor(parent.shock, parent.assumptions, parent.caps);
      const patch = fixSettingPatch(ctx, fix) ?? {};
      this.checkPatch(ctx, patch);
      assumptions = applySettingPatch(ctx, patch).assumptions;
      // "More stock" is a floor: buyers that already hold more keep their days.
      if (fix.kind === "stock") assumptions = withStockFloors(assumptions, parent.assumptions, Object.keys(patch));
    }
    const used = this.usedIds();
    const paths = newScenarioPaths(body.name, used);
    const meta: ScenarioMeta = {
      id: paths.id,
      name: body.name,
      file: paths.file,
      path: paths.path,
      parentId: parent.id,
      created: new Date().toISOString(),
      shock: parent.shock,
      assumptions,
      fix,
      preset: false,
      sentence: shockSentenceFor(parent.shock, this.base),
      // A fix runs with its parent's caps, so the two compare like for like.
      // A preset has none: it was built exactly, so its fixes are exact too.
      caps: fixRunCaps(parent.caps),
    };
    const entry = await this.runNew(meta, body.runId);
    this.registry.add(meta);
    return entry.results;
  }

  async hit(id: string, industryId: string): Promise<HitDetail> {
    const meta = this.findMeta(id);
    const entry = await this.entry(meta);
    const rank = entry.results.hits.findIndex((row) => row.industryId === industryId);
    const row: HitRow | undefined = rank >= 0 ? entry.results.hits[rank] : undefined;
    if (!row) throw new NotFoundError(`No hit ${industryId} in scenario ${id}`);
    const sourceId = sourceIdOf(meta.shock, this.base);
    // Stores from the Cypher engine carry rates and windows, so paths use the time model.
    const text = entry.fromStore ? pathQuery(stockOverrides(meta.assumptions.stock, this.model.sectorCodes)) : PATH_QUERY;
    const query = await this.stores.query(
      this.absoluteFile(meta),
      this.accessFor(meta),
      text,
      { source: sourceId, target: industryId },
      30000,
    );
    return buildHitDetail({
      row,
      rank: rank + 1,
      results: entry.results,
      meta,
      model: this.model,
      base: this.base,
      query: { text, rows: query.rows, ms: query.ms },
      sourceId,
    });
  }

  /**
   * Trace upstream: an industry's three largest suppliers by USD lost into it,
   * read from the scenario file. The tree reads ids, the shock flag and days
   * (UPSTREAM_QUERY); the Cypher tab gets the readable query (names and
   * rounded USD, same links, order and limit), also run here, as run.
   */
  async upstream(id: string, industryId: string): Promise<UpstreamResult> {
    const meta = this.findMeta(id);
    if (!this.model.indexOf.has(industryId)) throw new NotFoundError(`Unknown industry ${industryId}`);
    const params = { target: industryId };
    const file = this.absoluteFile(meta);
    const result = await this.stores.query(file, this.accessFor(meta), UPSTREAM_QUERY, params, 30_000);
    const shown = await this.stores.query(file, this.accessFor(meta), UPSTREAM_SHOWN_QUERY, params, 30_000);
    const suppliers = result.rows.map((row) => {
      const sid = String(row.id ?? "");
      const info = this.names.get(sid);
      return {
        id: sid,
        name: info?.name ?? sid,
        countryName: info?.countryName ?? "",
        usdLow: Number(row.usd ?? 0),
        firstShortDay: Number(row.firstShortDay ?? 0),
        shock: row.shock === true,
      };
    });
    return {
      industryId,
      suppliers,
      cypher: { query: UPSTREAM_SHOWN_QUERY, params, file: meta.file, ms: Math.round(shown.ms * 10) / 10, rows: shown.rows.length },
    };
  }

  async cypher(id: string, query: string, params?: Record<string, unknown>): Promise<CypherResult> {
    const meta = this.findMeta(id);
    if (typeof query !== "string" || !query.trim()) {
      return { columns: [], rows: [], ms: 0, file: meta.file, error: "A query is required." };
    }
    if (WRITE_KEYWORDS.test(query)) {
      return {
        columns: [],
        rows: [],
        ms: 0,
        file: meta.file,
        error: "Only read queries are allowed. The server rejected a write keyword.",
      };
    }
    try {
      const result = await this.stores.cypher(this.absoluteFile(meta), this.accessFor(meta), query, 5000, params);
      return { columns: result.columns, rows: result.rows, ms: Math.round(result.ms * 10) / 10, file: meta.file };
    } catch (error) {
      return {
        columns: [],
        rows: [],
        ms: 0,
        file: meta.file,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async compare(aId: string, bId: string): Promise<Comparison> {
    const a = this.findMeta(aId);
    const b = this.findMeta(bId);
    const base = await this.results(a.id);
    const next = await this.results(b.id);
    const industries = compareIndustries(base.hits, next.hits);
    const countries = compareCountries(base.countries, next.countries);
    const world = compareWorld(base, next);
    const meaningful = industries.filter((row) => Math.abs(row.deltaLowUsd) > 0.5);
    const best = [...meaningful].sort((x, y) => x.deltaLowUsd - y.deltaLowUsd)[0];
    const worst = [...meaningful].sort((x, y) => y.deltaLowUsd - x.deltaLowUsd)[0];
    return {
      a,
      b,
      industries,
      countries,
      world,
      sentence: compareSentence(
        world.deltaLowUsd,
        best ? `${best.countryName} ${best.name}` : null,
        best?.deltaLowUsd ?? 0,
        worst ? `${worst.countryName} ${worst.name}` : null,
        worst?.deltaLowUsd ?? 0,
      ),
    };
  }

  /**
   * Exports of one industry by destination country (USD), or a product
   * exporter's shipments by destination. Feeds the Edit scenario form.
   */
  flows(query: { source?: string; product?: string }): { country: string; valueUsd: number }[] {
    if (query.product) {
      const product = this.model.products.get(query.product);
      if (!product) throw new NotFoundError(`Unknown product ${query.product}`);
      return product.flows
        .filter((f) => f.valueUsd > 0)
        .map((f) => ({ country: f.country, valueUsd: f.valueUsd }))
        .sort((a, b) => b.valueUsd - a.valueUsd);
    }
    const index = query.source ? this.model.indexOf.get(query.source) : undefined;
    if (index === undefined) throw new NotFoundError(`Unknown industry ${query.source ?? ""}`);
    const C = this.model.countryCodes.length;
    const own = this.model.countryOf[index];
    const out: { country: string; valueUsd: number }[] = [];
    for (let c = 0; c < C; c++) {
      const v = this.model.exports[index * C + c] ?? 0;
      if (c !== own && v > 0) out.push({ country: this.model.countryCodes[c] ?? "", valueUsd: v });
    }
    return out.sort((a, b) => b.valueUsd - a.valueUsd);
  }

  /** Every industry of a country with its sales to industries abroad, largest first. */
  industryExposure(country: string): IndustryExposure[] {
    return countryExposure(country, this.base);
  }

  exporters(product: string): ExportersResult {
    return exportersResult(product, this.base, this.staticData);
  }

  indicators(product: string): Indicators {
    return indicatorsResult(product, this.base, this.staticData);
  }

  private usedIds(): Set<string> {
    const used = this.registry.usedIds();
    for (const meta of this.presets.metas) used.add(meta.id);
    return used;
  }

  /** Names already taken, for readable unique names in the settings panel. */
  private usedNames(): Set<string> {
    const names = new Set<string>();
    for (const meta of this.presets.metas) names.add(meta.name);
    for (const meta of this.registry.list()) names.add(meta.name);
    return names;
  }

  /** Cached results, else read from the store (once, even with concurrent requests). */
  private entry(meta: ScenarioMeta): Promise<RunCacheEntry> {
    const cached = this.cache.get(meta.id);
    if (cached) return Promise.resolve(cached);
    const pending = this.reading.get(meta.id);
    if (pending) return pending;
    const work = this.readEntry(meta).finally(() => this.reading.delete(meta.id));
    this.reading.set(meta.id, work);
    return work;
  }

  private async readEntry(meta: ScenarioMeta): Promise<RunCacheEntry> {
    const file = this.absoluteFile(meta);
    let entry: RunCacheEntry | null = null;
    if (existsSync(file)) {
      const read = (query: string, params: Record<string, unknown> = {}) =>
        this.stores.query(file, this.accessFor(meta), query, params, 60_000);
      const outcome = await readStoreOutcome(read, stockOverrides(meta.assumptions.stock, this.model.sectorCodes));
      if (outcome) entry = { results: assembleResults(meta, outcome, this.base), fromStore: true };
    }
    // Stores from before the Cypher engine: their numbers come from the TypeScript engine.
    entry ??= this.legacy(meta);
    this.cache.set(meta.id, entry);
    return entry;
  }

  private legacy(meta: ScenarioMeta): RunCacheEntry {
    const res = runScenario(this.model, meta.shock, meta.assumptions, moveFixOf(meta.fix));
    return { results: buildScenarioResults(meta, res, this.model, this.base), fromStore: false };
  }

  /** True while a run is going. */
  runGoing(): boolean {
    return this.active !== null;
  }

  /**
   * Claims the one run slot, or refuses with the expected time left. The
   * slot is freed when the run ends, whether it worked or not.
   */
  private claimRun(meta: ScenarioMeta): void {
    if (this.active) {
      const left = this.active.expectedSeconds - (Date.now() - this.active.startedMs) / 1000;
      throw new BusyError(agentBusyText(left));
    }
    this.active = { startedMs: Date.now(), expectedSeconds: expectedRunSeconds(isExactRun(meta.caps)) };
  }

  /** Computes a new scenario in its own store and reads the results back. One run at a time. */
  private async runNew(meta: ScenarioMeta, runId?: string): Promise<RunCacheEntry> {
    this.claimRun(meta);
    try {
      return await this.runClaimed(meta, runId);
    } finally {
      this.active = null;
    }
  }

  private async runClaimed(meta: ScenarioMeta, runId?: string): Promise<RunCacheEntry> {
    const file = this.absoluteFile(meta);
    const thresholdUsd = meta.caps?.thresholdUsd ?? this.thresholdUsd;
    const maxSteps = meta.caps?.maxSteps ?? null;
    if (this.engine === "typescript") {
      const res = runScenario(this.model, meta.shock, meta.assumptions, moveFixOf(meta.fix), {
        thresholdUsd,
        maxRounds: maxSteps ?? undefined,
      });
      await this.stores.open(file, "create", buildWritePayload(meta, res, this.model, this.base, this.dataVersion));
      const entry = { results: buildScenarioResults(meta, res, this.model, this.base), fromStore: false };
      this.cache.set(meta.id, entry);
      return entry;
    }
    const key = typeof runId === "string" && runId ? runId.slice(0, 80) : null;
    const report = (progress: EngineProgress | null, stage: RunProgress["stage"], message?: string): void => {
      if (!key) return;
      // Stage-only updates keep the last round's numbers.
      const last = this.progressById.get(key);
      const keep = progress === null || (progress.round === 0 && last !== undefined);
      const from = keep ? last : progress;
      // Every round's REACHED list is kept, so a slow poll misses none.
      const rounds = [...(last?.rounds ?? [])];
      if (progress && progress.stage === "rounds" && progress.reached) {
        const round = reachRound(progress, this.names);
        const at = rounds.findIndex((r) => r.n === round.n);
        if (at >= 0) rounds[at] = round;
        else rounds.push(round);
      }
      this.progressById.set(key, {
        runId: key,
        stage,
        round: from?.round ?? 0,
        industriesHit: from?.industriesHit ?? 0,
        lowSoFarUsd: from?.lowSoFarUsd ?? 0,
        untracedLowUsd: from?.untracedLowUsd ?? 0,
        frontier: from?.frontier ?? 0,
        rounds,
        elapsedMs: progress?.elapsedMs ?? last?.elapsedMs ?? 0,
        message,
      });
    };
    report(null, "copy");
    try {
      await this.stores.run(file, {
        scenario: scenarioNodeFor(meta, this.base, this.dataVersion),
        input: buildRunInput(this.model, meta.id, meta.shock, meta.assumptions, moveFixOf(meta.fix), thresholdUsd, maxSteps),
        onProgress: (progress) => report(progress, progress.stage),
      });
      report(null, "results");
      const entry = await this.entry(meta);
      report(null, "done");
      // The scenario the run made, so an agent can pick it up from the progress alone.
      const done = key ? this.progressById.get(key) : undefined;
      if (done) Object.assign(done, { scenarioId: meta.id, scenarioName: meta.name });
      return entry;
    } catch (error) {
      report(null, "error", error instanceof Error ? error.message : String(error));
      throw error;
    } finally {
      if (key) setTimeout(() => this.progressById.delete(key), PROGRESS_KEEP_MS).unref();
    }
  }

  private absoluteFile(meta: ScenarioMeta): string {
    return meta.preset ? join(this.root, meta.path) : join(this.scenariosDir, meta.file);
  }

  private accessFor(meta: ScenarioMeta): StoreAccess {
    return meta.preset ? "read" : "write";
  }
}

/**
 * A fix from a request, checked: one of the three kinds with its fields.
 * `countries` is reserved for per-country fixes; only empty or missing passes.
 */
export function checkFix(value: unknown): Fix {
  if (!isRecord(value)) throw new BadRequestError("A fix is required.");
  if (value.countries !== undefined && !(Array.isArray(value.countries) && value.countries.length === 0)) {
    throw new BadRequestError(FIX_TEXT.perCountry);
  }
  const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  switch (value.kind) {
    case "move":
      if (typeof value.from !== "string" || typeof value.to !== "string" || !finite(value.amountUsd) || value.amountUsd <= 0) {
        throw new BadRequestError("A move needs from, to and an amount above zero.");
      }
      return { kind: "move", from: value.from, to: value.to, amountUsd: value.amountUsd };
    case "stock":
      if (!finite(value.days) || value.days < 0 || value.days > 365) throw new BadRequestError("Days of stock must be from 0 to 365.");
      return { kind: "stock", days: Math.round(value.days) };
    case "substitution":
      if (!finite(value.share) || value.share < 0 || value.share > 1) throw new BadRequestError("The share replaced must be from 0% to 100%.");
      return { kind: "substitution", share: value.share };
    default:
      throw new BadRequestError("A fix kind must be move, stock or substitution.");
  }
}

/** Keeps a duration only when it is a sensible number of days (1 to 3650). */
function cleanShock(shock: Shock): Shock {
  const days = shock.durationDays;
  if (days === undefined) return shock;
  if (typeof days !== "number" || !Number.isFinite(days) || days < 1 || days > 3650) {
    throw new Error("The shock duration must be between 1 and 3650 days");
  }
  return { ...shock, durationDays: Math.round(days) };
}

function compareIndustries(base: HitRow[], next: HitRow[]): CompareRow[] {
  const ids = new Set([...base.map((row) => row.industryId), ...next.map((row) => row.industryId)]);
  const baseById = new Map(base.map((row) => [row.industryId, row]));
  const nextById = new Map(next.map((row) => [row.industryId, row]));
  const rows: CompareRow[] = [];
  for (const id of ids) {
    const a = baseById.get(id);
    const b = nextById.get(id);
    rows.push({
      id,
      name: a?.name ?? b?.name ?? id,
      country: a?.country ?? b?.country ?? "",
      countryName: a?.countryName ?? b?.countryName ?? "",
      baseLowUsd: a?.lossLowUsd ?? 0,
      baseHighUsd: a?.lossHighUsd ?? 0,
      fixLowUsd: b?.lossLowUsd ?? 0,
      fixHighUsd: b?.lossHighUsd ?? 0,
      deltaLowUsd: (b?.lossLowUsd ?? 0) - (a?.lossLowUsd ?? 0),
      deltaHighUsd: (b?.lossHighUsd ?? 0) - (a?.lossHighUsd ?? 0),
      deltaLowPp: (b?.lossLowPct ?? 0) - (a?.lossLowPct ?? 0),
      deltaHighPp: (b?.lossHighPct ?? 0) - (a?.lossHighPct ?? 0),
      change: changeOf((b?.lossLowUsd ?? 0) - (a?.lossLowUsd ?? 0)),
    });
  }
  rows.sort((x, y) => Math.abs(y.deltaLowUsd) - Math.abs(x.deltaLowUsd));
  return rows;
}

function compareCountries(base: CountryTotal[], next: CountryTotal[]): CompareRow[] {
  const baseByCode = new Map(base.map((row) => [row.iso3, row]));
  const nextByCode = new Map(next.map((row) => [row.iso3, row]));
  const codes = new Set([...baseByCode.keys(), ...nextByCode.keys()]);
  const rows: CompareRow[] = [];
  for (const code of codes) {
    const a = baseByCode.get(code);
    const b = nextByCode.get(code);
    rows.push({
      id: code,
      name: a?.name ?? b?.name ?? code,
      country: code,
      countryName: a?.name ?? b?.name ?? code,
      baseLowUsd: a?.lossLowUsd ?? 0,
      baseHighUsd: a?.lossHighUsd ?? 0,
      fixLowUsd: b?.lossLowUsd ?? 0,
      fixHighUsd: b?.lossHighUsd ?? 0,
      deltaLowUsd: (b?.lossLowUsd ?? 0) - (a?.lossLowUsd ?? 0),
      deltaHighUsd: (b?.lossHighUsd ?? 0) - (a?.lossHighUsd ?? 0),
      deltaLowPp: (b?.pctLow ?? 0) - (a?.pctLow ?? 0),
      deltaHighPp: (b?.pctHigh ?? 0) - (a?.pctHigh ?? 0),
      change: changeOf((b?.lossLowUsd ?? 0) - (a?.lossLowUsd ?? 0)),
    });
  }
  rows.sort((x, y) => Math.abs(y.deltaLowUsd) - Math.abs(x.deltaLowUsd));
  return rows;
}

function compareWorld(base: ScenarioResults, next: ScenarioResults): CompareRow {
  const deltaLow = next.totals.knockOnLowUsd - base.totals.knockOnLowUsd;
  return {
    id: "world",
    name: COMPARE_WORLD_LABEL,
    country: "",
    countryName: "",
    baseLowUsd: base.totals.knockOnLowUsd,
    baseHighUsd: base.totals.knockOnHighUsd,
    fixLowUsd: next.totals.knockOnLowUsd,
    fixHighUsd: next.totals.knockOnHighUsd,
    deltaLowUsd: deltaLow,
    deltaHighUsd: next.totals.knockOnHighUsd - base.totals.knockOnHighUsd,
    deltaLowPp: next.totals.worldPctLow - base.totals.worldPctLow,
    deltaHighPp: next.totals.worldPctHigh - base.totals.worldPctHigh,
    change: changeOf(deltaLow),
  };
}

function changeOf(deltaLow: number): "better" | "worse" | "same" {
  if (deltaLow < -0.5) return "better";
  if (deltaLow > 0.5) return "worse";
  return "same";
}
