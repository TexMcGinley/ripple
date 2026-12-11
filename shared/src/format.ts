// Number formatting for the interface. Values are USD; never tonnes.

const MINUS = "\u2212";

function trimZero(text: string): string {
  return text.replace(/\.0$/, "");
}

/** Below this a value is shown as "under USD 10K". */
export const SMALL_USD = 1e4;

/**
 * The one USD format of the app (run B2.1, P1), the same in the headline, the
 * panels and the tour: billions with one decimal under USD 1,000B
 * ("USD 125.8B"; a ".0" is dropped, "USD 5B", except in a range whose other
 * end has a decimal, "USD 11.3B to 12.0B"), whole billions above ("USD 1,250B"), whole
 * millions from USD 10M ("USD 13M", "USD 377M"), one decimal under that
 * ("USD 4.3M"), then thousands ("USD 70K"), and "under USD 10K" for anything
 * smaller (but not zero). Never "USD 0.07M".
 */
export function formatUsd(usd: number, withPrefix = true, keepZero = false): string {
  const sign = usd < 0 ? MINUS : "";
  const v = Math.abs(usd);
  if (v > 0 && v < SMALL_USD) return withPrefix ? "under USD 10K" : "under 10K";
  let body: string;
  if (v >= 9.9995e11) body = `${Math.round(v / 1e9).toLocaleString("en-US")}B`;
  // 999.6M would round to "1000M": it reads "1.0B".
  else if (v >= 9.995e8) body = `${keepZero ? (v / 1e9).toFixed(1) : trimZero((v / 1e9).toFixed(1))}B`;
  else if (v >= 9.95e6) body = `${Math.round(v / 1e6)}M`;
  else if (v >= 9.95e5) body = `${trimZero((v / 1e6).toFixed(1))}M`;
  else if (v === 0) body = "0";
  else body = `${Math.round(v / 1e3)}K`;
  return withPrefix ? `USD ${sign}${body}` : `${sign}${body}`;
}

/** Two USD values as a range, sharing the prefix: "USD 152B to 390B", "USD 70K to 210K". */
export function formatUsdRange(low: number, high: number): string {
  if (formatUsd(low) === formatUsd(high)) return formatUsd(low);
  // Both ends in billions with a decimal on one: both keep it ("USD 11.3B to 12.0B").
  const decimal = (text: string) => /\.\dB$/.test(text);
  const keep = decimal(formatUsd(low)) || decimal(formatUsd(high));
  return `${formatUsd(low, true, keep)} to ${formatUsd(high, false, keep)}`;
}

/** A loss share as a negative percentage: 0.017 -> "−1.7%". */
export function formatLossPct(frac: number): string {
  const pct = Math.abs(frac) * 100;
  if (pct === 0) return "0%";
  // A minus sign before "<" reads badly ("−<0.01%"); the loss label carries the sign.
  if (pct < 0.01) return "<0.01%";
  // Digits by the rounded value, so 0.0999% reads "0.1%", not "0.10%".
  const digits = Number(pct.toFixed(2)) < 0.1 ? 2 : Number(pct.toFixed(1)) < 10 ? 1 : 0;
  return `${MINUS}${trimZero(pct.toFixed(digits))}%`;
}

export function formatLossPctRange(low: number, high: number): string {
  const a = formatLossPct(low);
  const b = formatLossPct(high);
  return a === b ? a : `${a} to ${b}`;
}

/** A legend tick for a share: 0.01 -> "1%", 0.00001 -> "0.001%", 0 -> "0". Never in exponent form. */
export function formatPctTick(frac: number): string {
  const pct = Math.abs(frac) * 100;
  if (pct === 0) return "0";
  if (pct >= 1) return `${Math.round(pct).toLocaleString("en-US")}%`;
  const digits = Math.min(8, Math.ceil(-Math.log10(pct) - 1e-9));
  return `${trimZero(pct.toFixed(digits))}%`;
}

/** A legend tick for USD, without the prefix: 1e3 -> "1K", 1e7 -> "10M", 1e11 -> "100B", 0 -> "0". */
export function formatUsdTick(usd: number): string {
  const v = Math.abs(usd);
  if (v === 0) return "0";
  if (v < 1e3) return String(Math.round(v));
  if (v < 1e6) return `${trimZero((v / 1e3).toFixed(1))}K`;
  if (v < 1e9) return `${trimZero((v / 1e6).toFixed(1))}M`;
  return `${trimZero((v / 1e9).toFixed(1))}B`;
}

/** A plain share: 0.452 -> "45%". */
export function formatShare(frac: number, digits = 0): string {
  const pct = frac * 100;
  if (pct > 0 && pct < 1 && digits === 0) return pct < 0.5 ? "<1%" : "1%";
  return `${trimZero(pct.toFixed(digits))}%`;
}

/** Percentage-point change: 0.0012 -> "+0.12 pp". */
export function formatPp(fracDelta: number): string {
  const pp = fracDelta * 100;
  const sign = pp > 0 ? "+" : pp < 0 ? MINUS : "";
  const v = Math.abs(pp);
  const digits = v < 0.1 ? 3 : 2;
  return `${sign}${v.toFixed(digits)} pp`;
}

/** "TWN C26" from "TWN_C26" (the sector code can contain an underscore). */
export function formatIndustryCode(id: string): string {
  const { country, sector } = splitIndustryId(id);
  return sector ? `${country} ${sector}` : id;
}

export function splitIndustryId(id: string): { country: string; sector: string } {
  // Regional aggregates contain an underscore too ("A2_X_C26"), so split at
  // the last underscore, except for the two sector codes that contain one.
  for (const sector of ["C17_18", "J62_63"]) {
    if (id.endsWith(`_${sector}`)) return { country: id.slice(0, -sector.length - 1), sector };
  }
  const at = id.lastIndexOf("_");
  if (at < 0) return { country: id, sector: "" };
  return { country: id.slice(0, at), sector: id.slice(at + 1) };
}

/** "1st step", "2nd step", "3rd step", "later steps" (spec A4: plain words). */
export function orderLabel(order: 1 | 2 | 3 | 4): string {
  return ["1st step", "2nd step", "3rd step", "later steps"][order - 1] ?? "later steps";
}

/** URL-safe file stem from a scenario name (the server names files with it). */
export function scenarioSlug(name: string): string {
  const slug = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || "scenario";
}

/** The id (file stem) the server gives a new scenario of this name: the slug, else the slug plus "-2", "-3" and so on. */
export function nextFreeScenarioId(name: string, used: Iterable<string>): string {
  const taken = new Set(used);
  const base = scenarioSlug(name);
  if (!taken.has(base)) return base;
  for (let suffix = 2; ; suffix++) {
    const candidate = `${base}-${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** Default name of the next fix of a baseline: "<baseline>-fix-N" with the first N whose file is free. */
export function nextFixName(baselineFile: string, used: Iterable<string>): string {
  const taken = new Set(used);
  const stem = scenarioSlug(baselineFile.replace(/\.rl$/i, ""));
  for (let n = 1; ; n++) {
    const candidate = `${stem}-fix-${n}`;
    if (!taken.has(scenarioSlug(candidate))) return candidate;
  }
}
