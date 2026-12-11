// Shared contracts between engine, server and app. All money values are USD.
// Percentages are fractions (0.017 = 1.7%) unless a name ends in "Pp".

/** "TWN_C26": ICIO country code, underscore, ICIO sector code. */
export type IndustryId = string;
/** ICIO area code ("DEU", "TWN", or a regional aggregate such as "ROW"). */
export type CountryCode = string;
/** ICIO sector code ("C26"). */
export type SectorCode = string;

/** Destinations of a shock: every foreign country, or a chosen list. */
export type Destinations = "all" | CountryCode[];

export interface IndustryShock {
  kind: "industry";
  /** Shocked industry, e.g. "TWN_C26". */
  source: IndustryId;
  /** Share of exports cut, 0 to 1. */
  cut: number;
  destinations: Destinations;
  /**
   * "exports" (default): cut exports to the destinations only.
   * "output": cut the source's sales to every buyer, home included. Used by
   * the R1 sanity test; not offered in the interface.
   */
  mode?: "exports" | "output";
  /** How long the cut lasts, in days. Missing means 365 (scenarios made before durations existed). */
  durationDays?: number;
}

export interface ProductShock {
  kind: "product";
  /** HS 2022 six-digit code, e.g. "850511". */
  product: string;
  /** Exporting country, e.g. "CHN". */
  exporter: CountryCode;
  cut: number;
  destinations: Destinations;
  /** How long the cut lasts, in days. Missing means 365. */
  durationDays?: number;
}

export type Shock = IndustryShock | ProductShock;

/**
 * A supplier "sector" in assumptions is an ICIO sector code, or "HS:<code>"
 * for a product (the product counts as its own input).
 */
export type SupplierKey = string;

export interface CriticalPair {
  supplier: SupplierKey;
  buyer: SectorCode;
  on: boolean;
  /** "default" = Ripple's judgment; "user" = set by you. */
  setBy: "default" | "user";
}

export interface SubstitutionShare {
  supplier: SupplierKey;
  buyer: SectorCode;
  /** 0 to 1: share of a lost input that buyers can replace. */
  share: number;
}

export interface EndUseShare {
  sector: SectorCode;
  /** 0 to 1; shares of one product sum to 1. */
  share: number;
}

export interface EndUse {
  product: string;
  /**
   * null: Ripple's default (country-specific weights from the source
   * industries' sales to each user sector). A list: the same shares in every
   * importing country.
   */
  shares: EndUseShare[] | null;
}

/**
 * Days of stock a buyer holds of one input. "*" matches any supplier or any
 * buyer sector. Lookup order: (supplier, buyer), (supplier, *), a group rule, (*, buyer), (*, *).
 * A group rule has `supplierIn` and `buyerIn` (member sector codes); its `supplier` and `buyer`
 * are only labels ("@goods", "@services"). Product keys ("HS:...") count as goods suppliers.
 */
export interface StockRule {
  supplier: SupplierKey | "*";
  buyer: SectorCode | "*";
  days: number;
  /** Group rule: the supplier sectors it covers (goods suppliers). */
  supplierIn?: string[];
  /** Group rule: the buyer sectors it covers (service and utility buyers). */
  buyerIn?: string[];
  source: string;
  year: number | null;
  /** True when the value is a stand-in until real data replaces it. */
  placeholder: boolean;
  setBy: "default" | "user";
  note?: string;
  /** How the value was set: from data for that sector, a published general figure, or a modelling choice. */
  basis?: StockBasis;
  /** One line with the real numbers behind the value. */
  method?: string;
  /** Named alternatives (chips: normal and thin); `active` names the one in use. */
  options?: StockOption[];
  active?: string;
  /**
   * A floor, not a replacement: each buyer holds the larger of `days` and what
   * it held before the fix. Set by a "More stock" fix, so the fix never lowers
   * a buyer's stock (run C1).
   */
  atLeast?: boolean;
  /**
   * With `atLeast`: the days this rule had in the baseline, when the fix
   * changed a rule that already existed (chips: 40). The floor is taken over
   * these; without them, over what the other rules give.
   */
  atLeastOverDays?: number;
}

