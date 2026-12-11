// The tour's filled texts, from the Normal and Thin Taiwan presets' results.
// server/test/tour-text.test.ts checks the same fills on the real stores.
import type { HitDetail, Meta, ScenarioResults, StockRule } from "@ripple/shared";
import {
  REACHED_PER_STEP,
  TOUR_TEXT,
  industryPhrase,
  inputNoun,
  splitIndustryId,
  tourCompareActionText,
  tourDirectHitText,
  tourRouteText,
  tourStepsText,
  tourHitCountText,
  tourKnockOnText,
  tourResultsShareText,
  tourResultsUsdText,
  tourStockText,
  tourThinText,
  tourCypherAfterText,
  tourWatchText,
} from "@ripple/shared";
import { TOUR_WATCH } from "../../content/presets";
import type { TourTexts } from "./tourSteps";

const WATCH = TOUR_WATCH.id;

function chipOptions(stock: StockRule[] | undefined, supplier: string) {
  const rule = (stock ?? []).find((entry) => entry.supplier === supplier && entry.buyer === "*");
  const option = (name: string) => rule?.options?.find((entry) => entry.name === name);
  return { normal: option("normal"), thin: option("thin") };
}

/** Days of stock the scenario gives the shocked input's buyers (its chip rule's active value). */
export function chipDays(results: ScenarioResults, supplier: string): number {
  return (results.scenario.assumptions.stock ?? []).find((entry) => entry.supplier === supplier && entry.buyer === "*")?.days ?? 0;
}

/** An industry's place in the results list sorted by high-end loss (1 = largest). */
export function rankHigh(results: ScenarioResults, id: string): number {
  const row = results.hits.find((hit) => hit.industryId === id);
  if (!row) return 0;
  return results.hits.filter((hit) => hit.lossHighUsd > row.lossHighUsd).length + 1;
}

/** "China's electronics makers" for an industry id, from the meta's names. */
function industryName(id: string, meta: Meta): string | null {
  const { country, sector } = splitIndustryId(id);
  const countryName = meta.countries.find((entry) => entry.iso3 === country)?.name;
  const shortName = meta.sectors.find((entry) => entry.code === sector)?.shortName;
  return countryName && shortName ? industryPhrase(countryName, shortName, sector) : null;
}

/**
 * `cypherTop`: the industry the step 6 query's first row names, once Run was
 * clicked. `watchDetail`: the watched industry's detail (its largest route),
 * read once when the tour starts.
 */
export function buildTourTexts(
  normal: ScenarioResults,
  thin: ScenarioResults | null,
  meta: Meta,
  drawn: number | null,
  cypherTop: string | null = null,
  watchDetail: HitDetail | null = null,
): TourTexts {
  const shock = normal.scenario.shock;
  const source = shock.kind === "industry" ? splitIndustryId(shock.source) : { country: "", sector: "" };
  const exporter = meta.countries.find((entry) => entry.iso3 === source.country)?.name ?? source.country;
  const sectorShort = (id: string) => meta.sectors.find((entry) => entry.code === splitIndustryId(id).sector)?.shortName ?? "";
  const t = normal.totals;
  const split = t.orderSplit;
  const total = split.reduce((a, b) => a + b, 0);
  const byShare = [...normal.hits].sort((a, b) => b.lossLowPct - a.lossLowPct).slice(0, 3);
  const top = [...normal.hits].sort((a, b) => b.lossLowUsd - a.lossLowUsd)[0];
  const watch = normal.hits.find((hit) => hit.industryId === WATCH);
  const thinWatch = thin?.hits.find((hit) => hit.industryId === WATCH);
  const options = chipOptions(normal.scenario.assumptions.stock, source.sector);
  const noun = inputNoun(source.sector, sectorShort(shock.kind === "industry" ? shock.source : ""));
  const topName = cypherTop ? industryName(cypherTop, meta) : null;
  // The detail panel's largest route: shock, one industry between, the watched industry.
  const largest = watchDetail?.row.industryId === WATCH ? watchDetail.paths[0] : undefined;
  const via = largest && largest.chain.length === 3 ? largest.chain[1] : undefined;
  const viaPhrase = via ? industryName(via.id, meta) : null;
  return {
    cypherAfter: topName ? tourCypherAfterText(topName) : TOUR_TEXT.step6After,
    directHit: tourDirectHitText(t.directHitUsd, noun, normal.firstHop.length, exporter),
    hitCount: tourHitCountText(t.industriesHitAny ?? t.hitIndustries, REACHED_PER_STEP, drawn ?? 0),
    knockOn: tourKnockOnText(t.knockOnLowUsd, t.knockOnHighUsd, noun),
    // The step bar's "Two or more steps away" figure, as the server computed it once for the scenario.
    steps: tourStepsText(total > 0 ? (split[0] ?? 0) / total : 0, exporter, t.furtherHighUsd ?? t.furtherLowUsd ?? 0),
    resultsShare: tourResultsShareText(byShare.map((row) => ({ countryName: row.countryName, sectorShort: sectorShort(row.industryId) }))),
    resultsUsd: top
      ? tourResultsUsdText({ countryName: top.countryName, sectorShort: sectorShort(top.industryId), lowUsd: top.lossLowUsd, highUsd: top.lossHighUsd })
      : "",
    route:
      watch && largest && viaPhrase
        ? tourRouteText({ lowUsd: watch.lossLowUsd, highUsd: watch.lossHighUsd }, noun, exporter, { viaPhrase, share: largest.share })
        : "",
    watch: watch ? tourWatchText(watch.lossLowUsd, watch.lossHighUsd, watch.firstShortDay, rankHigh(normal, WATCH), normal.hits.length) : "",
    stock:
      options.normal && options.thin
        ? tourStockText(
            { year: options.normal.year ?? 0, days: options.normal.days },
            { year: options.thin.year ?? 0, days: options.thin.days },
          )
        : "",
    compareAction: thin ? tourCompareActionText(chipDays(thin, source.sector), chipDays(normal, source.sector)) : "",
    thin:
      thin && watch && thinWatch
        ? tourThinText(
            { lowUsd: thin.totals.knockOnLowUsd, highUsd: thin.totals.knockOnHighUsd },
            { lowUsd: thinWatch.lossLowUsd, highUsd: thinWatch.lossHighUsd, firstShortDay: thinWatch.firstShortDay },
            { lowUsd: watch.lossLowUsd, highUsd: watch.lossHighUsd, firstShortDay: watch.firstShortDay },
          )
        : "",
  };
}
