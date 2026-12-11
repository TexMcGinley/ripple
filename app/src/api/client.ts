import { API } from "@ripple/shared";
import type {
  AgentActivity,
  AgentConnect,
  Comparison,
  CreateScenarioBody,
  CypherResult,
  ExportersResult,
  FixBody,
  HitDetail,
  Indicators,
  Meta,
  ScenarioMeta,
  ScenarioSettings,
  CountryFocus,
  IndustryExposure,
  IndustryRoute,
  RoundReach,
  RunProgress,
  SettingPatch,
  SettingsPatchBody,
  SettingsPreview,
  SettingsSchema,
  UpstreamResult,
  ScenarioResults,
} from "@ripple/shared";
import { createMockClient } from "./mock";

export type ClientMode = "live" | "mock";

/** The one interface every data source implements. Components never fetch directly. */
export interface RippleClient {
  getMeta(): Promise<Meta>;
  listScenarios(): Promise<ScenarioMeta[]>;
  createScenario(body: CreateScenarioBody): Promise<ScenarioResults>;
  getResults(id: string): Promise<ScenarioResults>;
  /** Delete a user scenario. Presets are refused by the server. */
  deleteScenario(id: string): Promise<void>;
  /** Download a scenario store (presets included) with its file name and its path on disk. */
  exportScenario(id: string): Promise<ExportedScenario>;
  getHit(id: string, industryId: string): Promise<HitDetail>;
  runCypher(id: string, query: string, params?: Record<string, unknown>): Promise<CypherResult>;
  runFix(id: string, body: FixBody): Promise<ScenarioResults>;
  compare(a: string, b: string): Promise<Comparison>;
  getExporters(product: string): Promise<ExportersResult>;
  getIndicators(product: string): Promise<Indicators>;
  /** Exports of an industry (or a product exporter) by destination, USD. */
  getFlows(query: { source?: string; product?: string }): Promise<FlowRow[]>;
  /** Every industry of a country with its sales to industries abroad, largest first. */
  getExposure(country: string): Promise<IndustryExposure[]>;
  /** Latest progress of a run started with this id; null when unknown. */
  getProgress(runId: string): Promise<RunProgress | null>;
  /** Rounds of a run with the industries each reached (REACHED), read from its file. [] for older files. */
  getRounds(id: string): Promise<RoundReach[]>;
  /** Country focus: the country's largest hits and their chains to the shock. */
  getFocus(id: string, country: string): Promise<CountryFocus>;
  /** One industry's main route to the shock (the map draws it). */
  getRoute(id: string, industryId: string): Promise<IndustryRoute>;
  /** Trace upstream: an industry's three largest suppliers in this scenario. */
  getUpstream(id: string, industryId: string): Promise<UpstreamResult>;
  /** The settings schema, for agents and the panel. */
  getSettingsSchema(): Promise<SettingsSchema>;
  /** Effective settings for one scenario, with basis and set-by. */
  getSettings(id: string): Promise<ScenarioSettings>;
  /** Apply a patch keyed by setting ids and preview its effective values and changes. */
  previewSettings(id: string, patch: SettingPatch): Promise<SettingsPreview>;
  /** Run a scenario from a validated patch. */
  runSettings(id: string, body: SettingsPatchBody): Promise<ScenarioResults>;
  /** What agents did in this session, and the scenarios they made (run B3). */
  getAgentActivity(): Promise<AgentActivity>;
  /** The repository path and the app's address, for the Agent tab's connect commands. */
  getAgentConnect(): Promise<AgentConnect>;
}

export interface FlowRow {
  country: string;
  valueUsd: number;
}

export interface ExportedScenario {
  blob: Blob;
  filename: string;
  /** The store's path on disk, as the server reported it. */
  path: string;
}

export interface ResolvedClient {
  client: RippleClient;
  mode: ClientMode;
}

/** The server is up but still loading the base store (HTTP 503 with loading: true). */
export class ServerLoadingError extends Error {}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let loading = false;
    try {
      const body = (await res.json()) as { error?: string; loading?: boolean };
      if (body.error) message = body.error;
      loading = res.status === 503 && body.loading === true;
    } catch {
      // Keep the status message when the body is not JSON.
    }
    throw loading ? new ServerLoadingError(message) : new Error(message);
  }
  return (await res.json()) as T;
}

/** The file name from a content-disposition header, else a fallback. */
export function filenameFromDisposition(disposition: string, fallback: string): string {
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  return match?.[1] ?? fallback;
}