export type StockBasis = "measured" | "benchmark" | "assumption" | "placeholder";

export interface StockOption {
  name: string;
  label: string;
  days: number;
  year: number | null;
  basis: StockBasis;
  source: string;
  method: string;
}

export interface Assumptions {
  critical: CriticalPair[];
  substitution: SubstitutionShare[];
  endUse: EndUse[];
  /** Missing or empty: no stock anywhere (scenarios made before stock cover existed). */
  stock?: StockRule[];
}

/**
 * Fields every fix kind shares. `countries` is reserved for per-country fixes:
 * empty or missing means every country; the server refuses anything else for now.
 */
interface FixBase {
  countries?: CountryCode[];
}

/** "Who gets supply first": move some of the remaining supply from one direct buyer to another. */
export interface MoveFix extends FixBase {
  kind: "move";
  /** Industry whose supply is moved away ("move supply from"). */
  from: IndustryId;
  /** Industry that gets the supply ("to"). */
  to: IndustryId;
  /** USD during the shock (the engine turns it into a daily flow). */
  amountUsd: number;
}

/** "More stock": every buyer of the shocked input holds this many days of it. */
export interface StockFix extends FixBase {
  kind: "stock";
  days: number;
}

/** "Other suppliers": every buyer of the shocked input replaces this share (0 to 1) of what it lost. */
export interface SubstitutionFix extends FixBase {
  kind: "substitution";
  share: number;
}

export type Fix = MoveFix | StockFix | SubstitutionFix;
export type FixKind = Fix["kind"];

/** Caps the user can change for one run (spec A5, "Advanced"). */
export interface RunCaps {
  /** Cut-off for tracing: losses at or below this are counted, not passed on. 0 = exact. */
  thresholdUsd: number;
  /** Stop after this many steps; null = no cap (the engine's own limit of 30). */
  maxSteps: number | null;
}

export interface ScenarioMeta {
  id: string;
  name: string;
  /** Relate store file name, e.g. "taiwan-chips-40.rl". */
  file: string;
  /** Path relative to the repo root, e.g. "stores/presets/taiwan-chips-40.rl". */
  path: string;
  parentId: string | null;
  created: string;
  shock: Shock;
  assumptions: Assumptions;
  fix: Fix | null;
  preset: boolean;
  /** Plain-language sentence for the shock. */
  sentence: string;
  /** Caps used for this run; missing means the defaults of its time (presets: exact). */
  caps?: RunCaps;
}

/** Effect split by order: [1st, 2nd, 3rd, further rounds], low end, USD. */
export type OrderSplit = [number, number, number, number];

export interface HitRow {
  industryId: IndustryId;
  /** Sector short name, e.g. "motor vehicles". */
  name: string;
  country: CountryCode;
  countryName: string;
  sector: SectorCode;
  outputUsd: number;
  lossLowUsd: number;
  lossHighUsd: number;
  lossLowPct: number;
  lossHighPct: number;
  orderUsd: OrderSplit;
  /** 1, 2, 3 or 4 (further): the order carrying most of the low-end effect. */
  mainOrder: 1 | 2 | 3 | 4;
  /** True when the main order is 1 (a direct buyer of the shocked supply). */
  direct: boolean;
  /** Why the high end is higher, when it is: a critical input. */
  highReason: string | null;
  /** Share of annual output lost (lossLowPct is the share during the shock). */
  lossLowAnnualPct: number;
  /** Days this industry is short, low end (rate-weighted over its losses). */
  windowLowDays: number;
  windowHighDays: number;
  /** Day most of the loss lands from, low end: duration minus the rate-weighted window. */
  startDay: number;
  /** Day this industry first runs short: the earliest start over all its losses (low end). */
  firstShortDay: number;
}

export interface PathNode {
  id: IndustryId;
  name: string;
  country: CountryCode;
  countryName: string;
}

export interface PathResult {
  chain: PathNode[];
  usd: number;
  /** Share of the hit's low-end loss. */
  share: number;
  /** Input share of each link along the chain (link value / buyer output). */
  linkInputShares: number[];
  /** Day this route's shortage reaches the industry (duration minus the days left at its end); null for older files. */
  startDay: number | null;
}

