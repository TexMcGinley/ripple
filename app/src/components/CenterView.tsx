import { lazy, Suspense, useEffect, useMemo, useState, type ComponentProps } from "react";
import {
  directHitNote,
  formatLossPctRange,
  formatUsd,
  formatUsdRange,
  splitIndustryId,
  END_LABELS,
  END_TIPS,
  TERMS,
  lostOutputLabel,
  shockPeriod,
  HEADLINE_TEXT,
  headlineOneLine,
  isNoRipple,
  noRippleText,
} from "@ripple/shared";
import type { Comparison, CountryFocus, Indicators, IndustryRoute, Meta, RoundReach, ScenarioResults } from "@ripple/shared";
import {
  COMPARE_MAP_NOTE,
  FIX_TEXT,
  MAP_TEXT,
  RIPPLE_TEXT,
  SAME_CHANGE_USD,
  comparePpChangeLine,
  compareUsdChangeLine,
  compareCountsText,
  formatLossPct,
  furtherStepsLine,
} from "@ripple/shared";
import type { CompareTarget } from "../lib/compare";
import type { ChangeInfo } from "./ripple/change";
import { useAppActions, useAppState } from "../store/app-store";
import type { ClientMode } from "../api/client";
import { OrderSplitBar } from "./OrderSplitBar";
import { RippleStopped } from "./ripple/RippleStopped";
import { RippleView } from "./ripple/RippleView";
import { Term } from "./Term";
import { industryLabel, shockSourceId } from "../lib/ripple";
import { loadSummaryHidden, saveSummaryHidden } from "../lib/layout";

/** A run that is still open: the ripple plays its rounds as they arrive. */
export interface LiveRun {
  title: string;
  rounds: RoundReach[];
  elapsedMs: number;
  /** True until the first round arrives. */
  waiting: boolean;
}

// The map's code (with the world atlas) loads on first use. Once loaded it renders
// at once: a lazy component would still suspend on its first render, and React
// holds a Suspense fallback for about 300 ms.
let loadedMapTab: typeof import("./MapTab").MapTab | null = null;
const loadMapTab = () =>
  import("./MapTab").then((module) => {
    loadedMapTab = module.MapTab;
    return { default: module.MapTab };
  });
const LazyMapTab = lazy(loadMapTab);

/** The map: the loaded code if it is there when the map opens, else the lazy one; kept for the whole mount. */
function MapView(props: ComponentProps<typeof LazyMapTab>) {
  const [Map] = useState(() => loadedMapTab ?? LazyMapTab);
  return <Map {...props} />;
}

/** Loads the map's code ahead of its first use (the guided tour opens the map at step 5). */
export function preloadMapTab(): void {
  void loadMapTab().catch(() => undefined);
}

function shockLabels(results: ScenarioResults, meta: Meta): { exporter: string; noun: string; all: boolean } {
  const shock = results.scenario.shock;
  if (shock.kind === "industry") {
    const { country, sector } = splitIndustryId(shock.source);
    return {
      exporter: meta.countries.find((entry) => entry.iso3 === country)?.name ?? country,
      noun: meta.sectors.find((entry) => entry.code === sector)?.exportNoun ?? sector,
      all: shock.destinations === "all",
    };
  }
  return {
    exporter: meta.countries.find((entry) => entry.iso3 === shock.exporter)?.name ?? shock.exporter,
    noun: meta.products.find((entry) => entry.hs6 === shock.product)?.noun ?? "goods",
    all: shock.destinations === "all",
  };
}

/** "Rest of Eastern Asia electronics": the industry as a sentence names it (no dot). */
function sentenceLabel(meta: Meta, industryId: string): string {
  const { country, sector } = splitIndustryId(industryId);
  const countryName = meta.countries.find((entry) => entry.iso3 === country)?.name ?? country;
  return `${countryName} ${meta.sectors.find((entry) => entry.code === sector)?.shortName ?? sector}`;
}

export interface CenterViewProps {
  results: ScenarioResults;
  meta: Meta;
  mode: ClientMode;
  /** Set for product shocks: the EU screen for the shocked product. */
  indicators?: Indicators | null;
  /** Rounds of this scenario (REACHED); null while loading, [] for older files. */
  rounds?: RoundReach[] | null;
  live?: LiveRun | null;
  /** Country focus: the country's largest hits and their chains, read from the scenario file. */
  loadFocus?(scenarioId: string, country: string): Promise<CountryFocus>;
  /** One industry's main route to the shock, for the map. */
  loadRoute?(scenarioId: string, industryId: string): Promise<IndustryRoute>;
  /** A run just made this scenario: replay its ripple ring by ring once. */
  autoplay?: boolean;
  onAutoplayed?(): void;
  /** Compare: the chosen comparison, every target of the baseline, and the picker. */
  compare?: { comparison: Comparison; target?: CompareTarget; targets: CompareTarget[]; onPick(id: string): void } | null;
  /** The guided tour: what it hides and the clicks it waits for. */
  tour?: {
    hideSummary: boolean;
    /** The beat lights part of the summary: show it whole even if the user folded it (their choice is kept). */
    openSummary?: boolean;
    startAtShock: boolean;
    shockLit?: boolean;
    onShockClick?(): void;
    onReplay?(): void;
    onDrawnCount?(count: number): void;
  } | null;
}

