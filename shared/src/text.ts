// Generated sentences. Each function builds one sentence type from Ripple's
// own numbers, so the text can never contradict the results. Unit-tested in
// text.test.ts.

import {
  formatLossPct,
  formatLossPctRange,
  formatShare,
  formatUsd,
  formatUsdRange,
  orderLabel,
} from "./format.js";
import type { ExporterRow, HitRow, OrderSplit, ShockExposure, Totals } from "./types.js";

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "A", "A and B", "A, B and C". */
export function joinList(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** "all countries", "Germany", "Germany and France", "5 countries". */
export function destinationsText(destinationNames: string[] | "all"): string {
  if (destinationNames === "all") return "all countries";
  if (destinationNames.length === 0) return "no countries";
  if (destinationNames.length <= 2) return joinList(destinationNames);
  return `${destinationNames.length} countries`;
}

/** "Taiwan cuts chip exports by 40% to all countries". */
export function shockSentence(
  exporterName: string,
  exportNoun: string,
  cut: number,
  destinationNames: string[] | "all",
): string {
  return `${exporterName} cuts ${exportNoun} exports by ${formatShare(cut)} to ${destinationsText(destinationNames)}`;
}

/** "40% of Taiwan's chip exports" (under the direct-hit number). */
export function directHitNote(exporterName: string, exportNoun: string, cut: number, allDestinations: boolean): string {
  const scope = allDestinations ? "" : " to the chosen countries";
  return `${formatShare(cut)} of ${exporterName}'s ${exportNoun} exports${scope}`;
}

/** "This cut removes USD 53.2B of exports." or, with a duration, "... of exports over 90 days." */
export function lostValueSentence(lostUsd: number, durationDays?: number): string {
  const period = durationDays === undefined ? "" : ` over ${Math.round(durationDays) === 1 ? "1 day" : `${Math.round(durationDays)} days`}`;
  return `This cut removes ${formatUsd(lostUsd)} of exports${period}.`;
}

function hitLabel(row: Pick<HitRow, "countryName" | "name">): string {
  return `${row.countryName} ${row.name}`;
}

function stepWord(order: 1 | 2 | 3 | 4): string {
  return order === 4 ? "in later steps" : `at the ${["first", "second", "third"][order - 1]} step`;
}

/** Share (0 to 1) of the low-end loss in the row's main step (the step with the largest part). */
export function mainStepShare(row: Pick<HitRow, "orderUsd" | "mainOrder">): number {
  const total = row.orderUsd[0] + row.orderUsd[1] + row.orderUsd[2] + row.orderUsd[3];
  return total > 0 ? (row.orderUsd[row.mainOrder - 1] ?? 0) / total : 0;
}

/**
 * "mostly at the first step" when the main step holds at least half of the
 * loss, else "the largest part at the first step": a row tagged "hit through
 * others" must never be said to get most of its loss at the first step.
 */
function mainStepPhrase(row: Pick<HitRow, "orderUsd" | "mainOrder">): string {
  return `${mainStepShare(row) >= 0.5 ? "mostly" : "the largest part"} ${stepWord(row.mainOrder)}`;
}

/**
 * Results-list summary. Uses the largest output shares among industries with
 * at least `minOutputUsd` of output (so tiny industries do not lead), then the
 * largest hit in USD outside the shocked sector.
 */
export function summarySentence(hits: HitRow[], shockSector: string, minOutputUsd = 1e10): string {
  const losing = hits.filter((h) => h.lossLowUsd > 0);
  if (losing.length === 0) return "No industry loses output under this scenario.";
  const big = losing.filter((h) => h.outputUsd >= minOutputUsd);
  // No industry is large enough for shares to mean much: name the largest losses in USD.
  const first = big.length > 0 ? largestShareSentence(big) : largestUsdSentence(losing);
  const outside = losing.filter((h) => h.sector !== shockSector).sort((a, b) => b.lossLowUsd - a.lossLowUsd)[0];
  if (!outside) return first;
  const sectorName = hits.find((h) => h.sector === shockSector)?.name ?? "the shocked industry";
  return `${first} Outside ${sectorName}, the largest hit is ${outside.countryName} ${outside.name}: ${formatLossPctRange(outside.lossLowPct, outside.lossHighPct)}, ${mainStepPhrase(outside)}.`;
}

/** "Aland parts (USD 4.5M), Bland cars (USD 900K) and ... lose the most output." */
function largestUsdSentence(losing: HitRow[]): string {
  const top = [...losing].sort((a, b) => b.lossLowUsd - a.lossLowUsd).slice(0, 3);
  const items = top.map((h) => `${hitLabel(h)} (${formatUsd(h.lossLowUsd)})`);
  return `${joinList(items)} ${top.length === 1 ? "loses" : "lose"} the most output.`;
}

/** The largest shares of output among industries big enough to count. */
function largestShareSentence(big: HitRow[]): string {
  const byShare = [...big].sort((a, b) => b.lossLowPct - a.lossLowPct).slice(0, 3);
  const sameSector = byShare.every((h) => h.sector === byShare[0]?.sector);
  let first: string;
  if (sameSector && byShare[0]) {
    const places = byShare.map((h) => `${h.countryName} (${formatLossPct(h.lossLowPct)})`);
    first = `${capitalize(byShare[0].name)} in ${joinList(places)} lose the largest share of output.`;
  } else {
    const items = byShare.map((h) => `${hitLabel(h)} (${formatLossPct(h.lossLowPct)})`);
    first = `${joinList(items)} ${byShare.length === 1 ? "loses" : "lose"} the largest share of output.`;
  }
  return first;
}

/** USD of the low-end loss that arrives at step 2 or later. */
export function hiddenUsd(row: Pick<HitRow, "orderUsd">): number {
  return row.orderUsd[1] + row.orderUsd[2] + row.orderUsd[3];
}

/** Share (0 to 1) of the low-end loss that arrives at step 2 or later. */
export function hiddenShare(row: Pick<HitRow, "orderUsd">): number {
  const total = row.orderUsd[0] + row.orderUsd[1] + row.orderUsd[2] + row.orderUsd[3];
  return total > 0 ? hiddenUsd(row) / total : 0;
}

/** True when at least half of the low-end loss arrives at step 2 or later. */
export function isHitThroughOthers(row: Pick<HitRow, "orderUsd">): boolean {
  return hiddenShare(row) >= 0.5;
}

export const HIDDEN_EXPOSURE_TEXT = {
  tip: "At least half of this industry's low-end loss arrives at step 2 or later. Trade screening only sees direct buyers, so it misses industries that are hit through others.",
} as const;

/** The options of the results sort menu. */
export const SORT_LABELS = {
  loss: "Sort: Loss in USD",
  share: "Sort: Share of own output",
  hidden: "Sort: Hidden exposure",
  high: "Sort: High end",
} as const;

/**
 * The results key line (run B4, T4): what the sort is and what a row's two
 * bars show. The thin bar splits the row's loss by step; the main bar is the
 * share of its own output lost, solid to the low end, hatched to the high end.
 */
export function resultsKeyLine(sort: "loss" | "share" | "hidden" | "high"): string {
  const by = {
    loss: "USD lost",
    share: "share of output lost",
    hidden: "USD lost at step 2 or later",
    high: "USD lost at the high end",
  }[sort];
  return `Sorted by ${by}. Thin bar: loss by step. Main bar: share of output lost, low end to high end.`;
}

/** Small tag on a result row, for example "hit through others: 95%". */
export function hiddenExposureTag(share: number): string {
  return `hit through others: ${formatShare(share)}`;
}

/**
 * Summary sentence on the largest hidden exposures: USD arriving at step 2 or
 * later, among industries that are mostly hit through others.
 */
export function hiddenExposureSentence(hits: HitRow[], maxItems = 3): string {
  const hidden = hits
    .filter((h) => isHitThroughOthers(h) && hiddenUsd(h) > 0)
    .sort((a, b) => hiddenUsd(b) - hiddenUsd(a));
  if (hidden.length === 0) return "No industry is mostly hit through others.";
  const item = (h: HitRow): string => {
    const total = h.orderUsd[0] + h.orderUsd[1] + h.orderUsd[2] + h.orderUsd[3];
    return `${hitLabel(h)} (${formatUsd(hiddenUsd(h))} of ${formatUsd(total)} arrives at step 2 or later)`;
  };
  if (hidden.length === 1) {
    return `Trade screening misses one industry that is mostly hit through others: ${item(hidden[0] as HitRow)}.`;
  }
  return `Trade screening misses the largest hidden exposures: ${joinList(hidden.slice(0, maxItems).map(item))}.`;
}

/** A route with no industry between the shock and the hit: "direct from Taiwan electronics". */
export function directRouteLabel(sourceLabel: string): string {
  return `direct from ${sourceLabel}`;
}

/** Detail-panel sentence for one hit. */
export function hitSentence(row: HitRow, rank: number, topPathVia: string | null, topPathShare: number | null): string {
  const range = formatUsdRange(row.lossLowUsd, row.lossHighUsd);
  const pct = formatLossPctRange(row.lossLowPct, row.lossHighPct);
  let text = `${hitLabel(row)} loses ${range} of output (${pct}), rank ${rank} by low-end loss. ${capitalize(mainStepPhrase(row).replace(/^mostly/, "most of it arrives").replace(/^the largest part/, "the largest part arrives"))}.`;
  if (topPathVia !== null && topPathShare !== null) {
    text += ` The largest supply path, ${topPathVia}, carries ${formatShare(topPathShare)} of it.`;
  }
  return text;
}

/** Note under a range bar whose ends are equal. */
export function sameEndsNote(): string {
  return "same: no critical input is cut for this industry";
}

/** Note explaining the high end of one hit. */
export function highEndNote(row: HitRow): string {
  if (row.lossHighUsd <= row.lossLowUsd * 1.0001) return sameEndsNote();
  const reason = row.highReason ? ` because ${row.highReason}` : "";
  return `High end${reason}: output falls with the share of that input lost, once stocks run out and with no replacement.`;
}

/** Graph caption. */
export function captionSentence(pathCount: number, shownShare: number): string {
  const paths = pathCount === 1 ? "1 supply path" : `${pathCount} supply paths`;
  return `Shown: ${paths}, carrying ${formatShare(shownShare)} of the effect (low end). Every hit is in the results list. Click a node to open its paths.`;
}

/** Order split line: "1st step 58%  2nd step 15%  3rd step 8%  later steps 19%". */
export function orderSplitParts(split: OrderSplit): { label: string; share: number }[] {
  const total = split.reduce((a, b) => a + b, 0);
  return split.map((v, k) => ({ label: orderLabel((k + 1) as 1 | 2 | 3 | 4), share: total > 0 ? v / total : 0 }));
}

/**
 * Under the step bar (run C3): the knock-on that lands at step 2 or later, from
 * the run's Round nodes. "Two or more steps away: USD 11.7B to 47.0B".
 */
export function furtherStepsLine(lowUsd: number, highUsd: number | null): string {
  const amount = highUsd !== null && highUsd > lowUsd ? formatUsdRange(lowUsd, highUsd) : formatUsd(lowUsd);
  return `Two or more steps away: ${amount}`;
}

/** Learn, a data source row: "2026 edition. Year 2024. OECD. (2026) ..." */
export function dataSourceDetail(edition: string | undefined, year: number | undefined, credit: string): string {
  return [edition ? `${edition} edition` : "", year ? `Year ${year}` : "", credit].filter(Boolean).join(". ");
}

/** Learn, Limitations (run C3): industry averages dilute a cheap but critical input. */
export const DILUTION_LIMITATION = {
  id: "dilution",
  title: "Cheap critical inputs are diluted",
  text: "Industry data counts inputs by value. A chip worth a few dollars can stop a whole car, but in industry data chips are a tiny share of what the car industry buys.",
  bias: "understates",
  biasText: "Results can understate cases where a cheap input stops production. The high end treats some inputs as critical (Assumptions), but only as an industry average.",
} as const;

/** Fix form sentence: "Move USD 120M of supply from A to B." */
export function fixSentence(fromLabel: string, toLabel: string, amountUsd: number): string {
  return `Move ${formatUsd(amountUsd)} of supply from ${fromLabel} to ${toLabel}.`;
}

/**
 * Run button of the fix form, with the expected time from the parent's caps:
 * exact runs (presets) take 2 to 4 minutes here (measured), runs at the
 * USD 1M cut-off about 30 s.
 */
export function fixRunLabel(exact: boolean): string {
  return `Run fix and compare, about ${exact ? "2 to 3 min" : "30 s"}`;
}

/** "Running creates taiwan-chips-40-fix-1.rl. The baseline file stays unchanged." */
export function fixCreatesLine(file: string): string {
  return `Running creates ${file}. The baseline file stays unchanged.`;
}

/** Compare summary from world totals and the largest changes. */
export function compareSentence(
  worldDeltaLowUsd: number,
  bestLabel: string | null,
  bestDeltaUsd: number,
  worstLabel: string | null,
  worstDeltaUsd: number,
): string {
  let first: string;
  if (Math.abs(worldDeltaLowUsd) < 5e5) first = "The fix leaves the world loss about the same (low end).";
  else if (worldDeltaLowUsd < 0) first = `The fix lowers the world loss by ${formatUsd(-worldDeltaLowUsd)} (low end).`;
  else first = `The fix raises the world loss by ${formatUsd(worldDeltaLowUsd)} (low end).`;
  const parts: string[] = [];
  if (bestLabel && bestDeltaUsd < 0) parts.push(`${bestLabel} loses ${formatUsd(-bestDeltaUsd)} less`);
  if (worstLabel && worstDeltaUsd > 0) parts.push(`${worstLabel} loses ${formatUsd(worstDeltaUsd)} more`);
  return parts.length ? `${first} ${capitalize(joinList(parts))}.` : first;
}

/** Other exporters sentence: "... shipped USD 735.4B together, 3.2 times Taiwan's USD 226.4B." (run B4, G5). */
export function exportersSentence(rows: ExporterRow[], productName: string, year: number): string {
  const shocked = rows.find((r) => r.shocked);
  const others = rows.filter((r) => !r.shocked);
  if (!shocked || others.length === 0) return `No other exporters of ${productName} are recorded.`;
  const sum = others.reduce((a, r) => a + r.valueUsd, 0);
  const top = others[0];
  const ratio = shocked.valueUsd > 0 ? sum / shocked.valueUsd : 0;
  const topPart = top ? ` The largest, ${top.name}, shipped ${formatUsd(top.valueUsd)}.` : "";
  return `In ${year}, the next ${others.length} exporters of ${productName} shipped ${formatUsd(sum)} together, ${ratio.toFixed(1)} times ${shocked.name}'s ${formatUsd(shocked.valueUsd)}.${topPart}`;
}

/** Drawer tab names. */
export const DRAWER_TEXT = {
  cypher: "Cypher",
  exporters: "Other exporters",
} as const;

/** Words of the headline area. */
export const HEADLINE_TEXT = {
  hide: "Hide summary",
  show: "Show summary",
  how: "How it's calculated",
  more: "More",
  less: "Less",
} as const;

/** The headline folded to one line: "Direct hit USD 41.7B · knock-on USD 30.2B to 126B · world −0.07% to −0.2%". */
export function headlineOneLine(directHitUsd: number, knockOnLowUsd: number, knockOnHighUsd: number, worldPctLow: number, worldPctHigh: number): string {
  const knockOn = knockOnHighUsd > knockOnLowUsd ? formatUsdRange(knockOnLowUsd, knockOnHighUsd) : formatUsd(knockOnLowUsd);
  return `Direct hit ${formatUsd(directHitUsd)} · knock-on ${knockOn} · world ${formatLossPctRange(worldPctLow, worldPctHigh)}`;
}

/** Plain-word names of the two ends of every range (spec A4), in one place. */
export const END_LABELS = {
  low: "Dollar for dollar",
  high: "Line stops",
} as const;

/** Tooltips of the two ends. */
export const END_TIPS = {
  low: "Each industry loses as much output as the value of the inputs it did not get. No multiplying effect.",
  high: "If a critical input (like chips for cars) runs out, that share of production stops until stock or supply returns.",
} as const;

/** Technical terms and their tooltips (spec A4). Change the words here only. */
export const TERMS = {
  directHit: { label: "Direct hit", tip: "The value of the exports the shock cuts, during the shock." },
  knockOn: {
    label: "knock-on",
    tip: "Output lost by every other industry because inputs did not arrive, passed on through supply links. The direct hit is not counted.",
  },
  worldOutput: { label: "World output", tip: "Direct hit plus knock-on, as a share of world output during the shock." },
  hitThroughOthers: {
    label: "hit through others",
    tip: "Most of its loss arrives through other industries, one or more steps away from the shock.",
  },
  steps: {
    label: "Where the effect lands",
    tip: "How far down the supply chain the loss arrives. 1st step: buyers of the shocked industry. 2nd step: their buyers, and so on.",
  },
  untraced: {
    label: "Not traced further",
    tip: "Losses at or below the cut-off are counted but not passed on, to keep runs fast.",
  },
  criticalInput: {
    label: "Critical inputs",
    tip: "An input a buyer cannot run without. When it is short, the high end stops that share of production.",
  },
  substitution: { label: "Substitution", tip: "The share of a lost input that buyers can replace from other suppliers." },
  daysOfStock: { label: "Days of stock", tip: "Days a buyer keeps running on its stock of an input before it runs short." },
  endUse: { label: "End use", tip: "Which industries use the product, and in what shares. It decides who loses the product first." },
  hhi: {
    label: "HHI",
    tip: "Herfindahl-Hirschman index: how concentrated supply is. 0 is spread across many suppliers, 1 is one supplier.",
  },
  euScreen: {
    label: "EU screen",
    tip: "The EU's test for risky import dependence. A product is flagged when it passes most of the five tests.",
  },
  cutOff: {
    label: "Cut-off for tracing",
    tip: "Losses at or below this amount are counted but not passed on to the next step. Lower is more exact and slower.",
  },
  maxSteps: { label: "Maximum steps", tip: "Stop the ripple after this many steps. Later steps usually add very little." },
} as const;

/**
 * Indicators tab: the EU screen against the ripple. "Chips pass only 1 of 5
 * EU screening tests, yet the ripple shows large knock-on losses: screening
 * alone misses this."
 */
export function screeningGapSentence(productWord: string, testsPassed: number, testCount: number): string {
  return `${capitalize(productWord)} pass only ${testsPassed} of ${testCount} EU screening tests, yet the ripple shows large knock-on losses: screening alone misses this.`;
}

/** Short sector names for a supplier and buyer pair, "electronics → electrical equipment". */
export function sectorPairLabel(supplierShort: string, buyerShort: string): string {
  return `${supplierShort} → ${buyerShort}`;
}

/** "90 days", "1 day". */
export function daysText(days: number): string {
  const n = Math.round(days);
  return n === 1 ? "1 day" : `${n} days`;
}

/** "the 90-day shock". */
export function shockPeriod(durationDays: number): string {
  return `the ${Math.round(durationDays)}-day shock`;
}

/** Headline and list label: "Lost output during the 90-day shock". */
export function lostOutputLabel(durationDays: number): string {
  return `Lost output during ${shockPeriod(durationDays)}`;
}

/**
 * Detail panel: when the first shortage starts and when most of the loss
 * lands (low end). `firstShortDay` is the earliest start over all of an
 * industry's losses; `startDay` is the loss-weighted start.
 */
export function startDaySentence(firstShortDay: number, startDay: number, windowDays: number): string {
  if (windowDays <= 0) return "Stock covers the whole shock: no shortage.";
  const first = Math.round(firstShortDay);
  const most = Math.round(startDay);
  if (most <= first) return `First shortages around day ${first}. Most of the loss lands from then on.`;
  return `First shortages around day ${first}. Most of the loss lands from about day ${most}.`;
}

/** Note when pruning left part of the loss untraced. Null when the run was exact. */
export function untracedNote(untracedUsd: number, thresholdUsd: number): string | null {
  if (thresholdUsd <= 0 || untracedUsd <= 0) return null;
  return `${formatUsd(untracedUsd)} below the ${formatUsd(thresholdUsd)} cut-off was not traced further.`;
}

/** Note shown when the high end hit the runaway guard. */
export function runawayNote(): string {
  return "The high end hit the runaway guard: critical inputs applied in rounds 1 to 3 only.";
}

/** Progress line while the Cypher engine runs. */
export function progressSentence(round: number, industriesHit: number, lowSoFarUsd: number): string {
  if (round <= 0) return "Copying the base store and cutting the first supply links.";
  const hit = industriesHit === 1 ? "1 industry" : `${industriesHit.toLocaleString("en-US")} industries`;
  return `Round ${round}: ${hit} hit, ${formatUsd(lowSoFarUsd)} lost so far (low end).`;
}

/** Detail panel: the loss as a share of a full year's output, low end. */
export function annualShareSentence(lossLowAnnualPct: number): string {
  return `${formatLossPct(lossLowAnnualPct)} of a full year's output (low end).`;
}

/** The layout buttons in the top bar (run B4, G3): label and tooltip. */
export const LAYOUT_TEXT = {
  left: "Toggle presets panel",
  right: "Toggle results panel",
  drawer: "Toggle bottom panel",
  /** The right panel's own collapse button (run B5). */
  collapseRight: "Collapse results panel",
} as const;

/** Words of the ripple view (spec A1), in one place. */
export const RIPPLE_TEXT = {
  /** The two ideas of the graph, in two plain sentences (legend, caption and Learn). */
  rings: "Rings count supplier links from the shock, along each industry's main supplier, and the replay grows ring by ring.",
  steps: "When the loss arrives is shown in the effect bar and in each industry's card.",
  legend:
    "Rings count supplier links from the shock, along each industry's main supplier, and the replay grows ring by ring. When the loss arrives is shown in the effect bar and in each industry's card.",
  line: "line = main supplier",
  legendTip:
    "Rings count supplier links from the shock, along each industry's main supplier, and the replay grows ring by ring. When the loss arrives is shown in the effect bar and in each industry's card. A line joins an industry to its main supplier. Lines from the shock to ring 1 show for the industry you hover, select or focus.",
  ring1: "ring 1",
  ring2: "ring 2",
  ring3: "ring 3 and further",
  shock: "shock",
  later: "later steps",
  replay: "Replay the ripple",
  pause: "Pause",
  play: "Play",
  skip: "Skip to the end",
  /** Behind the "?" at the end of the graph legend (run B4, G2; it was the caption under the graph). */
  caption:
    "Rings count supplier links from the shock, along each industry's main supplier, and the replay grows ring by ring. When the loss arrives is shown in the effect bar and in each industry's card. Click a node to open its detail.",
  helpLabel: "How to read the graph",
  waiting: "Copying the base store and cutting the first supply links.",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  fit: "Fit",
  fullscreen: "Full screen",
  exitFullscreen: "Exit full screen",
  focusCountry: "Focus on a country",
  allCountries: "All countries",
  added: "Added to complete the chain.",
  addedForCountry: "Added for this country, with its main route to the shock.",
  ringNumber: "Ring",
  shockCardNote: "The shocked industry",
  noRounds: "This file has no stored rounds, so the ripple cannot be drawn. The list and the map still show the results.",
} as const;

/** Learn, "The ripple graph": the two ideas first, then how to read and use the picture. */
export const LEARN_RIPPLE_TEXT = `${RIPPLE_TEXT.rings} ${RIPPLE_TEXT.steps} A line joins an industry to its main supplier: the supplier that passed on most of its loss when it was first hit. Other links are not drawn, every line spans one ring, and the lines from the shock to ring 1 show only for the industry you hover, select or focus. Each step stores its 250 largest hits, so the picture is a sample: the counter says how many industries are drawn of all that were hit. An industry marked as added was not stored, so Ripple added it to complete the chain back to the shock. Zoom in to see more labels, hover to light a chain, and use Focus on a country to add its largest hits and fade the rest.`;

/** "Showing 412 of 4,627 industries hit". */
export function shownCounterText(shown: number, hitCount: number): string {
  const hit = Math.max(shown, hitCount);
  return `Showing ${shown.toLocaleString("en-US")} of ${hit.toLocaleString("en-US")} industries hit`;
}

/**
 * Results header: "1,116 over USD 1M at the high end, of 4,627 hit".
 * The list keeps industries whose high end is over the threshold, so many rows
 * show a low end under it.
 */
export function resultsCountText(overCount: number, hitCount: number, minUsd = 1e6): string {
  const hit = Math.max(overCount, hitCount);
  return `${overCount.toLocaleString("en-US")} over ${formatUsd(minUsd)} at the high end, of ${hit.toLocaleString("en-US")} hit`;
}

/** Under this much sold abroad a year, the settings warn that the ripple will be small. */
export const SMALL_ABROAD_USD = 1e8;

/** "none", "little" or "enough": how much the shock can pass on abroad. */
export type AbroadLevel = "none" | "little" | "enough";

export function abroadLevel(abroadUsd: number): AbroadLevel {
  if (abroadUsd <= 0) return "none";
  return abroadUsd < SMALL_ABROAD_USD ? "little" : "enough";
}

/**
 * Settings line under the chosen shock: "Output USD 900M a year. Sells USD 2.1B
 * a year to industries in other countries." For a product: "Exports USD 1.2B a
 * year of rare earth magnets to other countries."
 */
/** Why the direct hit can be larger than sales to industries abroad. */
export const DIRECT_HIT_ALSO = "The direct hit also counts households and governments abroad.";

export function exposureLine(exposure: ShockExposure, productNoun = "this product"): string {
  if (exposure.kind === "product") {
    return exposure.abroadUsd > 0
      ? `Exports ${formatUsd(exposure.abroadUsd)} a year of ${productNoun} to other countries.`
      : `Exports no ${productNoun} to other countries in the data.`;
  }
  // Run B2, X1: the line under the chosen industry, agreed word for word.
  const sells = exposure.abroadUsd > 0 ? `Sells ${formatUsd(exposure.abroadUsd)} a year to industries abroad.` : "Sells nothing to industries abroad.";
  return `${sells} ${DIRECT_HIT_ALSO}`;
}

/** Settings note when the shock can pass on little or nothing; null otherwise. */
export function exposureNote(exposure: ShockExposure): string | null {
  const level = abroadLevel(exposure.abroadUsd);
  if (level === "enough") return null;
  if (exposure.kind === "product") {
    return level === "none"
      ? "This product is not sold abroad in the data, so a cut to its exports passes nothing on."
      : "This product sells little abroad in the data, so the ripple will be small.";
  }
  // The line above already says "sells nothing"; the note says it once only (run B2, X1).
  return level === "none" ? "A cut to its exports passes nothing on to industries abroad." : "This industry sells little abroad in the data, so the ripple will be small.";
}

/** True when the run reached no industry beyond the shocked one. */
export function isNoRipple(totals: Pick<Totals, "knockOnLowUsd" | "knockOnHighUsd" | "hitIndustries" | "industriesHitAny">): boolean {
  const reached = totals.industriesHitAny ?? totals.hitIndustries;
  return reached === 0 && totals.knockOnLowUsd <= 0 && totals.knockOnHighUsd <= 0;
}

/** Results header when the run reached no industry beyond the shock. */
export const NO_RIPPLE_HEADER = "No industry hit beyond the shock";

/**
 * Why a run stopped at the shock: "The ripple stops at the shock. Rest of
 * Eastern Asia electronics sells nothing to industries abroad in the data."
 * Used in the graph and the summary. For a product shock the label is the
 * product noun.
 */
export function noRippleText(shockLabel: string, exposure: ShockExposure | null | undefined): string {
  const lead = "The ripple stops at the shock.";
  if (!exposure) return `${lead} No buyer runs short during the shock.`;
  const level = abroadLevel(exposure.abroadUsd);
  if (level === "enough") return `${lead} No buyer abroad runs short during the shock.`;
  const amount = level === "none" ? "nothing" : "very little";
  return exposure.kind === "product"
    ? `${lead} The exporter sells ${amount} of ${shockLabel} abroad in the data.`
    : `${lead} ${capitalize(shockLabel)} sells ${amount} to industries abroad in the data.`;
}

/** Tooltip of the results header: "In 77 countries". */
export function resultsCountriesText(countries: number): string {
  return countries === 1 ? "In 1 country" : `In ${countries.toLocaleString("en-US")} countries`;
}

/** One option of the country focus list: "China: USD 4.2B to 31B". */
export function focusOptionText(name: string, lossLowUsd: number, lossHighUsd: number): string {
  const total = lossHighUsd > lossLowUsd ? formatUsdRange(lossLowUsd, lossHighUsd) : formatUsd(lossLowUsd);
  return `${name}: ${total}`;
}

/** The line under the focus list when a country has nothing to draw. */
export function focusNothingText(countryName: string, hitCount: number, minUsd = 1e6): string {
  if (hitCount === 0) return `No industry in ${countryName} loses more than ${formatUsd(minUsd)} at the high end, so none is drawn.`;
  return `No industry in ${countryName} could be joined to the shock by a stored link, so none is drawn.`;
}

/** One row of the hover card. */
export interface RippleCardRow {
  label: string;
  value: string;
}

export interface RippleNodeCardInput {
  label: string;
  countryName: string;
  /** Total loss of the industry over every step, low and high end. */
  lossLowUsd: number;
  lossHighUsd: number;
  /** Total loss as a share of its own output during the shock (0.1 is 10%). */
  lossLowPct?: number | null;
  lossHighPct?: number | null;
  /** Supplier links from the shock along the main route (the ring). */
  links: number;
  /** First step with a loss. */
  step: number;
  /** True when only "this step or later" is known. */
  stepOrLater?: boolean;
  firstShortDay?: number | null;
  added?: boolean;
  /** Added because its country is focused. */
  addedForCountry?: boolean;
}

export interface RippleNodeCard {
  title: string;
  /** A short line under the title, for example "The shocked industry". */
  subtitle?: string;
  rows: RippleCardRow[];
  /** A short titled list under the rows, for example a country's largest hits. */
  list?: { title: string; rows: RippleCardRow[] };
  note: string | null;
}

/** The hover card of the shocked industry: its name, the cut and the direct hit. */
export function rippleShockCard(label: string, countryName: string, cut: number, directHitUsd: number): RippleNodeCard {
  return {
    title: `${countryName} · ${label}`,
    subtitle: RIPPLE_TEXT.shockCardNote,
    rows: [
      { label: "Cut", value: formatShare(cut) },
      { label: "Direct hit", value: formatUsd(directHitUsd) },
    ],
    note: null,
  };
}

/**
 * The small card shown when a node is hovered: industry and country, loss low
 * to high, share of own output, links from the shock, first step hit and first
 * short day.
 */
export function rippleNodeCard(input: RippleNodeCardInput): RippleNodeCard {
  const rows: RippleCardRow[] = [
    {
      label: "Loss (low to high)",
      value:
        input.lossHighUsd > input.lossLowUsd
          ? formatUsdRange(input.lossLowUsd, input.lossHighUsd)
          : formatUsd(input.lossLowUsd),
    },
  ];
  if (input.lossLowPct !== undefined && input.lossLowPct !== null && input.lossLowPct > 0) {
    rows.push({
      label: "Share of own output",
      value: formatLossPctRange(input.lossLowPct, input.lossHighPct ?? input.lossLowPct),
    });
  }
  rows.push({ label: "Links from the shock", value: String(input.links) });
  rows.push({ label: "First hit at step", value: input.stepOrLater ? `${input.step} or later` : String(input.step) });
  rows.push({
    label: "First short day",
    value:
      input.firstShortDay === undefined || input.firstShortDay === null
        ? "not available"
        : `day ${Math.round(input.firstShortDay)}`,
  });
  return {
    title: `${input.countryName} · ${input.label}`,
    rows,
    note: input.addedForCountry ? RIPPLE_TEXT.addedForCountry : input.added ? RIPPLE_TEXT.added : null,
  };
}

/**
 * Counters of the ripple at one replay frame (frame k shows rings 1 to k).
 * Nothing at frame 0. The knock-on total, from the run's totals, only at the
 * last frame: a sum of the drawn industries is not the knock-on total.
 * `totalRings` 0 means a live run, which has no ring count yet.
 */
export function rippleCounters(
  ring: number,
  totalRings: number,
  shown: number,
  industriesHit: number,
  knockOnLowUsd: number | null,
  untracedUsd: number,
): { label: string; value: string }[] {
  if (totalRings > 0 && ring <= 0) return [];
  const parts: { label: string; value: string }[] = [];
  if (totalRings > 0) parts.push({ label: "Ring", value: `${ring} of ${totalRings}` });
  parts.push({ label: "Showing", value: shownCounterText(shown, industriesHit).replace(/^Showing /, "") });
  const atEnd = totalRings > 0 && ring >= totalRings;
  if (atEnd && knockOnLowUsd !== null) parts.push({ label: "Knock-on (low end)", value: formatUsd(knockOnLowUsd) });
  if (atEnd && untracedUsd > 0) parts.push({ label: "Not traced further", value: formatUsd(untracedUsd) });
  return parts;
}

/** Tooltip of one industry in the ripple view. */
export function rippleNodeTitle(label: string, usdLow: number, links: number, step: number, viaLabel: string | null): string {
  const through = viaLabel ? `, main supplier ${viaLabel}` : "";
  const linkWord = links === 1 ? "1 link" : `${links} links`;
  return `${label}: ${formatUsd(usdLow)} lost (low end). ${linkWord} from the shock${through}. First hit at step ${step}.`;
}

/** Small status line while a run is open. */
export function runStatusLine(title: string, round: number, elapsedMs: number): string {
  const step = round > 0 ? ` · step ${round}` : "";
  return `${title}${step} · ${(elapsedMs / 1000).toFixed(1)} s`;
}

/** Words of the detail panel's "how the loss reaches this industry" section (spec A2). */
export const ROUTES_TEXT = {
  heading: "How the loss reaches this industry",
  routes: "Main routes",
  otherTip: "Many smaller routes, plus longer chains beyond three steps.",
  directOnly: "All of it comes straight from the shock.",
  trace: "Trace upstream",
  traceHint: "Its largest suppliers in this scenario. Click one to see its own suppliers. Links under USD 10k are not stored, so not shown.",
  shock: "the shock",
  loop: "already shown above",
  noSuppliers: "No supplier passed on more than USD 10k.",
} as const;

/** "Taiwan electronics → China electronics → Germany motor vehicles". */
export function routeLabel(chain: { countryName: string; name: string }[]): string {
  return chain.map((node) => `${node.countryName} ${node.name}`).join(" \u2192 ");
}

/** "from day 12", or "" when the day is not known (older files). */
export function routeStartText(startDay: number | null): string {
  return startDay === null ? "" : `from day ${Math.round(startDay)}`;
}

/** "Other routes: 29%". */
export function otherRoutesText(share: number): string {
  return `Other routes: ${formatShare(share)}`;
}

/** Trace-upstream node: "USD 120M · short from day 9". */
export function upstreamNodeText(usdLow: number, firstShortDay: number, shock: boolean): string {
  if (shock) return `${formatUsd(usdLow)} \u00B7 ${ROUTES_TEXT.shock}`;
  return `${formatUsd(usdLow)} \u00B7 short from day ${Math.round(firstShortDay)}`;
}

/** Words of the "Advanced" section (spec A5). */
export const ADVANCED_TEXT = {
  title: "Advanced",
  cutOffLine: "Losses at or below this are counted but not passed on. Lower is more exact and slower.",
  stepsLine: "Stop the ripple after this many steps. Later steps usually add very little.",
  noCap: "No cap",
} as const;

/** "USD 0 (exact)", "USD 100K", "USD 1M (default)", "USD 10M". */
export function cutOffChoiceLabel(usd: number): string {
  if (usd <= 0) return "USD 0 (exact)";
  return usd === 1e6 ? `${formatUsd(usd)} (default)` : formatUsd(usd);
}

/** What the last run left untraced, for the Advanced section. */
export function lastRunUntracedText(untracedUsd: number, thresholdUsd: number): string {
  if (thresholdUsd <= 0) return "The last run was exact: nothing was cut off.";
  return `Last run: ${untracedNote(untracedUsd, thresholdUsd) ?? "nothing fell below the cut-off."}`;
}

/** "Chip stocks" choice (Assumptions, Days of stock, and Edit scenario, Advanced). */
export const CHIP_STOCK_TEXT = {
  label: "Chip stocks",
  tip: "Days of chips a buyer holds. US Department of Commerce survey (2022): a median of 40 days in 2019, under 5 days in 2021 during the shortage.",
  options: {
    normal: "Normal (40 days, 2019)",
    thin: "Thin (5 days, 2021 shortage)",
  } as Record<string, string>,
  line: "Thin stocks make the ripple reach buyers sooner.",
} as const;

/** Label for one chip stock choice, or a plain fallback for a value set by hand. */
export function chipStockOptionLabel(name: string, days: number, year: number | null): string {
  return CHIP_STOCK_TEXT.options[name] ?? `${name} (${days} days${year ? `, ${year}` : ""})`;
}

/** The chip stock choice when the days were typed by hand. */
export function chipStockCustomLabel(days: number): string {
  return `Your value (${days} ${days === 1 ? "day" : "days"})`;
}

/** Days of stock in Assumptions: the basis tag on each value and its tooltip. */
export const STOCK_BASIS_TEXT = {
  measured: { tag: "Measured", tip: "Computed from US Census data for this sector." },
  benchmark: { tag: "Benchmark", tip: "A published general figure, not specific to this sector." },
  assumption: { tag: "Assumption", tip: "A labeled modelling choice." },
  placeholder: { tag: "Placeholder", tip: "A stand-in until real data replaces it." },
  user: { tag: "Set by you", tip: "A value you typed. Reset to defaults to go back." },
} as const;

/**
 * Words for a sector when it is the shocked or supplying input in the settings
 * panel. Sector C26 is all electronics; the model's stock rule and the preset
 * are about chips, so the panel says chips.
 */
export const INPUT_NOUN_BY_SECTOR: Readonly<Record<string, string>> = { C26: "chips" };

/** The panel's word for a supplying sector: "chips" for C26, else its short name. */
export function inputNoun(code: string, shortName: string): string {
  return INPUT_NOUN_BY_SECTOR[code] ?? shortName;
}

/** The one line for service and utility buyers' inputs from goods suppliers (days of stock). */
export const GOODS_INPUT_STOCK_TEXT = {
  label: "Goods into service and utility buyers",
  tip: "Services, utilities and transport buying goods: computers, supplies, parts. Their own default is for inputs from other services, utilities and transport.",
} as const;

/** The label of a group stock rule: "goods" suppliers into "services" buyers, else the two group names. */
export function stockGroupLabel(supplierGroup: string, buyerGroup: string): string {
  if (supplierGroup === "goods" && buyerGroup === "services") return GOODS_INPUT_STOCK_TEXT.label;
  return `Days of stock: ${supplierGroup} into ${buyerGroup}`;
}

/** Tooltip for one value: the method with its real numbers, then the source. */
export function stockMethodTip(method: string | undefined, source: string, fallback: string): string {
  const body = method && method.length > 0 ? method : fallback;
  return source && source !== "Set by you" ? `${body} Source: ${source}.` : body;
}

/** One setting change in plain words: "How much is cut changed from 40% to 60%." */
export function settingChangeSentence(label: string, before: string, after: string): string {
  return `${label} changed from ${before} to ${after}.`;
}

/** A short word for a setting's basis: a stock basis, else default, set by you or the scenario. */
export function stockBasisWord(basis: string): string {
  if (basis === "user") return "Set by you";
  if (basis === "scenario") return "Scenario";
  if (basis === "default") return "Default";
  const known = STOCK_BASIS_TEXT[basis as keyof typeof STOCK_BASIS_TEXT];
  return known ? known.tag : basis;
}

/** The one-line substitution note in the Scenario settings panel. */
export const SUBSTITUTION_NOTE =
  "After the 2011 Japan earthquake, short-run replacement of lost inputs was close to zero. The default is 0%.";

/** Words of the Scenario settings panel. Generic UI words only; sentence text lives in functions. */
export const SETTINGS_TEXT = {
  title: "Scenario settings",
  open: "Scenario settings",
  run: "Run",
  cancel: "Cancel",
  loading: "Loading settings...",
  changes: "Changes",
  noChanges: "No changes from the current scenario.",
  resetSection: "Reset to defaults",
  resetAll: "Reset all to defaults",
  runHelp: "Running creates a new scenario from these settings.",
  addCritical: "Add a critical pair",
  custom: "Custom",
  noStock: "No stock",
  chooseCountries: "Choose countries",
  allCountries: "All countries",
  savesAs: "Saves as",
  advancedNote: "Closed by default. Every value used in the run is here.",
  close: "Close settings",
  running: "Running...",
  add: "Add",
  stockList: "Days of stock",
  criticalPairs: "Critical pairs",
  substitutionPairs: "Substitution per pair",
  tracingCaps: "Tracing caps",
  endUseNote: "Default weights are used until you set a share.",
  sectionTitles: {
    shock: "The shock",
    questions: "Key questions for this shock",
    advanced: "Advanced",
  },
} as const;

/** The question above the critical-pair toggles: "Which industries stop without chips?" */
export function criticalQuestionText(inputNoun: string): string {
  return `Which industries stop without ${inputNoun}?`;
}

/** Collapsed summary of the per-sector values: "3 to 88 days by buyer sector: 19 measured, 8 benchmark, 23 assumption." */
export function stockSummaryLine(minDays: number, maxDays: number, counts: Partial<Record<string, number>>): string {
  const range = minDays === maxDays ? `${minDays} days for every buyer sector` : `${minDays} to ${maxDays} days by buyer sector`;
  const parts = (["measured", "benchmark", "assumption", "placeholder", "user"] as const)
    .filter((key) => (counts[key] ?? 0) > 0)
    .map((key) => `${counts[key]} ${key === "user" ? "set by you" : key}`);
  return parts.length > 0 ? `Other inputs: ${range}: ${parts.join(", ")}.` : `Other inputs: ${range}.`;
}

/** Words of the map (run B1.6). */
export const MAP_TEXT = {
  showCountries: "Show the country list",
  hideCountries: "Hide the country list",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  fit: "Fit",
  low: "Low end",
  high: "High end",
  share: "Share of output",
  usd: "USD lost",
  legendShare: "Share of output lost",
  legendUsd: "USD lost",
  largestHits: "Largest hits",
  legendDirect: "direct trade from the shock",
  legendRoute: "route of the selected industry",
  noLoss: "No loss",
  bound: "Map bound",
  metric: "Map colors",
  countries: "Countries",
  aria: "World map of output loss. Click a country to focus on it.",
  credit:
    "Country shapes: Natural Earth 1:110m, public domain. Countries outside the model or with no loss are gray. Singapore and Hong Kong have no shape at this scale: they are dots at their capitals, an approximation.",
} as const;

/** The map legend's title: "Share of output lost, low end". */
export function mapLegendTitle(metric: "share" | "usd", bound: "low" | "high"): string {
  return `${metric === "share" ? MAP_TEXT.legendShare : MAP_TEXT.legendUsd}, ${bound === "low" ? "low end" : "high end"}`;
}

/** The hover card of a country on the map: its loss low to high, in USD and as a share, and its largest hits. */
export function mapCountryCard(
  name: string,
  loss: { lowUsd: number; highUsd: number; lowPct: number; highPct: number },
  top: { name: string; lossLowUsd: number }[],
): RippleNodeCard {
  const rows: RippleCardRow[] = [
    { label: "Loss (low to high)", value: loss.highUsd > loss.lowUsd ? formatUsdRange(loss.lowUsd, loss.highUsd) : formatUsd(loss.lowUsd) },
    { label: "Share of output", value: formatLossPctRange(loss.lowPct, loss.highPct) },
  ];
  return {
    title: name,
    rows,
    list: top.length > 0 ? { title: MAP_TEXT.largestHits, rows: top.map((hit) => ({ label: hit.name, value: formatUsd(hit.lossLowUsd) })) } : undefined,
    note: null,
  };
}

/** Words of the scenario file list (export and delete) and the detail panel footer. */
export const FILE_TEXT = {
  exportTitle: "Export file",
  deleteTitle: "Delete file",
  deleteBody: "This deletes the scenario file from this computer. It cannot be undone.",
  deleteAction: "Delete",
  cancel: "Cancel",
  deleteFailed: "Could not delete this scenario.",
  exportFailed: "Could not export this scenario.",
} as const;

export function exportFileLabel(file: string): string {
  return `Export ${file}`;
}

/** Title of the delete dialog: "Delete b15-after-2.rl?". */
export function deleteDialogTitle(file: string): string {
  return `Delete ${file}?`;
}

export function deleteFileLabel(file: string): string {
  return `Delete ${file}`;
}

/**
 * Display names of the ICIO areas that are not single countries
 * (`is_economy = 0`). They group the smaller countries OECD ICIO does not
 * list one by one, so they stay in the data and results under a plain name.
 */
export const REGION_NAMES: Readonly<Record<string, string>> = {
  A2_X: "Rest of Northern America",
  A7_X: "Rest of South America",
  A9_X: "Rest of Latin America and the Caribbean",
  E_O: "Rest of Europe",
  F4_X: "Rest of Northern Africa",
  F6_X: "Rest of Sub-Saharan Africa",
  O_O: "Rest of Oceania",
  S2_X: "Rest of Eastern Asia",
  S3_X: "Rest of Western Asia",
  S4_X: "Rest of Central Asia",
  S7_X: "Rest of Southern Asia",
  S8_X: "Rest of Southeast Asia",
  ROW: "Rest of the world",
};

/** The display name of a region: from the list, else "X unspecified" and "Other X" become "Rest of X". */
export function regionDisplayName(iso3: string, name: string): string {
  const known = REGION_NAMES[iso3];
  if (known) return known;
  const unspecified = /^(.*) unspecified$/i.exec(name);
  if (unspecified?.[1]) return `Rest of ${unspecified[1]}`;
  const other = /^Other (.*)$/i.exec(name);
  if (other?.[1]) return `Rest of ${other[1]}`;
  return name;
}

/** Words of the country pickers. */
export const COUNTRY_PICKER_TEXT = {
  countries: "Countries",
  regions: "Other regions (smaller countries grouped together)",
} as const;

/** Glossary entry for the regions that are not single countries. */
export const REGIONS_GLOSSARY = {
  term: "Other regions",
  meaning:
    "Groups of smaller countries, such as \"Rest of Eastern Asia\". OECD ICIO lists the larger economies one by one and puts the rest of each region in one group. They carry real trade, so they stay in the results.",
  example: "\"Rest of the world\" holds the countries that fit no other group.",
} as const;

/** The reason "Send supply here" is disabled, shown as its tooltip. */
export const SEND_SUPPLY_REASON = "Supply can only be sent to direct buyers of the shocked industry.";

/* ------------------------------------------------------------ run B2 */

/** The intro screen (run B2, I1). Agreed with the team: word for word. */
export const INTRO_TEXT = {
  headline: "What breaks when supply stops?",
  lines: [
    "In 2021, missing chips wiped out more than 9.5 million vehicles of planned production.",
    "The EU has committed to stress-testing its critical supply chains. Trade data shows direct suppliers, not the supplier's supplier.",
    "Ripple follows a supply shock through 4,800 industries worldwide and shows who runs short, when, and by which route.",
    "Start with a 40% cut in Taiwan's chip exports and follow it to China's construction industry: it buys no chips from Taiwan, yet loses up to USD 3.1B.",
  ],
  /** The figure the first line's stat block shows large (run B2.1, I). */
  statFigure: "9.5 million",
  tour: "Guided tour: Taiwan",
  build: "Build my own shock",
  skip: "Skip to the app",
  sources: "Sources: S&P Global Mobility (2023), European Commission (2023), OECD (2024).",
  videoAlt: "The Taiwan ripple graph: the shock in the center, the hit industries on rings around it.",
  replay: "Replay intro",
} as const;

/** The test-a-fix form, the Fixes menu and Compare (run B2, F2). Agreed with the team: word for word. */
export const FIX_TEXT = {
  title: "Test a fix",
  titleAnother: "Test another fix",
  cancel: "Cancel",
  kinds: {
    stock: { name: "More stock", text: "buyers hold more days of the lost input." },
    substitution: { name: "Other suppliers", text: "buyers replace part of the lost input from elsewhere." },
    move: { name: "Who gets supply first", text: "move some of the remaining supply from one buyer to another." },
  },
  daysField: "Days of stock",
  shareField: "Share replaced",
  moveNote: "This decides who pays: one buyer gains, the other loses.",
  whoMove: "Who: the two buyers you pick.",
  fileName: "New file name",
  max: "3 fixes max. Delete one to test another.",
  perCountry: "Per-country fixes are not available yet.",
  /** The Thin preset when it is offered as a comparison (never called a fix). */
  thinLabel: "Thin stocks (2021)",
  baseline: "Baseline",
  fixes: "Fixes",
  compare: "Compare",
  testButton: "Test a fix",
  low: "Low end",
  high: "High end",
  showing: "Showing:",
  better: "Better",
  worse: "Worse",
  same: "About the same",
  fixesMenu: "Fixes of this baseline",
  noFixes: "No fix yet",
  moveFrom: "Move supply from",
  moveTo: "To",
  moveToAria: "Move supply to",
  amount: "Amount (USD millions)",
  amountAria: "Amount in USD millions",
  twoIndustries: "Pick two different industries.",
} as const;

/** "Still receives USD 1.9B after the cut." */
export function fixRemainingText(usd: number): string {
  return `Still receives ${formatUsd(usd)} after the cut.`;
}

/** "Lost USD 165M in this scenario." */
export function fixLostText(usd: number): string {
  return `Lost ${formatUsd(usd)} in this scenario.`;
}

/** "Restore full loss: USD 165M" */
export function fixRestoreText(usd: number): string {
  return `Restore full loss: ${formatUsd(usd)}`;
}

/** "Cap USD 165M. Ripple stops you above it. Shown as USD 165M." */
export function fixCapText(capUsd: number, amountUsd: number): string {
  return `Cap ${formatUsd(capUsd)}. Ripple stops you above it. Shown as ${formatUsd(amountUsd)}.`;
}

/** A change counts as "about the same" under this (USD, absolute). */
export const SAME_CHANGE_USD = 1e6;

/** Fix kind card: "More stock: buyers hold more days of the lost input." */
export function fixKindCard(kind: keyof typeof FIX_TEXT.kinds): string {
  const entry = FIX_TEXT.kinds[kind];
  return `${entry.name}: ${entry.text}`;
}

/** "Chip buyers" for chips; "Buyers of <noun>" for any other input. */
function inputBuyers(noun: string): string {
  return noun === "chips" ? "Chip buyers" : `Buyers of ${noun}`;
}

/** "40" or "24 to 70": the parent's days of stock of the shocked input (buyers can differ). */
export function daysSpan(min: number, max: number): string {
  return Math.round(min) === Math.round(max) ? `${Math.round(min)}` : `${Math.round(min)} to ${Math.round(max)}`;
}

/** Hint under "Days of stock": "Now: 40 days". */
export function fixNowDays(min: number, max: number): string {
  return `Now: ${daysSpan(min, max)} days`;
}

/** Hint under "Share replaced": "Now: 0%". */
export function fixNowShare(share: number): string {
  return `Now: ${formatShare(share)}`;
}

/**
 * "Chip buyers hold 60 days of chips instead of 40." The fix is a floor, so
 * when some buyers already hold more: "Buyers of pharmaceuticals hold at least 60
 * days of pharmaceuticals; those that hold more keep it (now 3 to 88 days)."
 */
export function fixStockSentence(noun: string, days: number, now: { min: number; max: number }): string {
  if (Math.round(now.max) > Math.round(days)) {
    return `${inputBuyers(noun)} hold at least ${daysText(days)} of ${noun}; those that hold more keep it (now ${daysSpan(now.min, now.max)} days).`;
  }
  return `${inputBuyers(noun)} hold ${daysText(days)} of ${noun} instead of ${daysSpan(now.min, now.max)}.`;
}

/** "Chip buyers replace 20% of the lost chips from other suppliers." */
export function fixSubstitutionSentence(noun: string, share: number): string {
  return `${inputBuyers(noun)} replace ${formatShare(share)} of the lost ${noun} from other suppliers.`;
}

/** "Who: every industry that buys chips, at every step." */
export function fixWhoLine(noun: string): string {
  return `Who: every industry that buys ${noun}, at every step.`;
}

/** Short country names for the Fixes menu. */
const SHORT_COUNTRY: Readonly<Record<string, string>> = { USA: "US", GBR: "UK" };
/** Short buyer nouns for the Fixes menu, by sector. */
const SHORT_BUYER: Readonly<Record<string, string>> = { C29: "cars" };

/** "Singapore to US cars": a move by its two countries and the receiving sector. */
export function moveShortName(
  from: { country: string; countryName: string },
  to: { country: string; countryName: string; sector: string; sectorShort: string },
): string {
  const short = (code: string, name: string) => SHORT_COUNTRY[code] ?? name;
  return `${short(from.country, from.countryName)} to ${short(to.country, to.countryName)} ${SHORT_BUYER[to.sector] ?? to.sectorShort}`;
}

/** Short name of a stock or substitution fix: "More stock: 60 days", "Other suppliers: 20%". */
export function settingFixShortName(fix: { kind: "stock"; days: number } | { kind: "substitution"; share: number }): string {
  return fix.kind === "stock"
    ? `${FIX_TEXT.kinds.stock.name}: ${daysText(fix.days)}`
    : `${FIX_TEXT.kinds.substitution.name}: ${formatShare(fix.share)}`;
}

/** World change at both ends: "The fix lowers the world loss by USD X at the low end and USD Y at the high end." */
export function compareWorldSentence(deltaLowUsd: number, deltaHighUsd: number, subject = "The fix"): string {
  const sign = (d: number) => (Math.abs(d) < SAME_CHANGE_USD / 2 ? 0 : d < 0 ? -1 : 1);
  const low = sign(deltaLowUsd);
  const high = sign(deltaHighUsd);
  const amount = (d: number) => formatUsd(Math.abs(d));
  if (low === 0 && high === 0) return `${subject} leaves the world loss about the same at both ends.`;
  if (low === 0 || high === 0) {
    const moved = low === 0 ? high : low;
    const end = low === 0 ? "high" : "low";
    const other = low === 0 ? "low" : "high";
    const verb = moved < 0 ? "lowers" : "raises";
    return `${subject} ${verb} the world loss by ${amount(low === 0 ? deltaHighUsd : deltaLowUsd)} at the ${end} end and leaves it about the same at the ${other} end.`;
  }
  if (low === high) {
    const verb = low < 0 ? "lowers" : "raises";
    return `${subject} ${verb} the world loss by ${amount(deltaLowUsd)} at the low end and ${amount(deltaHighUsd)} at the high end.`;
  }
  return low < 0
    ? `${subject} lowers the world loss by ${amount(deltaLowUsd)} at the low end but raises it by ${amount(deltaHighUsd)} at the high end.`
    : `${subject} raises the world loss by ${amount(deltaLowUsd)} at the low end but lowers it by ${amount(deltaHighUsd)} at the high end.`;
}

/** Largest gainer and loser at one end: "Singapore electronics loses USD 1.1B less; China electronics loses USD 1.2B more." */
export function compareMoversSentence(
  best: { label: string; deltaUsd: number } | null,
  worst: { label: string; deltaUsd: number } | null,
): string {
  const parts: string[] = [];
  if (best && best.deltaUsd <= -SAME_CHANGE_USD) parts.push(`${best.label} loses ${formatUsd(-best.deltaUsd)} less`);
  if (worst && worst.deltaUsd >= SAME_CHANGE_USD) parts.push(`${worst.label} loses ${formatUsd(worst.deltaUsd)} more`);
  return parts.length > 0 ? `${parts.join("; ")}.` : "";
}

/** Signed change in USD for labels and tables: "−USD 1.1B", "+USD 45M", "USD 0". */
export function formatUsdChange(deltaUsd: number): string {
  if (Math.abs(deltaUsd) < 0.5) return "USD 0";
  return deltaUsd < 0 ? `\u2212${formatUsd(-deltaUsd)}` : `+${formatUsd(deltaUsd)}`;
}

/** Graph label in the change view: "Singapore · electronics USD 1.1B better" (run B4, C). */
export function changeLabel(label: string, deltaUsd: number): string {
  return `${label} ${compareRowChange(deltaUsd)}`;
}

/** Hover card of a node in the change view: the change as its subtitle ("USD 1.1B better"), then the baseline and fix values. */
export function changeCard(
  title: string,
  values: { baseUsd: number; fixUsd: number },
  labels: { base: string; fix: string },
): RippleNodeCard {
  return {
    title,
    subtitle: compareRowChange(values.fixUsd - values.baseUsd),
    rows: [
      { label: labels.base, value: formatUsd(values.baseUsd) },
      { label: labels.fix, value: formatUsd(values.fixUsd) },
    ],
    note: null,
  };
}

/**
 * A change at both ends, as words (run B4, C): "USD 16.9B to 53.8B worse than
 * the baseline", or, when the ends go different ways or one is about the
 * same, "Low end USD 44.9M worse, high end USD 6.1B better than the baseline."
 */
function changeAtEnds(
  low: number,
  high: number,
  same: (delta: number) => boolean,
  amount: (size: number) => string,
  range: (lowSize: number, highSize: number) => string,
): string {
  const way = (delta: number) => (delta < 0 ? "better" : "worse");
  if (same(low) && same(high)) return COMPARE_SAME_AS_BASELINE;
  if (!same(low) && !same(high) && way(low) === way(high)) return `${range(Math.abs(low), Math.abs(high))} ${way(low)} than the baseline`;
  const end = (name: string, delta: number) => (same(delta) ? `${name} ${COMPARE_SAME}` : `${name} ${amount(Math.abs(delta))} ${way(delta)}`);
  return `${end("Low end", low)}, ${end("high end", high)} than the baseline.`;
}

/** The drawer's Compare table (run B4, G4). */
export const COMPARE_TABLE_TEXT = {
  exportCsv: "Export CSV",
  usd: "USD",
  change: "Change",
} as const;

/** The server's message when its port is taken; it exits instead of serving. */
export function portInUseMessage(port: number): string {
  return `Port ${port} is in use. Stop the other Ripple server or set PORT.`;
}

/**
 * Name of the world row in Compare. It counts the knock-on only, like the
 * headline's "knock-on" figure: a fix never changes the direct hit (the
 * shocked industry's lost sales), so the change is the same either way.
 */
export const COMPARE_WORLD_LABEL = "World knock-on";

/** The chevron of a country row in the Compare table: "Show industries in China". */
export function compareExpandLabel(countryName: string, open: boolean): string {
  return `${open ? "Hide" : "Show"} industries in ${countryName}`;
}

/** "about the same": a change under USD 1M (or under 0.0005 percentage points). */
export const COMPARE_SAME = "about the same";
export const COMPARE_SAME_AS_BASELINE = "About the same as the baseline";

/** Compare, under the knock-on loss: the change at both ends in USD (run B4, C). */
export function compareUsdChangeLine(deltaLowUsd: number, deltaHighUsd: number): string {
  return changeAtEnds(deltaLowUsd, deltaHighUsd, (d) => Math.abs(d) < SAME_CHANGE_USD, formatUsd, formatUsdRange);
}

/** Percentage points without a sign: 0.00016 -> "0.016". */
function ppNumber(frac: number): string {
  const pp = Math.abs(frac) * 100;
  return pp.toFixed(pp < 0.1 ? 3 : 2);
}

/** Compare, under world output: "0.016 to 0.051 percentage points worse than the baseline" (run B4, C). */
export function comparePpChangeLine(deltaLowPp: number, deltaHighPp: number): string {
  const same = (d: number) => Number(ppNumber(d)) === 0;
  const range = (a: number, b: number) => (ppNumber(a) === ppNumber(b) ? `${ppNumber(a)} percentage points` : `${ppNumber(a)} to ${ppNumber(b)} percentage points`);
  return changeAtEnds(deltaLowPp, deltaHighPp, same, (size) => `${ppNumber(size)} percentage points`, range);
}

/** Compare, the graph's ring box: "3 better, 1,449 worse" at the chosen end (C2). */
export function compareCountsText(better: number, worse: number): string {
  return `${better.toLocaleString("en-US")} better, ${worse.toLocaleString("en-US")} worse`;
}

/** Compare, one change in USD (run B4, C): "USD 5.8B worse", "USD 2.8B better", or "about the same" (under USD 1M). No signs. */
export function compareRowChange(deltaUsd: number): string {
  if (Math.abs(deltaUsd) < SAME_CHANGE_USD) return COMPARE_SAME;
  return `${formatUsd(Math.abs(deltaUsd))} ${deltaUsd < 0 ? "better" : "worse"}`;
}

/** Compare, over the map (C5). */
export const COMPARE_MAP_NOTE = "The map shows the scenario's loss, not the change.";

/** "Fix 2" in the graph's fix picker and the table heads. */
export function fixNumberLabel(n: number): string {
  return `Fix ${n}`;
}

/** Tour amounts: the app's one USD format (run B2.1, P1), so the tour and the panels agree. */
export function tourUsd(usd: number): string {
  return formatUsd(usd);
}

export function tourUsdRange(low: number, high: number): string {
  return formatUsdRange(low, high);
}

/** "Thailand, Singapore and China" for the tour's share sentence. */
function tourPlaces(names: string[]): string {
  return joinList(names);
}

/**
 * The guided tour on the Taiwan preset (run B2, T1). Fixed texts are agreed
 * with the team word for word; the numbers come from the results.
 */
export const TOUR_TEXT = {
  back: "Back",
  next: "Next",
  end: "End tour",
  showMe: "Show me",
  step1: "Taiwan cuts its chip exports by 40% for 180 days. This cut is hypothetical, sized from 2024 trade data.",
  step1Action: "Click the shock to see what it takes away.",
  step2: "Each ring is one more supplier link away from Taiwan.",
  step2Action: "Click Replay the ripple.",
  step3Learn: "Every number links to how it is made. Open How it's calculated after the tour.",
  step5Country: "Find China: pick it in the Country menu.",
  step5Industry: "Click China \u00b7 construction.",
  step5Map: "Click Map to see the route.",
  step6: "That route is a graph query.",
  step6Action: "Click View Cypher.",
  step6Run: "Click Run to run the query.",
  step6After:
    "This query just ran on the scenario's Relate file, inside the app. Each scenario is a Relate file. Open it in Neo4j Browser with relate serve --bolt and run the same query.",
  step8: "Test a fix, change the settings, or build your own shock. Limits and sources are under Learn.",
  step8Buttons: {
    fix: "Test a fix",
    settings: "Scenario settings",
    build: "Build my own shock",
    explore: "Explore on my own",
  },
} as const;

/** The Cypher tab's run button and its empty result line. */
export const CYPHER_TEXT = {
  run: "Run",
  running: "Running\u2026",
  notRun: "not run yet",
  /** One plain line above each query (run B3, F5). The first is agreed word for word. */
  describeUpstream: "Which industries passed the most loss to this industry? Follows SUPPLIES and SHOCK_LINK links in the scenario file.",
  describeRoutes: "Which routes from the shock carry the most loss to this industry? Follows SHOCK_LINK and up to two SUPPLIES links in the scenario file.",
  describeSample: "Five industries and their names, read from the scenario file.",
  describeOwn: "Your own query on the scenario file. Only read queries run.",
  serveLead: "This scenario is a real Relate file you can serve and open in Neo4j Browser. The same file gives the same answer.",
  serveThen:
    "Run it from the Ripple folder. Then open Neo4j Browser at https://browser.neo4j.io, connect to bolt://127.0.0.1:7687 with no authentication, and paste the query. Set the parameters first, for example :param target => \"CHN_F\". The Relate CLI version must match the store (1.5.0).",
} as const;

/**
 * The command that serves a scenario file over Bolt (run B4, T5). With
 * `--auth none` Relate accepts WebSocket connections from loopback pages only,
 * so the hosted Neo4j Browser's origin is allowed by name.
 */
export function relateServeCommand(path: string): string {
  return `relate serve --database ${path} --bolt 7687 --read-only --auth none --ws-allow-origin https://browser.neo4j.io`;
}

/**
 * How the tour names an industry in a sentence: "China's electronics makers"
 * for a factory sector (ICIO codes starting with C), "China's construction
 * industry" otherwise.
 */
export function industryPhrase(countryName: string, shortName: string, sector: string): string {
  return `${countryName}'s ${shortName} ${sector.startsWith("C") ? "makers" : "industry"}`;
}

/**
 * Step 6 after the Run beat (run B3, F5), with the query's first row filled in.
 * Agreed with the team: word for word.
 */
export function tourCypherAfterText(topAnswer: string): string {
  return `The query asks: which industries passed the most loss to China's construction industry? It follows the supply links in the scenario file. Top answer: ${topAnswer}, the same route as the map. Each scenario is a Relate file. You can open this same file in Neo4j Browser; the command is in the Cypher tab.`;
}

/** The command in the tour's Cypher step, shown in monospace. */
export const TOUR_CODE = "relate serve --bolt";

/** Each step of a run stores this many of its largest hits (the engine's REACHED_TOP; a server test keeps them equal). */
export const REACHED_PER_STEP = 250;

/** "Step 3 of 8". */
export function tourStepCount(step: number, total: number): string {
  return `Step ${step} of ${total}`;
}

/** Step 1, after the click: "Buyers abroad lose USD 41.7B of chips. They are 283 industries that buy straight from Taiwan." */
export function tourDirectHitText(directHitUsd: number, inputNounPlural: string, buyers: number, exporterName: string): string {
  return `Buyers abroad lose ${tourUsd(directHitUsd)} of ${inputNounPlural}. They are ${buyers.toLocaleString("en-US")} industries that buy straight from ${exporterName}.`;
}

/** Step 2, after the replay: "4,627 industries are hit. The graph draws the 250 largest at each step, 563 in all, so it stays readable." */
export function tourHitCountText(hitAny: number, perStep: number, drawn: number): string {
  return `${hitAny.toLocaleString("en-US")} industries are hit. The graph draws the ${perStep.toLocaleString("en-US")} largest at each step, ${drawn.toLocaleString("en-US")} in all, so it stays readable.`;
}

/**
 * Step 3: "Other industries lose USD 30.2B to 125.8B of output. Low end (Dollar
 * for dollar): each missing dollar of chips costs a dollar of output down the
 * chain. High end (Line stops): a factory stops when a critical input runs out."
 */
export function tourKnockOnText(lowUsd: number, highUsd: number, inputNoun: string): string {
  return `Other industries lose ${tourUsdRange(lowUsd, highUsd)} of output. Low end (${END_LABELS.low}): each missing dollar of ${inputNoun} costs a dollar of output down the chain. High end (${END_LABELS.high}): a factory stops when a critical input runs out.`;
}

/**
 * Step 3, second part, over the step bar: "Most of it lands one step from
 * Taiwan. But up to USD 47.0B lands two or more steps away." `furtherUpToUsd`
 * is the bar's "Two or more steps away" high end (its low end when no high end
 * is known). Under half at the first step, the share is said instead of "Most".
 */
export function tourStepsText(firstStepShare: number, exporterName: string, furtherUpToUsd: number): string {
  const lead = firstStepShare >= 0.5 ? "Most of it" : `${formatShare(firstStepShare)} of it`;
  // Written as the bar's range writes its high end ("USD 47.0B", not "USD 47B").
  return `${lead} lands one step from ${exporterName}. But up to ${formatUsd(furtherUpToUsd, true, true)} lands two or more steps away.`;
}

/**
 * Step 4: "Electronics makers in Thailand, Singapore and China lose the largest
 * share of their output. China's electronics makers lose the most in dollars:
 * USD 11.3B to 12.0B."
 */
export function tourResultsText(
  shareLeaders: { countryName: string; sectorShort: string }[],
  usdLeader: { countryName: string; sectorShort: string; lowUsd: number; highUsd: number },
): string {
  return `${tourResultsShareText(shareLeaders)} ${tourResultsUsdText(usdLeader)}`;
}

/** Step 4, beat 1 (run B4, T3), the list sorted by share of output: "Electronics makers in Thailand, Singapore and China lose the largest share of their output." */
export function tourResultsShareText(shareLeaders: { countryName: string; sectorShort: string }[]): string {
  const sectors = new Set(shareLeaders.map((row) => row.sectorShort));
  return sectors.size === 1
    ? `${capitalize(shareLeaders[0]?.sectorShort ?? "")} makers in ${tourPlaces(shareLeaders.map((row) => row.countryName))} lose the largest share of their output.`
    : `${tourPlaces(shareLeaders.map((row) => `${row.countryName} ${row.sectorShort}`))} lose the largest share of their output.`;
}

/** Step 4, beat 2 (run B4, T3), the list sorted by USD lost: "China's electronics makers lose the most in dollars: USD 11.3B to 12.0B." */
export function tourResultsUsdText(usdLeader: { countryName: string; sectorShort: string; lowUsd: number; highUsd: number }): string {
  return `${usdLeader.countryName}'s ${usdLeader.sectorShort} makers lose the most in dollars: ${tourUsdRange(usdLeader.lowUsd, usdLeader.highUsd)}.`;
}

/** "1st", "2nd", "3rd", "6th", "11th", "22nd". */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

/**
 * Step 5, after the click: "China's construction industry buys no chips
 * straight from Taiwan in our data. It is still hit: USD 564M to 3.1B, starting
 * around day 79. At the high end, that is the 6th largest loss of 1,116
 * industries."
 */
export function tourWatchText(lowUsd: number, highUsd: number, firstShortDay: number, rankHigh: number, hitIndustries: number): string {
  return `China's construction industry buys no chips straight from Taiwan in our data. It is still hit: ${tourUsdRange(lowUsd, highUsd)}, starting around day ${Math.round(firstShortDay)}. At the high end, that is the ${ordinal(rankHigh)} largest loss of ${hitIndustries.toLocaleString("en-US")} industries.`;
}

/**
 * Step 5 after the Map click, from the watched industry's row and its largest
 * route in the detail panel: "China's construction industry buys no chips from
 * Taiwan, yet loses USD 564M to 3.1B. The map shows its largest route, through
 * China's electrical equipment makers. That route carries 18% of the loss.
 * Many smaller routes carry the rest."
 */
export function tourRouteText(
  watch: { lowUsd: number; highUsd: number },
  inputNounPlural: string,
  exporterName: string,
  route: { viaPhrase: string; share: number },
): string {
  return `China's construction industry buys no ${inputNounPlural} from ${exporterName}, yet loses ${tourUsdRange(watch.lowUsd, watch.highUsd)}. The map shows its largest route, through ${route.viaPhrase}. That route carries ${formatShare(route.share)} of the loss. Many smaller routes carry the rest.`;
}

/**
 * Step 7: "Same shock, one change: chip stocks. In 2019, US buyers of the
 * hardest-to-get chips held about 40 days of stock. In 2021, under 5 (US
 * Commerce Department survey, 2022)."
 */
export function tourStockText(normal: { year: number; days: number }, thin: { year: number; days: number }): string {
  return `Same shock, one change: chip stocks. In ${normal.year}, US buyers of the hardest-to-get chips held about ${daysText(normal.days)} of stock. In ${thin.year}, under ${Math.round(thin.days)} (US Commerce Department survey, 2022).`;
}

/** Step 7's action: "Click Compare to see 5 days instead of 40." */
export function tourCompareActionText(thinDays: number, normalDays: number): string {
  return `Click Compare to see ${daysText(thinDays)} instead of ${Math.round(normalDays)}.`;
}

/** The compare header for the Thin comparison: "Normal (40 days) vs Thin (5 days)". */
export function stockCompareHeader(normalDays: number, thinDays: number): string {
  return `Normal (${daysText(normalDays)}) vs Thin (${daysText(thinDays)})`;
}

/**
 * Step 7, after the click: "Red means worse with thin stocks. The knock-on loss
 * rises to USD 47.1B to 179.6B. China's construction industry runs short from
 * day 34 instead of day 79 and loses USD 1.1B to 5B instead of USD 564M to 3.1B."
 */
export function tourThinText(
  thinTotals: { lowUsd: number; highUsd: number },
  thinWatch: { lowUsd: number; highUsd: number; firstShortDay: number },
  normalWatch: { lowUsd: number; highUsd: number; firstShortDay: number },
): string {
  return `Red means worse with thin stocks. The knock-on loss rises to ${tourUsdRange(thinTotals.lowUsd, thinTotals.highUsd)}. China's construction industry runs short from day ${Math.round(thinWatch.firstShortDay)} instead of day ${Math.round(normalWatch.firstShortDay)} and loses ${tourUsdRange(thinWatch.lowUsd, thinWatch.highUsd)} instead of ${tourUsdRange(normalWatch.lowUsd, normalWatch.highUsd)}.`;
}

/** "Build my own shock" (run B2, B1). Agreed with the team: word for word. */
export const WIZARD_TEXT = {
  title: "Build my own shock",
  back: "Back",
  /** Step 1's left button: closes the wizard (run B5). */
  cancel: "Cancel",
  next: "Next",
  close: "Close",
  step1:"Which industry loses supply?",
  step1Help: "Pick a country, then an industry. Industries that sell more abroad send bigger ripples.",
  starts: "Good places to start",
  country: "Country",
  industry: "Industry",
  noRipple: "No ripple",
  step2: "How big, where to, how long?",
  cut: "Cut",
  to: "To",
  for: "For",
  allCountries: "All countries",
  days: "days",
  directHitNote: "The direct hit also counts households and governments abroad, so it can be larger than sales to industries.",
  step3: "What can buyers do?",
  stockField: "Days of stock buyers hold",
  shareField: "Share buyers can replace from other suppliers",
  later: "You can change these later in Scenario settings.",
  run: "Run, about 15 s",
  stepDot: (n: number) => `Step ${n}`,
} as const;

/** The three suggestions of the wizard and the small-ripple dialog. */
export const SHOCK_SUGGESTIONS = ["TWN_C26", "DEU_C21", "S3_X_B06"] as const;

/** Display names of suggestions whose sector short name reads long (run B2.1, P8). */
const SUGGESTION_NAMES: Readonly<Record<string, string>> = { S3_X_B06: "Rest of Western Asia oil and gas" };

/** A suggestion's name in the wizard and the dialog: its display name, or the usual industry name. */
export function suggestionName(id: string, industryName: string): string {
  return SUGGESTION_NAMES[id] ?? industryName;
}

/** Wizard step 3, under an empty stock box: "Now: 9 to 73 days, by buyer industry. Leave empty to keep." (P7). */
export function wizardStockHint(minDays: number, maxDays: number): string {
  return `Now: ${daysSpan(minDays, maxDays)} days, by buyer industry. Leave empty to keep.`;
}

/** "Sells USD 121B a year to industries abroad" (a wizard row). */
export function wizardSellsText(abroadUsd: number): string {
  return `Sells ${formatUsd(abroadUsd)} a year to industries abroad`;
}

/** The wizard's live line: "Direct hit: USD 16.7B." */
export function wizardDirectHitText(directHitUsd: number): string {
  return `Direct hit: ${formatUsd(directHitUsd)}.`;
}

/** The small-ripple dialog (run B2, B1). Agreed with the team: word for word. */
export const SMALL_RIPPLE_TEXT = {
  title: "This shock makes a small ripple",
  instead: "Try one of these instead:",
  pickAnother: "Pick another",
  runAnyway: "Run anyway",
} as const;

/**
 * "Rest of Eastern Asia electronics sells nothing to industries in other
 * countries. Few industries abroad will be hit, and the graph will look
 * sparse. That is the result, not a bug."
 */
export function smallRippleBody(industry: string, abroadUsd: number): string {
  const sells = abroadUsd > 0 ? `only ${formatUsd(abroadUsd)} a year` : "nothing";
  return `${industry} sells ${sells} to industries in other countries. Few industries abroad will be hit, and the graph will look sparse. That is the result, not a bug.`;
}

/* ------------------------------------------------------- agent (MCP), run B3 */

/** The tools Ripple's MCP server offers, in the order the Agent tab lists them. */
export const AGENT_TOOL_NAMES = [
  "list_scenarios",
  "find_industry",
  "get_summary",
  "get_results",
  "explain_industry",
  "get_settings",
  "preview_settings",
  "create_scenario",
  "test_fix",
  "get_run",
  "compare",
  "run_cypher",
] as const;

export type AgentToolName = (typeof AGENT_TOOL_NAMES)[number];

/**
 * Each tool's one line (the Agent tab) and its description for the agent:
 * what it answers, the units, and which tool to call first.
 */
export const AGENT_TOOLS: Readonly<Record<AgentToolName, { line: string; description: string }>> = {
  list_scenarios: {
    line: "Lists every scenario file: presets, scenarios made in the app and fixes.",
    description:
      "Lists every Ripple scenario: id, name, Relate file, kind (preset, comparison preset, user or fix), parent id and the shock in one sentence. Call this first to get a scenario id. The Taiwan chips preset is taiwan-chips-40.",
  },
  find_industry: {
    line: "Finds industry ids by name and country.",
    description:
      "Finds industries by words in their name, for example 'motor vehicles', with an optional country (a name or ISO3 code, for example 'Germany' or 'DEU'). Returns ids such as DEU_C29 with their names. Call this first whenever another tool needs an industry id or a setting needs an industry.",
  },
  get_summary: {
    line: "The headline of a scenario: direct hit, knock-on loss, world output change, industries hit, effect by step.",
    description:
      "The headline numbers of one scenario: the direct hit (lost exports of the shocked industry), the knock-on loss of every other industry, the change in world output, how many industries are hit, and the share of the effect at each step. Money is USD lost during the shock, as a low end (lost inputs cost the same in output) and a high end (missing critical parts stop production). Call list_scenarios first to get a scenario id.",
  },
  get_results: {
    line: "The hardest-hit industries, by USD or by share of output.",
    description:
      "The hardest-hit industries of one scenario, optionally in one country (name or ISO3 code). Each row has the USD lost during the shock (low and high end), the share of the industry's output lost, and the first day it runs short. sort is 'usd' (default) or 'share'; limit is 1 to 50 (default 10). Call list_scenarios first to get a scenario id.",
  },
  explain_industry: {
    line: "Why one industry is hit: losses, first short day, critical input and main routes from the shock.",
    description:
      "Explains one industry's hit in one scenario: USD lost (low and high end), share of output, the first day it runs short, why the high end is higher (a critical input), the main routes from the shock with each route's share of the low-end loss, and whether it buys directly from the shocked industry. Call find_industry first to get an industry id.",
  },
  get_settings: {
    line: "Every setting of a scenario with its id, value and range.",
    description:
      "The settings of one scenario through Ripple's settings API (docs/settings-api.md): each setting's stable id, label, type, current value, default and allowed range. Percent values are fractions from 0 to 1, days are whole days. Use the ids in preview_settings and create_scenario, for example shock.source, shock.cut, shock.durationDays or stock.supplier.C26.",
  },
  preview_settings: {
    line: "Checks a settings patch and lists what it would change, without running.",
    description:
      "Checks a patch keyed by setting ids against one scenario, for example {\"shock.source\": \"DEU_C21\", \"shock.cut\": 1, \"shock.durationDays\": 90}, and returns the plain list of changes, the shock and the name a run would get, or the validation errors. Nothing runs and nothing is saved. Call get_settings first for the ids and find_industry for industry ids.",
  },
  create_scenario: {
    line: "Runs a new scenario from a base scenario and a settings patch.",
    description:
      "Use this for a new shock. To test a change against an existing scenario, use test_fix instead. Runs a new scenario: the base scenario's settings with the patch applied (the same patch as preview_settings), at the USD 1M cut-off as the app does. It is saved as a new Relate file and shows in the app at once. Waits up to 50 s; if the run is still going it returns a runId with status running, then call get_run until it is done. One run at a time. Call preview_settings first.",
  },
  test_fix: {
    line: "Runs a fix on a scenario: more stock, other suppliers or moving supply.",
    description:
      "Use this to test a change (more stock, other suppliers, moving supply) against an existing scenario; the result can be compared with compare. Runs a fix as a child of one scenario, with that scenario's cut-off. fix is one of {\"kind\": \"stock\", \"days\": 0 to 365} (every buyer of the shocked input holds this many days of it), {\"kind\": \"substitution\", \"share\": 0 to 1} (buyers replace this share of what they lost from other suppliers) or {\"kind\": \"move\", \"from\": id, \"to\": id, \"amountUsd\": USD} (move remaining supply between two direct buyers of the shocked industry). At most 3 fixes per scenario. Waits up to 50 s, else returns a runId for get_run; exact fixes on presets take 2 to 3 min. Then call compare.",
  },
  get_run: {
    line: "The state of a run that create_scenario or test_fix started.",
    description:
      "Checks a run that create_scenario or test_fix started, and waits up to 50 s for it. While it runs: the round, the industries hit so far and the expected seconds left. When it is done: the new scenario's id, file and headline numbers.",
  },
  compare: {
    line: "Compares a fix with its baseline: world change and the largest gainers and losers.",
    description:
      "Compares a baseline with one of its fixes (or any two scenarios): a plain sentence, the change in knock-on loss in USD at the low and high end (negative means less loss), and the industries that gain and lose the most. Call test_fix first, or list_scenarios to find existing fixes.",
  },
  run_cypher: {
    line: "Runs a read-only Cypher query on a scenario's Relate file.",
    description:
      "Runs a read-only Cypher query on one scenario's Relate file, at most 100 rows, 5 s timeout. Writes are refused. Main graph: (:Industry {id, country, sector, name, output_usd, loss_low_usd, loss_high_usd, first_short_day})-[:SUPPLIES {value_usd, lost_low_usd, lost_high_usd}]->(:Industry); (:Industry)-[:SHOCK_LINK {lost_low_usd, lost_rate, window_days}]->(:Industry) from the shocked industry to its direct buyers; (:Country {iso3, name, loss_low_usd, loss_high_usd}); (:Scenario)-[:HAS_ROUND]->(:Round)-[:REACHED]->(:Industry). Pass values as params, for example $target.",
  },
};

/** Texts of the agent layer. Agreed with the team where marked: word for word. */
export const AGENT_TEXT = {
  tab: "Agent",
  /** Agreed. */
  intro: "Use Ripple from your own AI agent. Ripple computes every number; the agent asks and explains. No API key needed.",
  connect: "Connect",
  tools: "Tools",
  tryAsking: "Try asking",
  activity: "Activity",
  claudeCode: "Claude Code",
  claudeDesktop: "Claude Desktop",
  anyClient: "Other MCP client",
  /** Shown under the Claude Desktop block only when the built MCP script is missing (run B4, A1). */
  buildFirst: "Run npm run build once first.",
  anyClientNote: "Start this command over stdio. The Ripple app must be running.",
  copy: "Copy",
  copied: "Copied",
  open: "Open",
  dismiss: "Dismiss",
  /** Agreed. */
  prompts: [
    "In Ripple, how does a 40% cut in Taiwan's chip exports reach China's construction industry? Show the route.",
    "Create a Ripple scenario where Germany stops all pharmaceutical exports for 90 days. Who is hit hardest?",
    "On Ripple's Taiwan scenario, test 60 days of chip stock and compare it with the baseline.",
  ],
  /** Agreed. */
  empty: "No agent calls yet. Connect an agent, or run npm run agent:demo to see it work.",
  /** Agreed. */
  notRunning: "Ripple is not running. Start it with npm start, then try again.",
  loading: "Ripple is loading the base store. Try again in a minute.",
  /** Agreed. */
  busy: "A run is already going. Try again when it ends.",
  /** Agreed. */
  cypherReadOnly: "Ripple's agent tools are read-only for Cypher.",
  unknownRun: "No run with this id. It may have ended more than 5 minutes ago; call list_scenarios to find the scenario.",
  failed: "Failed",
  /** Instructions the MCP server gives the agent when it connects. */
  instructions:
    "Ripple computes how a supply shock to one industry spreads through world supply chains (OECD input-output data, 4,800 industries). Every number comes from Ripple's own run in a Relate file; report Ripple's numbers and do not estimate your own. Money is USD lost during the shock, as a low end (lost inputs cost the same in output) and a high end (missing critical parts stop production). Start with list_scenarios; use find_industry for industry ids. The Ripple app must be running (npm start); what you create shows in it at once.",
  emptyPatch: "The patch is empty. Call get_settings for the ids, then send at least one change.",
} as const;

/** The Agent tab's folded tool list: "12 tools" (run B4, A2). */
export function agentToolCount(count: number): string {
  return `${count} tools`;
}

/** "DEU_C99 is not in the results of taiwan-chips-40: its high-end loss is under USD 1M, or it is not hit." */
export function agentNotHitText(industryId: string, scenarioId: string): string {
  return `${industryId} is not in the results of ${scenarioId}: its high-end loss is under USD 1M, or it is not hit.`;
}

/** A fix is run on the baseline, never on another fix. */
export function agentFixOnFixText(scenarioId: string, parentId: string): string {
  return `${scenarioId} is a fix. Run fixes on its baseline, ${parentId}.`;
}

/** "Unknown country: Atlantis." */
export function agentUnknownCountryText(country: string): string {
  return `Unknown country: ${country}. Use a country name or an ISO3 code such as DEU.`;
}

/** "Agent created Germany pharmaceuticals, 90 days." (the toast; agreed). */
export function agentCreatedText(name: string): string {
  return `Agent created ${name}.`;
}

/** The busy message with the time left: "A run is already going. Try again when it ends. About 20 s left." */
export function agentBusyText(secondsLeft: number): string {
  return `${AGENT_TEXT.busy} ${runTimeLeftText(secondsLeft)}`;
}

/** "About 20 s left." or "About 2 min left."; "It should end any moment." past the expected time. */
export function runTimeLeftText(secondsLeft: number): string {
  const s = Math.round(secondsLeft);
  if (s <= 0) return "It should end any moment.";
  if (s < 90) return `About ${s} s left.`;
  return `About ${Math.round(s / 60)} min left.`;
}

/** Ripple's own address, when an agent needs to be told it (a server on another port). */
function envLine(url: string, defaultUrl: string): string {
  return url === defaultUrl ? "" : `--env RIPPLE_URL=${url} --transport stdio `;
}

/**
 * The Claude Code command (claude mcp add, code.claude.com/docs/en/mcp):
 * options before the name, the server command after "--". npm's --silent
 * keeps its banner off stdout, which the MCP messages use. Checked with
 * Claude Code 2.1.341 on Windows, with spaces in the path (run B3).
 */
export function agentClaudeCodeCommand(repoPath: string, url: string, defaultUrl: string): string {
  return `claude mcp add ${envLine(url, defaultUrl)}ripple -- npm run mcp --silent --prefix "${repoPath}"`;
}

/** Where Claude Desktop keeps its config (modelcontextprotocol.io, connect local servers). */
export function agentDesktopNote(platform: string): string {
  const file =
    platform === "win32"
      ? "%APPDATA%\\Claude\\claude_desktop_config.json"
      : platform === "darwin"
        ? "~/Library/Application Support/Claude/claude_desktop_config.json"
        : "~/.config/Claude/claude_desktop_config.json";
  return `Add this to ${file}, then quit and restart Claude Desktop.`;
}

/**
 * The mcpServers entry for claude_desktop_config.json (modelcontextprotocol.io,
 * connect local servers): the absolute path of the Node binary the app runs
 * on and the built MCP script (run B4, A1), since desktop apps on macOS often
 * cannot find npm on their PATH.
 */
export function agentDesktopConfig(nodePath: string, mcpEntry: string, url: string, defaultUrl: string): string {
  const entry: { command: string; args: string[]; env?: Record<string, string> } = {
    command: nodePath,
    args: [mcpEntry],
  };
  if (url !== defaultUrl) entry.env = { RIPPLE_URL: url };
  return JSON.stringify({ mcpServers: { ripple: entry } }, null, 2);
}

/** The plain command any MCP client starts over stdio. */
export function agentAnyClientCommand(repoPath: string, url: string, defaultUrl: string): string {
  const command = `npm run mcp --silent --prefix "${repoPath}"`;
  return url === defaultUrl ? command : `${command}\nwith RIPPLE_URL=${url} in its environment`;
}

/* Tool summaries: one plain line per tool result, from Ripple's numbers. */

function plural(n: number, one: string, many: string): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

/** "4 scenarios: 1 preset, 1 comparison preset, 1 made in the app and 1 fix." */
export function agentListSummary(counts: { preset: number; comparison: number; user: number; fix: number }): string {
  const total = counts.preset + counts.comparison + counts.user + counts.fix;
  const parts: string[] = [];
  if (counts.preset) parts.push(plural(counts.preset, "preset", "presets"));
  if (counts.comparison) parts.push(plural(counts.comparison, "comparison preset", "comparison presets"));
  if (counts.user) parts.push(`${counts.user.toLocaleString("en-US")} made in the app`);
  if (counts.fix) parts.push(plural(counts.fix, "fix", "fixes"));
  return parts.length ? `${plural(total, "scenario", "scenarios")}: ${joinList(parts)}.` : "No scenarios.";
}

/** "Found 2 industries. Best match: Germany motor vehicles (DEU_C29)." */
export function agentFindSummary(query: string, count: number, best: { label: string; id: string } | null): string {
  if (!best || count === 0) return `No industry matches "${query}".`;
  return `Found ${plural(count, "industry", "industries")}. Best match: ${best.label} (${best.id}).`;
}

/** "Taiwan chips: direct hit USD 13.0B, knock-on loss USD 19.6B to 61.3B, world output −0.02% to −0.05% during the shock." */
export function agentScenarioSummary(
  name: string,
  totals: Pick<Totals, "directHitUsd" | "knockOnLowUsd" | "knockOnHighUsd" | "worldPctLow" | "worldPctHigh">,
): string {
  return `${name}: direct hit ${formatUsd(totals.directHitUsd)}, knock-on loss ${formatUsdRange(totals.knockOnLowUsd, totals.knockOnHighUsd)}, world output ${formatLossPctRange(totals.worldPctLow, totals.worldPctHigh)} during the shock.`;
}

/** "10 industries. Hardest hit: China electronics, USD 11.3B to 12.0B." */
export function agentResultsSummary(count: number, first: { label: string; lowUsd: number; highUsd: number; pctLow: number; pctHigh: number } | null, by: "usd" | "share"): string {
  if (!first || count === 0) return "No industry in the results matches.";
  const value = by === "share" ? `${formatLossPctRange(first.pctLow, first.pctHigh)} of its output` : formatUsdRange(first.lowUsd, first.highUsd);
  return `${plural(count, "industry", "industries")}. Hardest hit: ${first.label}, ${value}.`;
}

/** "Germany motor vehicles loses USD 1.6B to 4.6B, short from day 64. Main route: A → B → C (38%)." */
export function agentExplainSummary(label: string, lowUsd: number, highUsd: number, firstShortDay: number, route: { label: string; share: number } | null): string {
  const first = `${label} loses ${formatUsdRange(lowUsd, highUsd)}, short from day ${Math.round(firstShortDay)}.`;
  return route ? `${first} Main route: ${route.label} (${formatShare(route.share)}).` : first;
}

/** "14 settings apply. Change them with preview_settings, then create_scenario." */
export function agentSettingsSummary(count: number): string {
  return `${plural(count, "setting applies", "settings apply")}. Change them with preview_settings, then create_scenario.`;
}

/** "2 changes. How much is cut changed from 40% to 100%." */
export function agentPreviewSummary(changes: string[]): string {
  if (changes.length === 0) return "The patch changes nothing.";
  return `${plural(changes.length, "change", "changes")}. ${changes[0]}`;
}

/** "Created Germany pharmaceuticals, 90 days (scenarios/germany-pharmaceuticals-90-days.rl) in 12 s." */
export function agentCreatedSummary(name: string, file: string, seconds: number): string {
  return `Created ${name} (${file}) in ${Math.round(seconds)} s.`;
}

/** "Still running: round 4. About 20 s left. Call get_run with this runId." */
export function agentRunningSummary(round: number, secondsLeft: number): string {
  const at = round > 0 ? `round ${round}` : "starting";
  return `Still running: ${at}. ${runTimeLeftText(secondsLeft)} Call get_run with this runId.`;
}

/** "12 rows in 45 ms." or "100 of 340 rows in 45 ms (the first 100 are returned)." */
export function agentCypherSummary(shown: number, total: number, ms: number): string {
  const time = `${Math.round(ms)} ms`;
  if (shown < total) return `${shown} of ${total.toLocaleString("en-US")} rows in ${time} (the first ${shown} are returned).`;
  return `${plural(total, "row", "rows")} in ${time}.`;
}

/** Headers of the scripted demo (npm run agent:demo). */
export const AGENT_DEMO_TEXT = {
  title: "Ripple agent demo: a scripted MCP client, no language model. Every number comes from Ripple.",
  starting: "Starting the MCP server (npm run mcp) over stdio.",
  connected: (tools: number) => `Connected. The server offers ${tools} tools.`,
  call: (n: number, tool: string) => `Step ${n}: ${tool}`,
  input: "Input",
  summary: "Summary",
  data: "Data (shortened)",
  took: (seconds: number) => `Took ${seconds.toFixed(1)} s.`,
  waiting: "The run is still going; calling get_run.",
  done: (seconds: number) => `Done in ${seconds.toFixed(0)} s.`,
  stopped: "The demo stopped.",
} as const;