export interface CypherRun {
  query: string;
  params: Record<string, unknown>;
  file: string;
  ms: number;
  rows: number;
}

export interface HitDetail {
  row: HitRow;
  rank: number;
  paths: PathResult[];
  /** Share of the hit's low-end loss carried by all other paths. */
  otherShare: number;
  cypher: CypherRun;
  sentence: string;
}

/** One supplier in the trace-upstream tree: USD it passed on into the industry above it. */
export interface UpstreamSupplier {
  id: IndustryId;
  name: string;
  countryName: string;
  /** Low-end USD lost on the link into the industry above, during the shock. */
  usdLow: number;
  /** Day the supplier itself first ran short; 0 for the shocked industry. */
  firstShortDay: number;
  /** True for the shocked industry (its loss travels on SHOCK_LINK). */
  shock: boolean;
}

export interface UpstreamResult {
  industryId: IndustryId;
  /** At most three, largest first. Links under USD 10k are not stored, so not shown. */
  suppliers: UpstreamSupplier[];
  cypher: CypherRun;
}

export interface RingNode {
  id: IndustryId;
  name: string;
  country: CountryCode;
  countryName: string;
  /** 0 = shock, 1..3 = ring of its main order (further rounds sit on ring 3). */
  ring: 0 | 1 | 2 | 3;
  lossLowUsd: number;
  label: boolean;
}

export interface RingEdge {
  from: IndustryId;
  to: IndustryId;
  usd: number;
}

export interface RingPath {
  chain: IndustryId[];
  usd: number;
}

export interface RingGraphData {
  nodes: RingNode[];
  edges: RingEdge[];
  paths: RingPath[];
  /** Share of the knock-on low-end effect the drawn paths carry. */
  shownShare: number;
}

export interface CountryTotal {
  iso3: CountryCode;
  name: string;
  outputUsd: number;
  lossLowUsd: number;
  lossHighUsd: number;
  pctLow: number;
  pctHigh: number;
  isEconomy: boolean;
}

export interface Totals {
  /** Length of the shock in days; every USD value is lost during this period. */
  durationDays: number;
  /** Pruning cut-off: deltas at or below it were not passed on. 0 = exact. */
  thresholdUsd: number;
  /** Loss below the cut-off that was not traced further, low and high end. */
  untracedLowUsd: number;
  untracedHighUsd: number;
  /** Lost exports of the shocked source: the cut times the flows to the destinations. */
  directHitUsd: number;
  /** Output lost by every other industry, low end. */
  knockOnLowUsd: number;
  knockOnHighUsd: number;
  worldOutputUsd: number;
  /** (direct hit + knock-on) / world output. */
  worldPctLow: number;
  worldPctHigh: number;
  orderSplit: OrderSplit;
  hitIndustries: number;
  hitCountries: number;
  /** Industries with any low-end loss, the shocked one left out (the "of M hit" count). */
  industriesHitAny?: number;
  /** Knock-on that lands at step 2 or later (rounds 2 and up), low and high end; high is null when the run has no Round data. */
  furtherLowUsd?: number;
  furtherHighUsd?: number | null;
}

/**
 * How much the shocked industry (or product) trades abroad, from the base
 * store. A cut to exports can only pass on what is sold to other countries.
 */
export interface ShockExposure {
  kind: "industry" | "product";
  /** Annual output of the shocked industry; null for a product shock. */
  outputUsd: number | null;
  /**
   * Industry: annual SUPPLIES value to buyers in another country or region.
   * Product: the exporter's annual exports of the product to other countries.
   */
  abroadUsd: number;
}

export interface ScenarioResults {
  scenario: ScenarioMeta;
  /** Trade abroad of the shocked industry or product; null when not known. */
  exposure?: ShockExposure | null;
  totals: Totals;
  /** Industries with a high-end loss of at least USD 1M, by low-end loss. */
  hits: HitRow[];
  countries: CountryTotal[];
  ring: RingGraphData;
  summary: string;
  caption: string;
  /** Notes such as the runaway guard; shown in "How it's calculated". */
  notes: string[];
  engine: EngineInfo;
  /** Reallocation caps, for the fix form. */
  firstHop: FirstHopRow[];
}

