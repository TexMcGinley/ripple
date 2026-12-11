import { useEffect, useMemo, useRef, useState } from "react";
import {
  formatIndustryCode,
  formatLossPct,
  formatLossPctRange,
  formatShare,
  formatUsd,
  hiddenExposureTag,
  hiddenShare,
  hiddenUsd,
  HIDDEN_EXPOSURE_TEXT,
  SORT_LABELS,
  isHitThroughOthers,
  highEndNote,
  END_LABELS,
  END_TIPS,
  TERMS,
  lostOutputLabel,
  resultsCountText,
  isNoRipple,
  NO_RIPPLE_HEADER,
  resultsCountriesText,
  HEADLINE_TEXT,
  resultsKeyLine,
} from "@ripple/shared";
import type { ScenarioResults } from "@ripple/shared";
import { useAppActions, useAppState } from "../store/app-store";
import {
  changedByEdit,
  countryOptions,
  filterHits,
  furtherShare,
  rangeMax,
  sortHits,
} from "../lib/results";
import { CountryOptions } from "./CountryOptions";
import { OrderSplitBar } from "./OrderSplitBar";
import { RangeBar } from "./RangeBar";
import { SearchField } from "./SearchField";
import { Term } from "./Term";
import { useProgressiveRows } from "../lib/useProgressiveRows";

export interface ResultsListProps {
  results: ScenarioResults;
  /** Parent scenario, set right after a run with edited assumptions. */
  editParent?: ScenarioResults | null;
}

