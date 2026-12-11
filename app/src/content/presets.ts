// The preset: Taiwan chips. Numbers in headline and fact lines come from results.
// The magnets preset was dropped in run A; product shocks stay supported in
// the engine and the Edit scenario form.
import { applyStockOption, defaultAssumptions, formatUsdRange, shockSentence } from "@ripple/shared";
import type { MoveFix, PresetInfo, ScenarioMeta, ScenarioResults, Shock, StockRule } from "@ripple/shared";

const MINUS = "\u2212";
/** Data run date from data/model/meta.json; used as the preset creation date. */
const PRESET_CREATED = "2026-12-07";

export interface PresetDefinition extends Omit<PresetInfo, "headline" | "factLine"> {
  factLine: string;
  /** Short name used in the left rail card title. */
  exporterName: string;
  exportNoun: string;
}

// Six months: long enough that Normal chip stocks (40 days) run out.
const taiwanShock: Shock = { kind: "industry", source: "TWN_C26", cut: 0.4, destinations: "all", durationDays: 180 };

export const TAIWAN_PRESET: PresetDefinition = {
  id: "taiwan-chips-40",
  title: "Taiwan chips",
  exporterName: "Taiwan",
  exportNoun: "chip",
  shock: taiwanShock,
  sentence: shockSentence("Taiwan", "chip", 0.4, "all"),
  file: "taiwan-chips-40.rl",
  codeLine: `TWN C26 \u00B7 ${MINUS}40% \u00B7 all countries`,
  // No "fab outage" label: the cut is hypothetical.
  factLine: "Hypothetical cut, sized from 2024 data",
};

export const PRESET_DEFINITIONS: PresetDefinition[] = [TAIWAN_PRESET];

/**
 * The Taiwan shock with Thin chip stocks (5 days, 2021), built exactly like
 * the Normal preset. It is a preset file but gets no card: the tour and the
 * Fixes menu offer it as a comparison with the Normal preset.
 */
export const THIN_PRESET_ID = "taiwan-chips-40-thin";

/** The industry the tour follows in steps 5 to 7 (run C3): China construction, hit only through others. */
export const TOUR_WATCH = { id: "CHN_F", country: "CHN" } as const;

/** Presets shown as cards in the left rail (every other preset is a file row only). */
export function hasPresetCard(id: string): boolean {
  return PRESET_DEFINITIONS.some((def) => def.id === id);
}

/** Headline under the Taiwan card title: the knock-on range. */
export function taiwanHeadline(results: ScenarioResults): string {
  return `Knock-on ${formatUsdRange(results.totals.knockOnLowUsd, results.totals.knockOnHighUsd)}`;
}

export function presetHeadline(_def: PresetDefinition, results: ScenarioResults): string {
  return taiwanHeadline(results);
}

export function presetInfo(def: PresetDefinition, results: ScenarioResults): PresetInfo {
  const { exporterName: _e, exportNoun: _n, ...rest } = def;
  void _e;
  void _n;
  return { ...rest, headline: presetHeadline(def, results) };
}

/**
 * Preset ScenarioMeta records, as written to stores/presets/presets.json.
 * `stock` is the days-of-stock table (data/model/stock_cover.json).
 */
/**
 * The Taiwan preset's first move in the fix form: from Singapore electronics to
 * United States motor vehicles, the cap (checked exactly: low end +USD 45M,
 * high end -USD 6.13B).
 */
export const TAIWAN_DEFAULT_FIX: MoveFix = { kind: "move", from: "SGP_C26", to: "USA_C29", amountUsd: 164762176 };

export function presetMetas(stock: StockRule[] = []): (ScenarioMeta & { defaultFix?: MoveFix })[] {
  const metas: (ScenarioMeta & { defaultFix?: MoveFix })[] = PRESET_DEFINITIONS.map((def) => ({
    id: def.id,
    name: def.title,
    file: def.file,
    path: `stores/presets/${def.file}`,
    parentId: null,
    created: PRESET_CREATED,
    shock: def.shock,
    assumptions: { ...defaultAssumptions(), stock },
    fix: null,
    preset: true,
    sentence: def.sentence,
    ...(def.id === TAIWAN_PRESET.id ? { defaultFix: TAIWAN_DEFAULT_FIX } : {}),
  }));
  // The same shock with Thin chip stocks (5 days, 2021): no card, offered as a comparison.
  const thinStock = stock.map((rule) => (rule.supplier === "C26" && rule.buyer === "*" ? applyStockOption(rule, "thin") : rule));
  metas.push({
    id: THIN_PRESET_ID,
    name: "Thin stocks (2021)",
    file: `${THIN_PRESET_ID}.rl`,
    path: `stores/presets/${THIN_PRESET_ID}.rl`,
    parentId: null,
    created: PRESET_CREATED,
    shock: taiwanShock,
    assumptions: { ...defaultAssumptions(), stock: thinStock },
    fix: null,
    preset: true,
    sentence: TAIWAN_PRESET.sentence,
  });
  return metas;
}