/** One round of the run, as stored in a (:Round) node. */
export interface RoundInfo {
  n: number;
  addedLowUsd: number;
  addedHighUsd: number;
  /** Industries whose loss travelled on this round. */
  frontier: number;
  untracedLowUsd: number;
  untracedHighUsd: number;
  /** Industries with a loss so far (low end). */
  industriesHit: number;
  lowSoFarUsd: number;
  ms: number;
}

export interface EngineInfo {
  /** "cypher": computed round by round in the scenario's Relate file. */
  kind: "cypher" | "typescript";
  ms: number;
  roundsLow: number;
  roundsHigh: number;
  rounds: RoundInfo[];
}

/** One industry a round reached: a (:Round)-[:REACHED]->(:Industry) relationship. */
export interface ReachedIndustry {
  id: IndustryId;
  name: string;
  countryName: string;
  /** Low-end USD this industry lost in this round. */
  usdLow: number;
  usdHigh: number;
  /** Main incoming link this round: the sender with the largest contribution (the shocked industry in round 1). */
  via: IndustryId;
  /** True when the server added this industry so the chain back to the shock is complete. */
  added?: boolean;
  /** Total loss of this industry over every step, USD, from the scenario file (low and high end). */
  lossLowUsd?: number;
  lossHighUsd?: number;
  /** Total loss as a share of the industry's own output during the shock (0.1 is 10%). */
  lossLowPct?: number;
  lossHighPct?: number;
  /** Day this industry first runs short; null for older files. */
  firstShortDay?: number | null;
  /** First step with a loss, from the scenario file: 1 to 3, or 4 for "step 4 or later". */
  firstStep?: number;
}

/** What country focus adds to the ripple graph: the country's largest hits and their chains. */
export interface CountryFocus {
  country: CountryCode;
  countryName: string;
  /** Industries of this country in the results list (high end over USD 1M). */
  hitCount: number;
  /** Its largest hits; each chain runs from the industry up to the shock (empty when none was found). */
  chains: { id: IndustryId; chain: ReachedIndustry[] }[];
}

/** One industry's main route to the shock (the map draws it when the industry is selected). */
export interface IndustryRoute {
  id: IndustryId;
  /** The shocked industry. */
  source: IndustryId;
  /** From the industry up to the shock: each entry's via is the next one. Empty when no chain was found. */
  chain: ReachedIndustry[];
}

/** One round of the ripple, for the animation: totals and the industries it reached. */
export interface RoundReach {
  n: number;
  /** Industries with a low-end loss added this round (only the largest are listed in `reached`). */
  reachedCount: number;
  addedLowUsd: number;
  /** Industries with a loss so far (low end). */
  industriesHit: number;
  lowSoFarUsd: number;
  untracedLowUsd: number;
  /** The largest additions this round, largest first. */
  reached: ReachedIndustry[];
}

/** Progress of a run while the Cypher engine works, one update per round. */
export interface RunProgress {
  runId: string;
  stage: "copy" | "first-hop" | "rounds" | "results" | "done" | "error";
  round: number;
  industriesHit: number;
  lowSoFarUsd: number;
  untracedLowUsd: number;
  frontier: number;
  /** Every round so far, so a slow poll misses none. */
  rounds: RoundReach[];
  /** Milliseconds since the run started, as the engine measured it. */
  elapsedMs: number;
  message?: string;
  /** Set when the run is done: the scenario it made (so an agent can pick it up after a restart). */
  scenarioId?: string;
  scenarioName?: string;
}

export interface FirstHopRow {
  industryId: IndustryId;
  /** Flow from the shocked source before the cut, USD during the shock. */
  flowUsd: number;
  /** Lost before substitution, USD during the shock. */
  lostUsd: number;
}

export interface CompareRow {
  id: string;
  name: string;
  country: CountryCode;
  countryName: string;
  baseLowUsd: number;
  baseHighUsd: number;
  fixLowUsd: number;
  fixHighUsd: number;
  deltaLowUsd: number;
  deltaHighUsd: number;
  deltaLowPp: number;
  deltaHighPp: number;
  /** "better" (smaller loss), "worse" or "same", on the low end. */
  change: "better" | "worse" | "same";
}