/** Client backed by the local Ripple server. */
export function createHttpClient(): RippleClient {
  return {
    getMeta: () => request<Meta>(API.meta),
    listScenarios: () => request<ScenarioMeta[]>(API.scenarios),
    createScenario: (body) =>
      request<ScenarioResults>(API.scenarios, { method: "POST", body: JSON.stringify(body) }),
    getResults: (id) => request<ScenarioResults>(API.results(id)),
    deleteScenario: async (id) => {
      await request<{ deleted: string }>(API.scenario(id), { method: "DELETE" });
    },
    exportScenario: async (id) => {
      const res = await fetch(API.scenarioFile(id));
      if (!res.ok) {
        let message = `Request failed (${res.status})`;
        try {
          const body = (await res.json()) as { error?: string };
          if (body.error) message = body.error;
        } catch {
          // Keep the status message when the body is not JSON.
        }
        throw new Error(message);
      }
      const filename = filenameFromDisposition(
        res.headers.get("content-disposition") ?? "",
        `${id}.rl`,
      );
      const path = decodeURIComponent(res.headers.get("x-ripple-file-path") ?? "");
      return { blob: await res.blob(), filename, path: path || filename };
    },
    getHit: (id, industryId) => request<HitDetail>(API.hit(id, industryId)),
    runCypher: (id, query, params) =>
      request<CypherResult>(API.cypher(id), { method: "POST", body: JSON.stringify({ query, params }) }),
    runFix: (id, body) =>
      request<ScenarioResults>(API.fix(id), { method: "POST", body: JSON.stringify(body) }),
    compare: (a, b) => request<Comparison>(API.compare(a, b)),
    getExporters: (product) => request<ExportersResult>(API.exporters(product)),
    getIndicators: (product) => request<Indicators>(API.indicators(product)),
    getRounds: (id) => request<RoundReach[]>(API.rounds(id)),
    getFocus: (id, country) => request<CountryFocus>(API.focus(id, country)),
    getRoute: (id, industryId) => request<IndustryRoute>(API.route(id, industryId)),
    getUpstream: (id, industryId) => request<UpstreamResult>(API.upstream(id, industryId)),
    getSettingsSchema: () => request<SettingsSchema>(API.settingsSchema),
    getSettings: (id) => request<ScenarioSettings>(API.scenarioSettings(id)),
    previewSettings: (id, patch) =>
      request<SettingsPreview>(API.settingsPreview(id), { method: "POST", body: JSON.stringify({ patch }) }),
    runSettings: (id, body) =>
      request<ScenarioResults>(API.settingsRun(id), { method: "POST", body: JSON.stringify(body) }),
    getProgress: async (runId) => {
      try {
        return await request<RunProgress>(API.progress(runId));
      } catch {
        return null;
      }
    },
    getExposure: (country) => request<IndustryExposure[]>(API.exposure(country)),
    getAgentActivity: () => request<AgentActivity>(API.agentActivity),
    getAgentConnect: () => request<AgentConnect>(API.agentConnect),
    getFlows: (query) => {
      // /api/flows is not in the shared API table.
      const params = new URLSearchParams();
      if (query.source) params.set("source", query.source);
      if (query.product) params.set("product", query.product);
      return request<FlowRow[]>(`/api/flows?${params.toString()}`);
    },
  };
}

/**
 * Pick the data source. `?mock=1` forces the neutral mock; otherwise use the
 * server, and fall back to the mock in dev when the server cannot be reached.
 */
const LOADING_POLL_MS = 700;
const LOADING_GIVE_UP_MS = 3 * 60_000;

export async function resolveClient(onServerLoading?: () => void): Promise<ResolvedClient> {
  const params = new URLSearchParams(window.location.search);
  if (params.get("mock") === "1") {
    return { client: createMockClient(), mode: "mock" };
  }
  const http = createHttpClient();
  const started = Date.now();
  try {
    // While the server loads the base store it answers 503; wait for it.
    for (;;) {
      try {
        await http.getMeta();
        break;
      } catch (error) {
        if (!(error instanceof ServerLoadingError) || Date.now() - started > LOADING_GIVE_UP_MS) throw error;
        onServerLoading?.();
        await new Promise((resolve) => setTimeout(resolve, LOADING_POLL_MS));
      }
    }
    return { client: http, mode: "live" };
  } catch (error) {
    if (import.meta.env.DEV) {
      return { client: createMockClient(), mode: "mock" };
    }
    throw error;
  }
}