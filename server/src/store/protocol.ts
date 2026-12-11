// Messages between the server and one scenario-store child process. The child
// is plain JavaScript (scenario-child.mjs) so it runs under vitest and the
// compiled server without a build step.

export interface ScenarioNode {
  id: string;
  name: string;
  created: string;
  dataVersion: string;
  baseFile: string;
  shockJson: string;
  assumptionsJson: string;
  fixJson: string;
  parentId: string | null;
}

export interface IndustryResultRow {
  id: string;
  loss_low_usd: number;
  loss_high_usd: number;
  loss_low_pct: number;
  loss_high_pct: number;
  order1_usd: number;
  order2_usd: number;
  order3_usd: number;
  further_usd: number;
  main_order: number;
}

export interface CountryResultRow {
  iso3: string;
  loss_low_usd: number;
  loss_high_usd: number;
  loss_low_pct: number;
  loss_high_pct: number;
}

export interface ShockLinkRow {
  buyer: string;
  lost_low_usd: number;
  lost_high_frac: number;
  via: string;
}

export interface SupplyLossRow {
  seller: string;
  buyer: string;
  lost_low_usd: number;
  lost_high_usd: number;
}

/** Written only when a substitution share makes pass_share differ from alloc_share. */
export interface PassShareRow {
  seller: string;
  buyer: string;
  pass_share: number;
}

export interface ScenarioWrite {
  source: string;
  scenario: ScenarioNode;
  industries: IndustryResultRow[];
  countries: CountryResultRow[];
  shockLinks: ShockLinkRow[];
  supplies: SupplyLossRow[];
  passShares: PassShareRow[];
}

export interface ScenarioWriteTimings {
  copyMs?: number;
  openMs?: number;
  scenarioMs?: number;
  industriesMs?: number;
  countriesMs?: number;
  shockLinksMs?: number;
  suppliesMs?: number;
  passSharesMs?: number;
  checkpointMs?: number;
  rows?: { industries: number; countries: number; shockLinks: number; supplies: number; passShares: number };
}

export interface StockOverride {
  supplier: string;
  /** A buyer sector code, or "*" for every buyer. */
  buyer: string;
  days: number;
  /** Group override (goods suppliers into service buyers): member sector codes. */
  suppliersIn?: string[];
  buyersIn?: string[];
}

/** Input of the Cypher engine (built by server/src/scenario/run-input.ts). */
export interface EngineRunInput {
  scenarioId: string;
  source: string;
  /** Sector code, or "HS:<code>" for product shocks. */
  supplierKey: string;
  sourceSector: string;
  kind: "industry" | "product";
  cut: number;
  durationDays: number;
  thresholdUsd: number;
  outputMode: boolean;
  destinations: "all" | string[];
  via: string;
  /** Product shocks only: first-hop rows from the TypeScript end-use weights (annual USD). */
  productHops: { buyer: string; flow_usd: number; lost_usd: number; den_usd: number }[];
  productDirectAnnualUsd: number;
  fix: { from: string; to: string; amountUsd: number } | null;
  substitution: { supplier: string; buyer: string; share: number }[];
  /** Substitution share of the shocked supply per buyer sector. */
  subFirst: Record<string, number>;
  /** Critical supplier sectors in slot order, with their critical buyer sectors. */
  critical: { supplier: string; buyers: string[] }[];
  firstSlot: number;
  /** Product shocks: buyer sectors for which the product is a critical input. */
  productBuyers: string[];
  /** Days of stock per buyer sector when no supplier override applies. */
  stockBuyer: Record<string, number>;
  stockOverrides: StockOverride[];
  /** Days of stock of the shocked supply per buyer sector. */
  firstStock: Record<string, number>;
  /** Smallest stock any buyer holds of each seller sector: shorter windows pass nothing on. */
  minStockBySeller: Record<string, number>;
  maxRounds: number;
  tolerance: number;
  /** Windows at or below this many days count as 0 (engine WINDOW_EPS). */
  windowEps: number;
  runawayShare: number;
  runawayF: number;
  critRounds?: number;
}

/** One REACHED row: an industry a round reached and its main incoming link. */
export interface EngineReached {
  id: string;
  usdLow: number;
  usdHigh: number;
  via: string;
}

export interface EngineRound {
  n: number;
  reachedCount: number;
  reached: EngineReached[];
  addedLowUsd: number;
  addedHighUsd: number;
  frontier: number;
  frontierLow: number;
  frontierHigh: number;
  untracedLowUsd: number;
  untracedHighUsd: number;
  industriesHit: number;
  lowSoFarUsd: number;
  ms: number;
}

export interface EngineRunStats {
  ms: number;
  timings: Record<string, number>;
  roundsLow: number;
  roundsHigh: number;
  runawayGuard: boolean;
  rounds: EngineRound[];
  directHitUsd: number;
  untracedLowUsd: number;
  untracedHighUsd: number;
  fix: { appliedUsd: number; capUsd: number } | null;
}

export interface EngineProgress {
  stage: "copy" | "first-hop" | "rounds" | "results";
  round: number;
  industriesHit: number;
  lowSoFarUsd: number;
  untracedLowUsd: number;
  frontier: number;
  elapsedMs: number;
  /** Rounds only: this round's totals and the industries it reached. */
  addedLowUsd?: number;
  reachedCount?: number;
  reached?: EngineReached[];
}

export type ParentMessage =
  | { type: "init"; mode: "create"; baseSource: string; scenarioFile: string; payload: ScenarioWrite }
  | { type: "init"; mode: "run"; baseSource: string; scenarioFile: string; scenario: ScenarioNode; run: EngineRunInput }
  | { type: "init"; mode: "open"; scenarioFile: string; readOnly: boolean }
  | { type: "query"; id: number; query: string; params: Record<string, unknown>; timeoutMs: number }
  | { type: "cypher"; id: number; query: string; params?: Record<string, unknown>; timeoutMs: number }
  | { type: "shutdown" };

export type ChildMessage =
  | { type: "ready"; timings?: ScenarioWriteTimings; run?: EngineRunStats }
  | { type: "progress"; progress: EngineProgress }
  | { type: "init-error"; message: string }
  | { type: "result"; id: number; columns: string[]; rows: Record<string, unknown>[]; ms: number; queryType: string }
  | { type: "error"; id: number; message: string };