export interface Comparison {
  a: ScenarioMeta;
  b: ScenarioMeta;
  industries: CompareRow[];
  countries: CompareRow[];
  world: CompareRow;
  sentence: string;
}

export interface ExporterRow {
  iso3: CountryCode;
  name: string;
  valueUsd: number;
  worldShare: number;
  shocked: boolean;
}

export interface ExportersResult {
  product: string;
  productName: string;
  year: number;
  worldExportsUsd: number;
  rows: ExporterRow[];
  sentence: string;
  source: string;
}

export interface IndicatorTest {
  id: string;
  label: string;
  passed: boolean;
}

export interface IndicatorBlock {
  product: string;
  productName: string;
  year: number;
  hhi: number;
  tests: IndicatorTest[];
  testsPassed: number;
  flagged: boolean;
  shares: { label: string; share: number; topSupplier: string }[];
  note: string;
}

export interface Indicators {
  primary: IndicatorBlock;
  contrast: IndicatorBlock | null;
  /** One sentence on what the screen misses, when it applies (chips). */
  insight?: string;
  source: string;
}

/** One industry's output and sales to industries abroad, USD a year (GET /api/exposure?country=). */
export interface IndustryExposure {
  id: IndustryId;
  outputUsd: number;
  abroadUsd: number;
}

export interface PresetInfo {
  id: string;
  title: string;
  sentence: string;
  file: string;
  shock: Shock;
  /** Mono line under the title, e.g. "TWN C26 · -40% · all countries". */
  codeLine: string;
  headline: string;
  factLine: string;
  /** The move offered first in the fix form for this preset (checked by hand), if any. */
  defaultFix?: MoveFix;
}

export interface SectorInfo {
  code: SectorCode;
  name: string;
  shortName: string;
  exportNoun: string;
}

export interface CountryInfo {
  iso3: CountryCode;
  name: string;
  outputUsd: number;
  isEconomy: boolean;
}

export interface ProductInfo {
  hs6: string;
  name: string;
  noun: string;
  exporter: CountryCode;
  sourceSector: SectorCode;
  userSectors: SectorCode[];
  exporterTotalUsd: number;
  /** Destination countries with a flow from the exporter. */
  destinations: CountryCode[];
}

export interface Credit {
  name: string;
  licence: string;
  credit: string;
}

export interface Meta {
  presets: PresetInfo[];
  sectors: SectorInfo[];
  countries: CountryInfo[];
  products: ProductInfo[];
  defaults: { industry: Assumptions; product: Assumptions };
  data: { linkThreshold: number; displayThreshold: number; links: number; displayLinks: number; runDate: string };
  credits: Credit[];
  baseFile: string;
}

export interface CypherResult {
  columns: string[];
  rows: Record<string, unknown>[];
  ms: number;
  file: string;
  error?: string;
}

export interface ApiError {
  error: string;
}

/* ------------------------------------------------------- settings schema */

/** Which part of the Scenario settings panel a setting belongs to. */
export type SettingSection = "shock" | "questions" | "advanced";

/** The control a setting needs, and the kind of value it takes. */
export type SettingType =
  | "industry"
  | "product"
  | "country"
  | "percent"
  | "days"
  | "destinations"
  | "usd"
  | "integer"
  | "boolean"
  | "stock"
  | "enum";

/** A setting value. Stock choices carry an option name, days carry a number. */
export type SettingValue = string | number | boolean | string[] | null;

export interface SettingOption {
  value: string;
  label: string;
}

/** One setting an agent or the panel can read and change. */
export interface SettingDescriptor {
  /** Stable id, e.g. "shock.cut", "stock.supplier.C26", "substitution.C26.C29". */
  id: string;
  label: string;
  help: string;
  type: SettingType;
  section: SettingSection;
  /** True when this setting matters for the scenario's current shock. */
  applies: boolean;
  /** The value used for "set by you" and for resetting. */
  default: SettingValue;
  options?: SettingOption[];
  min?: number;
  max?: number;
  unit?: "days" | "percent" | "usd";
  /** Panel grouping, e.g. "stock.input", "substitution.input", "critical.input". */
  group?: string;
  /** Stock settings only: the rule this setting edits (defaults or the scenario's own). */
  stock?: StockRule;
}