export function ResultsList({ results, editParent }: ResultsListProps) {
  const { sort, country, search, selectedId, resultsFilter } = useAppState();
  const actions = useAppActions();
  const [summaryOpen, setSummaryOpen] = useState(false);
  // A new sort starts the list from its top row.
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [sort]);

  // Each row's number is its place in the current sort over all hits (a country filter keeps the numbers);
  // the detail panel keeps the rank by low-end loss.
  const rankById = useMemo(() => {
    const ranks = new Map<string, number>();
    sortHits(results.hits, sort).forEach((hit, index) => ranks.set(hit.industryId, index + 1));
    return ranks;
  }, [results.hits, sort]);

  const changed = useMemo(
    () => (editParent ? changedByEdit(results.hits, editParent.hits) : new Map()),
    [results.hits, editParent],
  );
  const changedIds = useMemo(
    () => (resultsFilter === "changed" && changed.size > 0 ? new Set(changed.keys()) : undefined),
    [resultsFilter, changed],
  );
  // Include previous high ends in the scale so their ticks never clamp away.
  const max = Math.max(
    rangeMax(results.hits),
    ...Array.from(changed.values(), (entry) => entry.oldHighPct),
    Number.EPSILON,
  );
  const rows = useMemo(
    () => sortHits(filterHits(results.hits, { country, query: search, changed: changedIds }), sort),
    [results.hits, country, search, changedIds, sort],
  );
  // Over 1,000 rows: the first ones mount at once, the rest while the browser is idle.
  const shownRows = useProgressiveRows(rows);
  const regionCodes = useMemo(
    () => new Set(results.countries.filter((entry) => !entry.isEconomy).map((entry) => entry.iso3)),
    [results.countries],
  );
  const countries = countryOptions(results.hits, regionCodes);

  return (
    <>
      <div className="right-header">
        <span className="right-title">Results</span>
        {isNoRipple(results.totals) ? (
          <span className="right-count">{NO_RIPPLE_HEADER}</span>
        ) : (
          <span className="right-count" title={resultsCountriesText(results.totals.hitCountries)}>
            {resultsCountText(results.totals.hitIndustries, results.totals.industriesHitAny ?? results.totals.hitIndustries)}
          </span>
        )}
      </div>

      <div className="search-row">
        <SearchField
          hits={results.hits}
          value={search}
          onQueryChange={actions.setSearch}
          onSelect={actions.select}
        />
      </div>

      <div className="controls">
        <select
          className="select"
          aria-label="Sort results"
          value={sort}
          onChange={(event) => {
            const v = event.target.value;
            actions.setSort(v === "share" || v === "high" || v === "hidden" ? v : "loss");
          }}
        >
          <option value="loss">{SORT_LABELS.loss}</option>
          <option value="share">{SORT_LABELS.share}</option>
          <option value="hidden">{SORT_LABELS.hidden}</option>
          <option value="high">{SORT_LABELS.high}</option>
        </select>
        <select
          className="select"
          aria-label="Filter by country"
          data-tour="results-country"
          value={country}
          onChange={(event) => actions.setCountry(event.target.value)}
        >
          <option value="all">Country: all</option>
          <CountryOptions list={countries} />
        </select>
      </div>

      <div className="summary-wrap">
        <div className="summary">
          <div className={summaryOpen ? undefined : "summary-clamped"}>{results.summary}</div>
        </div>
        <button type="button" className="link summary-more" onClick={() => setSummaryOpen((open) => !open)} aria-expanded={summaryOpen}>
          {summaryOpen ? HEADLINE_TEXT.less : HEADLINE_TEXT.more}
        </button>
      </div>

      {isNoRipple(results.totals) ? null : (
      <div className="range-legend">
        <span className="legend-period">{lostOutputLabel(results.totals.durationDays)}</span>
        <span>
          <span className="legend-swatch swatch-solid" />
          <Term tip={END_TIPS.low}>{END_LABELS.low}</Term>
        </span>
        <span>
          <span className="legend-swatch swatch-hatch" />
          <Term tip={END_TIPS.high}>{END_LABELS.high}</Term>
        </span>
      </div>
      )}

      {changed.size > 0 ? (
        <div className="edit-filter" role="group" aria-label="Filter by edit">
          <span className="edit-filter-label">After your edit</span>
          <button
            type="button"
            className={resultsFilter === "all" ? "chip active" : "chip"}
            onClick={() => actions.setResultsFilter("all")}
          >
            All industries
          </button>
          <button
            type="button"
            className={resultsFilter === "changed" ? "chip active" : "chip"}
            onClick={() => actions.setResultsFilter("changed")}
          >
            Changed by your edit ({changed.size})
          </button>
        </div>
      ) : null}

      {isNoRipple(results.totals) ? null : (
        <p className="results-key" data-testid="results-key">
          {resultsKeyLine(sort)}
        </p>
      )}

      <div className="results-scroll" data-tour="results-list" ref={scrollRef}>
        {rows.length === 0 && isNoRipple(results.totals) ? null : rows.length === 0 ? (
          <div className="results-empty">
            {resultsFilter === "changed" && changed.size > 0
              ? "No industries with a changed high end match this filter."
              : "No industries match this filter."}
          </div>
        ) : (
          shownRows.map((hit) => {
            const rank = rankById.get(hit.industryId) ?? 0;
            const selected = hit.industryId === selectedId;
            const previous = changed.get(hit.industryId);
            return (
              <button
                key={hit.industryId}
                type="button"
                className={selected ? "result-row selected" : "result-row"}
                onClick={() => actions.select(hit.industryId)}
                aria-pressed={selected}
                data-tour={`result-${hit.industryId}`}
              >
                <span className="rank mono">{rank}</span>
                <span className="row-main">
                  <span className="row-head">
                    <span className="row-name">
                      {hit.countryName} · {hit.name}
                    </span>
                    <span className="row-usd">{formatUsd(sort === "high" ? hit.lossHighUsd : sort === "hidden" ? hiddenUsd(hit) : hit.lossLowUsd)}</span>
                  </span>
                  <span className="row-sub">
                    <span className="row-code mono">{formatIndustryCode(hit.industryId)}</span>
                    {isHitThroughOthers(hit) ? (
                      <span className="tag hidden-exposure" title={HIDDEN_EXPOSURE_TEXT.tip}>
                        {hiddenExposureTag(hiddenShare(hit))}
                      </span>
                    ) : null}
                  </span>
                  <OrderSplitBar split={hit.orderUsd} variant="strip" legend={false} />
                  <RangeBar
                    low={hit.lossLowPct}
                    high={hit.lossHighPct}
                    max={max}
                    lowLabel={formatLossPct(hit.lossLowPct)}
                    highLabel={formatLossPct(hit.lossHighPct)}
                    equalReason={highEndNote(hit)}
                    oldHigh={previous?.oldHighPct}
                    oldHighLabel={
                      previous
                        ? `Old high end ${formatLossPct(previous.oldHighPct)}`
                        : undefined
                    }
                  />
                </span>
              </button>
            );
          })
        )}
      </div>

      <div className="results-footer">
        <div className="footer-row">
          <span>Later steps (4 or more)</span>
          <span className="mono">{formatShare(furtherShare(results.totals.orderSplit))} of the effect</span>
        </div>
        <div className="footer-row">
          <span>World total</span>
          <span className="mono">
            {formatLossPctRange(results.totals.worldPctLow, results.totals.worldPctHigh)}
          </span>
        </div>
        <button type="button" className="link" onClick={() => actions.openLearn("how")}>
          How it's calculated ›
        </button>
      </div>
    </>
  );
}