// Ripple's default assumptions ("Ripple's judgment"). Requirements section 6.
import type { Assumptions, CriticalPair, Fix, MoveFix, RunCaps, Shock } from "./types.js";

/** ICIO splits "C30" into ships (C301) and other transport equipment (C302T309). */
export const USER_SECTORS_TRANSPORT = ["C27", "C28", "C29", "C301", "C302T309"] as const;

function pairs(supplier: string): CriticalPair[] {
  return USER_SECTORS_TRANSPORT.map((buyer) => ({ supplier, buyer, on: true, setBy: "default" as const }));
}

export function defaultAssumptions(): Assumptions {
  return {
    critical: [...pairs("C26"), ...pairs("HS:850511")],
    substitution: [],
    endUse: [{ product: "850511", shares: null }],
  };
}

/** Product supplier key used in assumptions: "HS:850511". */
export function productKey(hs6: string): string {
  return `HS:${hs6}`;
}

/** Cut-off choices offered under "Advanced" (spec A5); USD 1M is the default for app runs. */
export const CUT_OFF_CHOICES = [0, 1e5, 1e6, 1e7] as const;
export const DEFAULT_CUT_OFF_USD = 1e6;
/** Step caps offered under "Advanced": no cap, or 3 to 30. */
export const MIN_STEP_CAP = 3;
export const MAX_STEP_CAP = 30;

export function defaultRunCaps(): RunCaps {
  return { thresholdUsd: DEFAULT_CUT_OFF_USD, maxSteps: null };
}

/** Only a move fix reaches the engine; stock and substitution fixes live in the scenario's assumptions. */
export function moveFixOf(fix: Fix | null | undefined): MoveFix | null {
  return fix && fix.kind === "move" ? fix : null;
}

/** Exact tracing: no cut-off and no step cap (how presets are built). */
export function exactRunCaps(): RunCaps {
  return { thresholdUsd: 0, maxSteps: null };
}

/**
 * Caps for a fix: always its parent's, so the two compare like for like. A
 * parent without caps (a preset) was computed exactly.
 */
export function fixRunCaps(parentCaps: RunCaps | undefined): RunCaps {
  return parentCaps ? { ...parentCaps } : exactRunCaps();
}

/** True when a run with these caps traces every loss (threshold 0). */
export function isExactRun(caps: RunCaps | undefined): boolean {
  return !caps || caps.thresholdUsd === 0;
}

/**
 * Expected seconds for a run, for the busy message and agents: exact runs
 * (fixes on presets) take 2 to 3 minutes here, runs at a cut-off about 30 s
 * (measured; fixRunLabel says the same).
 */
export function expectedRunSeconds(exact: boolean): number {
  return exact ? 150 : 30;
}

/** Caps from a request, or an error message. Only the offered choices pass. */
export function checkRunCaps(caps: unknown): { ok: true; caps: RunCaps } | { ok: false; error: string } {
  if (caps === undefined || caps === null) return { ok: true, caps: defaultRunCaps() };
  if (typeof caps !== "object") return { ok: false, error: "Caps must be an object." };
  const raw = caps as Record<string, unknown>;
  const threshold = raw.thresholdUsd ?? DEFAULT_CUT_OFF_USD;
  if (typeof threshold !== "number" || !(CUT_OFF_CHOICES as readonly number[]).includes(threshold)) {
    return { ok: false, error: "The cut-off must be USD 0, 100K, 1M or 10M." };
  }
  const steps = raw.maxSteps ?? null;
  if (steps !== null && (typeof steps !== "number" || !Number.isInteger(steps) || steps < MIN_STEP_CAP || steps > MAX_STEP_CAP)) {
    return { ok: false, error: `The step cap must be a whole number from ${MIN_STEP_CAP} to ${MAX_STEP_CAP}, or no cap.` };
  }
  return { ok: true, caps: { thresholdUsd: threshold, maxSteps: steps } };
}

/** Scenarios made before durations existed meant a full year. */
export const LEGACY_DURATION_DAYS = 365;
/** Duration offered for a new scenario in the Edit scenario form. */
export const DEFAULT_DURATION_DAYS = 90;

export function durationOf(shock: Pick<Shock, "durationDays">): number {
  const d = shock.durationDays;
  return typeof d === "number" && Number.isFinite(d) && d > 0 ? d : LEGACY_DURATION_DAYS;
}