/** Where an effective value comes from: its stock basis, or default/user/scenario. */
export type SettingBasis = StockBasis | "default" | "user" | "scenario";

/** One setting with the value it would run with, and how it got there. */
export interface EffectiveSetting {
  id: string;
  value: SettingValue;
  basis: SettingBasis;
  setBy: "default" | "user" | "scenario";
  source?: string;
  method?: string;
  options?: StockOption[];
  active?: string;
}

/** A change, keyed by setting id. */
export type SettingPatch = Record<string, SettingValue>;

/** The scenario and Ripple defaults a settings read or edit is made against. */
export interface SettingsContext {
  shock: Shock;
  assumptions: Assumptions;
  caps: RunCaps;
  defaultAssumptions: Assumptions;
  defaultCaps: RunCaps;
  sectors: SectorInfo[];
  products: ProductInfo[];
  countries: CountryInfo[];
}

/** The scenario, shock and assumptions a patch would run. */
export interface AppliedSettings {
  shock: Shock;
  assumptions: Assumptions;
  caps: RunCaps;
}

/** Result of previewing a patch: effective values, plain-language changes and the run input. */
export interface SettingsPreview {
  effective: EffectiveSetting[];
  changes: string[];
  shock: Shock;
  assumptions: Assumptions;
  caps: RunCaps;
  /** A readable, unique name for the new scenario. */
  name: string;
  /** Trade abroad of the shock this patch would run; null when not known. */
  exposure?: ShockExposure | null;
}

/** Scenario settings route response: the schema and the effective values. */
export interface ScenarioSettings {
  scenarioId: string;
  /** A readable name for a new scenario from these settings. */
  name: string;
  schema: SettingDescriptor[];
  effective: EffectiveSetting[];
  /** Trade abroad of the scenario's shock; null when not known. */
  exposure?: ShockExposure | null;
}

/** The schema route response. */
export interface SettingsSchema {
  schema: SettingDescriptor[];
}

/** A patch preview or run request. */
export interface SettingsPatchBody {
  patch: SettingPatch;
  /** Optional name for a new scenario; a readable one is made when missing. */
  name?: string;
  runId?: string;
}

/* ------------------------------------------------------- agent (MCP) */

/** One tool call from an agent, as the MCP server reported it (run B3, A3). */
export interface AgentActivityEntry {
  id: number;
  /** ISO time the server recorded it. */
  at: string;
  tool: string;
  /** Short form of the tool's input. */
  input: string;
  /** One-line result. */
  result: string;
  ok: boolean;
  /** The scenario the call created or read, when there is one. */
  scenarioId: string | null;
}

/** A scenario or fix made through a request from the MCP server. */
export interface AgentCreated {
  id: string;
  name: string;
  file: string;
  fix: boolean;
  at: string;
}

export interface AgentActivity {
  /** Newest first, at most 200. */
  entries: AgentActivityEntry[];
  /** Newest first. */
  created: AgentCreated[];
}

/** What the Agent tab needs to fill in the connect commands. */
export interface AgentConnect {
  /** Absolute path of the repository on this machine. */
  repoPath: string;
  /** process.platform of the server, e.g. "win32". */
  platform: string;
  /** The address the app is served at, e.g. "http://localhost:4400". */
  url: string;
  /** Absolute path of the Node binary the server runs on (process.execPath), for Claude Desktop (run B4, A1). */
  nodePath: string;
  /** Absolute path of the built MCP entry script (mcp/dist/index.js). */
  mcpEntry: string;
  /** True when the MCP entry script exists (npm run build made it). */
  mcpBuilt: boolean;
}

/** Body of POST /api/agent/activity (only from the MCP server). */
export interface AgentActivityBody {
  tool: string;
  input?: string;
  result?: string;
  ok?: boolean;
  scenarioId?: string | null;
}
