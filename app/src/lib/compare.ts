// Compare helpers (run B2, F2): one end (low or high) shared by the compare
// list, the graph change view and the drawer table; up to three fixes, plus
// the Thin preset as a comparison for the Normal Taiwan preset. Pure, so the
// numbers can be tested without a DOM.
import type { CompareRow, Comparison, Fix, Meta, ScenarioMeta } from "@ripple/shared";
import {
  FIX_TEXT,
  SAME_CHANGE_USD,
  compareMoversSentence,
  compareWorldSentence,
  fixNumberLabel,
  moveShortName,
  settingFixShortName,
  splitIndustryId,
} from "@ripple/shared";

export type CompareBound = "low" | "high";

/** At most this many fixes per baseline (the Thin comparison does not count). */
export const MAX_FIXES = 3;

/** Something the baseline can be compared with: one of its fixes, or a preset offered as a comparison. */
export interface CompareTarget {
  id: string;
  /** Short name in the Fixes menu ("More stock: 60 days", "Thin stocks (2021)"). */
  name: string;
  /** Label in the graph picker and table heads ("Fix 2", "Thin stocks (2021)"). */
  label: string;
  kind: "fix" | "preset";
}

export type Change = "better" | "worse" | "same";

/** Better, worse or about the same (an absolute change under USD 1M). */
export function changeOf(deltaUsd: number): Change {
  if (deltaUsd <= -SAME_CHANGE_USD) return "better";
  if (deltaUsd >= SAME_CHANGE_USD) return "worse";
  return "same";
}

export function baseValue(row: CompareRow, bound: CompareBound): number {
  return bound === "low" ? row.baseLowUsd : row.baseHighUsd;
}

export function fixValue(row: CompareRow, bound: CompareBound): number {
  return bound === "low" ? row.fixLowUsd : row.fixHighUsd;
}

export function deltaValue(row: CompareRow, bound: CompareBound): number {
  return bound === "low" ? row.deltaLowUsd : row.deltaHighUsd;
}

/** Industries by the size of their change at one end, largest first. */
export function rowsByChange(rows: CompareRow[], bound: CompareBound): CompareRow[] {
  return [...rows].sort((a, b) => Math.abs(deltaValue(b, bound)) - Math.abs(deltaValue(a, bound)) || a.id.localeCompare(b.id));
}

/**
 * The compare sentence: the world change at both ends, then the largest gainer
 * and loser at the chosen end ("Singapore electronics loses USD 1.1B less; ...").
 */
export function compareSummary(comparison: Comparison, bound: CompareBound, subject = "The fix"): string {
  const world = compareWorldSentence(comparison.world.deltaLowUsd, comparison.world.deltaHighUsd, subject);
  const rows = comparison.industries;
  const label = (row: CompareRow) => `${row.countryName} ${row.name}`;
  let best: CompareRow | null = null;
  let worst: CompareRow | null = null;
  for (const row of rows) {
    const d = deltaValue(row, bound);
    if (!best || d < deltaValue(best, bound)) best = row;
    if (!worst || d > deltaValue(worst, bound)) worst = row;
  }
  const movers = compareMoversSentence(
    best ? { label: label(best), deltaUsd: deltaValue(best, bound) } : null,
    worst ? { label: label(worst), deltaUsd: deltaValue(worst, bound) } : null,
  );
  return movers ? `${world} ${movers}` : world;
}

/** Short name of a fix for the Fixes menu. */
export function fixShortName(fix: Fix, meta: Pick<Meta, "countries" | "sectors">): string {
  if (fix.kind !== "move") return settingFixShortName(fix);
  const country = (id: string) => {
    const code = splitIndustryId(id).country;
    return { country: code, countryName: meta.countries.find((entry) => entry.iso3 === code)?.name ?? code };
  };
  const to = splitIndustryId(fix.to);
  return moveShortName(country(fix.from), {
    ...country(fix.to),
    sector: to.sector,
    sectorShort: meta.sectors.find((entry) => entry.code === to.sector)?.shortName ?? to.sector,
  });
}

/** The fixes of a baseline, oldest first (found again from their files after a reload). */
export function fixesOf(scenarios: ScenarioMeta[], baselineId: string): ScenarioMeta[] {
  return scenarios
    .filter((scenario) => scenario.parentId === baselineId && scenario.fix !== null && !scenario.preset)
    .sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id));
}

/**
 * What a baseline can be compared with: its fixes ("Fix 1" to "Fix 3"), then
 * a preset offered as a comparison (the Thin preset for the Normal Taiwan
 * preset), which is never called a fix.
 */