/** The change under a headline number in Compare, on its own small line (run B2.1, C1). */
function Delta({ text }: { text: string }) {
  return <div className="stat-change">{text}</div>;
}

export function CenterView({ results, meta, mode, indicators, rounds, live, loadFocus, loadRoute, autoplay = false, onAutoplayed, compare = null, tour = null }: CenterViewProps) {
  const { view, selectedId, mapBound, mapMetric, country, compareBound } = useAppState();
  const world = compare?.comparison.world;
  const change = useMemo<ChangeInfo | null>(() => {
    if (!compare) return null;
    const byId = new Map(
      compare.comparison.industries.map((row) => [
        row.id,
        compareBound === "low" ? { base: row.baseLowUsd, fix: row.fixLowUsd } : { base: row.baseHighUsd, fix: row.fixHighUsd },
      ]),
    );
    return { byId, labels: { base: FIX_TEXT.baseline, fix: compare.target?.label ?? "Fix" } };
  }, [compare, compareBound]);
  const changePicker = useMemo(
    () =>
      compare && compare.target
        ? { options: compare.targets.map((target) => ({ id: target.id, label: target.label })), value: compare.target.id, onChange: compare.onPick }
        : null,
    [compare],
  );
  const focusCountry = country === "all" ? null : country;
  // The replay of a finished run starts once: the next mount (for example after the map) shows the final picture.
  useEffect(() => {
    if (autoplay && !live && rounds && rounds.length > 0 && view === "graph") onAutoplayed?.();
  }, [autoplay, live, rounds, view, onAutoplayed]);
  const actions = useAppActions();
  const labels = shockLabels(results, meta);
  const [summaryHidden, setSummaryHidden] = useState<boolean>(() => loadSummaryHidden());
  const toggleSummary = (): void => {
    setSummaryHidden((hidden) => {
      saveSummaryHidden(!hidden);
      return !hidden;
    });
  };
  const shock = results.scenario.shock;
  const worldSame = Math.abs(results.totals.worldPctHigh - results.totals.worldPctLow) < 1e-9;
  // The world change shows only when it moves the shown share at either end.
  const worldMoved =
    world !== undefined &&
    (formatLossPct(results.totals.worldPctLow + world.deltaLowPp) !== formatLossPct(results.totals.worldPctLow) ||
      formatLossPct(results.totals.worldPctHigh + world.deltaHighPp) !== formatLossPct(results.totals.worldPctHigh));
  // Compare: how many industries get better and worse at the chosen end (the graph's ring box).
  const compareCounts = useMemo(() => {
    if (!compare) return null;
    let better = 0;
    let worse = 0;
    for (const row of compare.comparison.industries) {
      const d = compareBound === "low" ? row.deltaLowUsd : row.deltaHighUsd;
      if (d <= -SAME_CHANGE_USD) better += 1;
      else if (d >= SAME_CHANGE_USD) worse += 1;
    }
    return { label: compareBound === "low" ? FIX_TEXT.low : FIX_TEXT.high, text: compareCountsText(better, worse) };
  }, [compare, compareBound]);
  const selected = results.hits.find((hit) => hit.industryId === selectedId);
  const hitIds = useMemo(() => new Set(results.hits.map((hit) => hit.industryId)), [results.hits]);
  // The ripple is the graph for live runs and for scenarios with REACHED rounds. A run
  // that reached no industry beyond the shock shows the shock alone and why.
  const stopped = !live && isNoRipple(results.totals);
  const ripple = live ?? (!stopped && rounds && rounds.length > 0 ? { rounds } : null);
  const liveSourceId = live?.rounds[0]?.reached[0]?.via;
  const sourceId = live ? (liveSourceId ?? null) : shockSourceId(shock, meta);
  const source = useMemo(
    () => (sourceId ? { id: sourceId, label: industryLabel(meta, sourceId) } : { id: "", label: "" }),
    [sourceId, meta],
  );
  // Every country with a loss, for country focus (sorted by loss in the graph).
  const focusOptions = useMemo(
    () =>
      results.countries
        .filter((row) => row.lossLowUsd > 0 || row.lossHighUsd > 0)
        .map((row) => ({ code: row.iso3, name: row.name, isEconomy: row.isEconomy, lossLowUsd: row.lossLowUsd, lossHighUsd: row.lossHighUsd })),
    [results.countries],
  );
  const scenarioId = results.scenario.id;
  const focusLoader = useMemo(
    () => (loadFocus ? (country: string) => loadFocus(scenarioId, country) : undefined),
    [loadFocus, scenarioId],
  );
  const routeLoader = useMemo(
    () => (loadRoute ? (industryId: string) => loadRoute(scenarioId, industryId) : undefined),
    [loadRoute, scenarioId],
  );

  return (
    <section className="center" data-tour="center-column">
      {tour?.hideSummary ? null : summaryHidden && !tour?.openSummary ? (
        <div className="headline-line">
          <span className="headline-line-text">
            {headlineOneLine(
              results.totals.directHitUsd,
              results.totals.knockOnLowUsd,
              results.totals.knockOnHighUsd,
              results.totals.worldPctLow,
              results.totals.worldPctHigh,
            )}
          </span>
          <button type="button" className="link headline-toggle" onClick={toggleSummary} aria-expanded={false}>
            {HEADLINE_TEXT.show}
          </button>
        </div>
      ) : (
      <div className="summary-area">
      <div className={shock.kind === "product" && indicators ? "headline headline-product" : "headline headline-default"} data-tour="headline">
        <div>
          <div className="stat-label">
            <Term tip={TERMS.directHit.tip}>{TERMS.directHit.label}</Term>
          </div>
          <div className="stat-value">{formatUsd(results.totals.directHitUsd)}</div>
          <div className="stat-note">
            {directHitNote(labels.exporter, labels.noun, shock.cut, labels.all)}
          </div>
        </div>
        <div>
          <div className="stat-label">{lostOutputLabel(results.totals.durationDays)}</div>
          <div className="stat-value">{formatUsdRange(results.totals.knockOnLowUsd, results.totals.knockOnHighUsd)}</div>
          {world ? <Delta text={compareUsdChangeLine(world.deltaLowUsd, world.deltaHighUsd)} /> : null}
          <div className="stat-note stat-note-ends">
            <Term tip={TERMS.knockOn.tip}>{TERMS.knockOn.label}</Term>, from{" "}
            <Term tip={END_TIPS.low}>{END_LABELS.low}</Term> to <Term tip={END_TIPS.high}>{END_LABELS.high}</Term>
          </div>
        </div>
        {shock.kind === "product" && indicators ? (
          <>
            <div>
              <div className="stat-label">
                <Term tip={TERMS.euScreen.tip}>{TERMS.euScreen.label}</Term>
              </div>
              <div className="stat-value">{indicators.primary.flagged ? "Flagged" : "Not flagged"}</div>
              <div className="stat-note">
                {indicators.primary.testsPassed} of {indicators.primary.tests.length} tests · HHI {indicators.primary.hhi.toFixed(2)}
              </div>
            </div>
            <div>
              <div className="stat-label">Shock sits in</div>
              <div className="stat-value stat-value-code">HS {shock.product}</div>
              <div className="stat-note">
                mapped to ICIO {meta.products.find((p) => p.hs6 === shock.product)?.sourceSector ?? ""}, an assumption
              </div>
            </div>
          </>
        ) : null}
        <div>
          <div className="stat-label">
            <Term tip={TERMS.worldOutput.tip}>World output during {shockPeriod(results.totals.durationDays)}</Term>
          </div>
          <div className="stat-value">{formatLossPctRange(results.totals.worldPctLow, results.totals.worldPctHigh)}</div>
          {world && worldMoved ? <Delta text={comparePpChangeLine(world.deltaLowPp, world.deltaHighPp)} /> : null}
          <div className="stat-note">{worldSame ? "same ends" : "low end to high end"}</div>
        </div>
      </div>

      {stopped ? null : (
      <div className="orders" data-tour="effect-bar">
        <div className="orders-head">
          <div className="stat-label">
            <Term tip={TERMS.steps.tip}>{TERMS.steps.label}</Term>
          </div>
          <span className="orders-links">
            <button type="button" className="link headline-toggle" onClick={() => actions.openLearn("how")} data-tour="how-link">
              {HEADLINE_TEXT.how}
            </button>
            <button type="button" className="link headline-toggle" onClick={toggleSummary} aria-expanded={true}>
              {HEADLINE_TEXT.hide}
            </button>
          </span>
        </div>
        <OrderSplitBar
          split={results.totals.orderSplit}
          note={
            results.totals.furtherLowUsd !== undefined && results.totals.furtherLowUsd > 0
              ? furtherStepsLine(results.totals.furtherLowUsd, results.totals.furtherHighUsd ?? null)
              : undefined
          }
        />
      </div>
      )}
      </div>
      )}

      <div className="viewbar">
        <button
          type="button"
          className={view === "graph" ? "tab active" : "tab"}
          onClick={() => actions.setView("graph")}
        >
          Graph
        </button>
        <button
          type="button"
          className={view === "map" ? "tab active" : "tab"}
          onClick={() => actions.setView("map")}
          data-tour="map-tab"
        >
          Map
        </button>

        {compare ? (
          <div className="legend map-controls">
            <div className="bound-switch" role="group" aria-label={`${FIX_TEXT.low} or ${FIX_TEXT.high}`} data-tour="compare-bound">
              {(["low", "high"] as const).map((bound) => (
                <button
                  key={bound}
                  type="button"
                  className={compareBound === bound ? "active" : undefined}
                  aria-pressed={compareBound === bound}
                  onClick={() => actions.setCompareBound(bound)}
                >
                  {bound === "low" ? FIX_TEXT.low : FIX_TEXT.high}
                </button>
              ))}
            </div>
          </div>
        ) : view === "graph" ? null : (
          <div className="legend map-controls">
            <div className="bound-switch" role="group" aria-label={MAP_TEXT.metric}>
              {(["share", "usd"] as const).map((metric) => (
                <button
                  key={metric}
                  type="button"
                  className={mapMetric === metric ? "active" : undefined}
                  aria-pressed={mapMetric === metric}
                  onClick={() => actions.setMapMetric(metric)}
                >
                  {metric === "share" ? MAP_TEXT.share : MAP_TEXT.usd}
                </button>
              ))}
            </div>
            <div className="bound-switch" role="group" aria-label={MAP_TEXT.bound}>
              {(["low", "high"] as const).map((bound) => (
                <button
                  key={bound}
                  type="button"
                  className={mapBound === bound ? "active" : undefined}
                  aria-pressed={mapBound === bound}
                  onClick={() => actions.setMapBound(bound)}
                >
                  {bound === "low" ? MAP_TEXT.low : MAP_TEXT.high}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {selected ? (
        <div className="selection-banner">
          <span>
            Showing how the ripple reached{" "}
            <span className="selection-label">
              {selected.countryName} · {selected.name}
            </span>
          </span>
          <button type="button" className="link" onClick={actions.clearSelection}>
            Clear selection ✕
          </button>
        </div>
      ) : null}

      <div className="hero">
        {mode === "mock" ? <span className="mock-chip">Mock data · illustrative numbers</span> : null}
        <div className={view === "graph" ? "hero-box" : "hero-box hero-box--map"} data-tour="hero">
          {view === "graph" && ripple ? (
            <RippleView
              key={live ? "live" : `${results.scenario.id}${tour?.startAtShock ? "-tour" : ""}`}
              rounds={ripple.rounds}
              source={source}
              live={live ? { title: live.title, elapsedMs: live.elapsedMs, waiting: live.waiting } : null}
              selectedId={selectedId}
              onSelect={actions.select}
              onDeselect={actions.clearSelection}
              canOpen={(id) => hitIds.has(id)}
              focusOptions={live ? undefined : focusOptions}
              loadFocus={live ? undefined : focusLoader}
              hitTotal={results.totals.industriesHitAny}
              knockOnLowUsd={results.totals.knockOnLowUsd}
              shockInfo={sourceId ? { cut: shock.cut, directHitUsd: results.totals.directHitUsd } : null}
              autoplay={autoplay && !live}
              focusCountry={focusCountry}
              onFocusCountry={(code) => actions.setCountry(code ?? "all")}
              change={live ? null : change}
              changePicker={live ? null : changePicker}
              compareCounts={live ? null : compareCounts}
              startAtShock={tour?.startAtShock ?? false}
              shockLit={tour?.shockLit ?? false}
              onShockClick={tour?.onShockClick}
              onReplay={tour?.onReplay}
              onDrawnCount={tour?.onDrawnCount}
            />
          ) : view === "graph" && stopped ? (
            <RippleStopped
              label={source.label}
              text={noRippleText(shock.kind === "product" ? labels.noun : sentenceLabel(meta, shock.source), results.exposure)}
            />
          ) : view === "graph" ? (
            rounds && rounds.length === 0 ? <p className="hero-note">{RIPPLE_TEXT.noRounds}</p> : null
          ) : (
            <>
            {compare ? <div className="map-compare-note">{COMPARE_MAP_NOTE}</div> : null}
            <Suspense fallback={<div className="map-placeholder">Loading map…</div>}>
              <MapView
                results={results}
                mock={mode === "mock"}
                rounds={rounds}
                sourceId={sourceId}
                loadRoute={routeLoader}
                metric={mapMetric}
              />
            </Suspense>
            </>
          )}
        </div>
      </div>

    </section>
  );
}