export function compareTargets(
  scenarios: ScenarioMeta[],
  baselineId: string,
  meta: Pick<Meta, "countries" | "sectors">,
  comparisonPreset: { forId: string; id: string } | null,
): CompareTarget[] {
  const out: CompareTarget[] = fixesOf(scenarios, baselineId).map((scenario, index) => ({
    id: scenario.id,
    name: scenario.fix ? fixShortName(scenario.fix, meta) : scenario.name,
    label: fixNumberLabel(index + 1),
    kind: "fix",
  }));
  if (comparisonPreset && comparisonPreset.forId === baselineId && scenarios.some((s) => s.id === comparisonPreset.id)) {
    out.push({ id: comparisonPreset.id, name: FIX_TEXT.thinLabel, label: FIX_TEXT.thinLabel, kind: "preset" });
  }
  return out;
}

/** The subject of the compare sentence: "The fix", or the comparison preset's name. */
export function compareSubject(target: CompareTarget | undefined): string {
  return target?.kind === "preset" ? target.name : "The fix";
}

/** One row of the drawer table: the baseline and each comparison at one end. */
export interface MultiRow {
  id: string;
  label: string;
  /** The row's country code (an industry's country, or the country itself). */
  country: string;
  base: number;
  values: ({ value: number; delta: number } | null)[];
}

function sectionRows(
  pick: (comparison: Comparison) => CompareRow[],
  comparisons: Comparison[],
  bound: CompareBound,
  label: (row: CompareRow) => string,
): MultiRow[] {
  const byId = new Map<string, MultiRow>();
  comparisons.forEach((comparison, index) => {
    for (const row of pick(comparison)) {
      let entry = byId.get(row.id);
      if (!entry) {
        entry = { id: row.id, label: label(row), country: row.country, base: baseValue(row, bound), values: comparisons.map(() => null) };
        byId.set(row.id, entry);
      }
      entry.values[index] = { value: fixValue(row, bound), delta: deltaValue(row, bound) };
    }
  });
  const size = (row: MultiRow) => Math.max(0, ...row.values.map((cell) => Math.abs(cell?.delta ?? 0)));
  return [...byId.values()].sort((a, b) => size(b) - size(a) || a.id.localeCompare(b.id));
}

/** Industries, countries and the world, with one column group per comparison, at one end. */
export function multiTable(comparisons: Comparison[], bound: CompareBound) {
  return {
    industries: sectionRows((c) => c.industries, comparisons, bound, (row) => `${row.countryName} · ${row.name}`),
    countries: sectionRows((c) => c.countries, comparisons, bound, (row) => row.name),
    world: sectionRows((c) => [c.world], comparisons, bound, (row) => row.name),
  };
}

/** A country row of the drawer table with its industries, both largest change first. */
export interface CountryGroup {
  row: MultiRow;
  industries: MultiRow[];
}

/**
 * The drawer table (run B4, G4): the world row, then one row per country by
 * the size of its change at the chosen end, largest first, each with its
 * industries sorted the same way (named without the country, which heads them).
 */
export function groupedTable(comparisons: Comparison[], bound: CompareBound): { world: MultiRow[]; countries: CountryGroup[] } {
  const industries = sectionRows((c) => c.industries, comparisons, bound, (row) => row.name);
  const byCountry = new Map<string, MultiRow[]>();
  for (const row of industries) byCountry.set(row.country, [...(byCountry.get(row.country) ?? []), row]);
  return {
    world: sectionRows((c) => [c.world], comparisons, bound, (row) => row.name),
    countries: sectionRows((c) => c.countries, comparisons, bound, (row) => row.name).map((row) => ({ row, industries: byCountry.get(row.id) ?? [] })),
  };
}

function csvField(value: string | number): string {
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** CSV of the drawer table: section, id, name, baseline, then value and change per comparison, at one end. */
export function multiCsv(comparisons: Comparison[], labels: string[], bound: CompareBound): string {
  const table = multiTable(comparisons, bound);
  const end = bound === "low" ? "low" : "high";
  const slug = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  const header = ["section", "id", "name", `baseline_${end}_usd`, ...labels.flatMap((label) => [`${slug(label)}_${end}_usd`, `${slug(label)}_change_usd`])];
  const lines = [header.join(",")];
  for (const [section, rows] of [["industry", table.industries], ["country", table.countries], ["world", table.world]] as const) {
    for (const row of rows) {
      lines.push(
        [section, row.id, row.label, row.base, ...row.values.flatMap((cell): (string | number)[] => (cell ? [cell.value, cell.delta] : ["", ""]))].map(csvField).join(","),
      );
    }
  }
  return `${lines.join("\n")}\n`;
}
