// The Map tab: the world map and the country list beside it. Country focus is
// shared with the graph and the results filter (the store's country). The
// selected industry's main route is drawn on the map, the same chain as the
// graph's hover trace.
import { useEffect, useMemo, useState } from "react";
import { MAP_TEXT, formatLossPct, formatUsd, mapCountryCard, splitIndustryId } from "@ripple/shared";
import type { IndustryRoute, RoundReach, ScenarioResults } from "@ripple/shared";
import { ISO_NUMERIC_TO_ISO3 } from "../content/isoNumeric";
import { atlasLookup, framedCountries, mapBins, mapValue, ringCountryArcs, routeChain, shockedCountry, topHitsOf, type MapMetric } from "../lib/map";
import { useAppActions, useAppState } from "../store/app-store";
import { rippleLayout } from "./ripple/rippleLayout";
import { MapLegend } from "./map/MapLegend";
import { WorldMap } from "./map/WorldMap";

/** Window width from which the map's country list starts open. */
const LIST_OPEN_MIN_WIDTH = 1360;

// Atlas keys arrive as strings; unknown (mock) codes get stand-in shapes.
const ISO_LOOKUP: Record<string, string> = Object.fromEntries(Object.entries(ISO_NUMERIC_TO_ISO3));

export interface MapTabProps {
  results: ScenarioResults;
  mock: boolean;
  /** Rounds of this scenario, for the graph's chains; null or [] when there are none. */
  rounds?: RoundReach[] | null;
  /** The shocked industry's id (the root of every chain). */
  sourceId?: string | null;
  /** Reads one industry's main route from the scenario file when the graph does not draw it. */
  loadRoute?(industryId: string): Promise<IndustryRoute>;
  metric?: MapMetric;
}

export function MapTab({ results, mock, rounds, sourceId, loadRoute, metric = "share" }: MapTabProps) {
  const { mapBound, selectedId, country } = useAppState();
  const actions = useAppActions();
  const focusCountry = country === "all" ? null : country;

  const arcs = useMemo(() => ringCountryArcs(results.ring), [results.ring]);
  const isoLookup = useMemo(() => atlasLookup(results.countries, ISO_LOOKUP, mock), [results.countries, mock]);
  const shocked = shockedCountry(results.scenario.shock);
  const bins = useMemo(() => mapBins(results.countries, mapBound, metric), [results.countries, mapBound, metric]);

  // The graph's tree: each drawn industry's main supplier.
  const treeVia = useMemo(() => {
    const map = new Map<string, string>();
    if (!rounds || rounds.length === 0 || !sourceId) return map;
    for (const node of rippleLayout(rounds, { id: sourceId, label: "" }, 1000, 1000).nodes) {
      if (node.parent) map.set(node.id, node.parent);
    }
    return map;
  }, [rounds, sourceId]);

  // The selected industry's route: the graph's chain, or the server's until it meets the graph.
  const [route, setRoute] = useState<{ id: string; chain: string[] | null } | null>(null);
  useEffect(() => {
    if (!selectedId || !sourceId) {
      setRoute(null);
      return undefined;
    }
    if (treeVia.has(selectedId) || !loadRoute) {
      setRoute({ id: selectedId, chain: routeChain(selectedId, sourceId, treeVia, null) });
      return undefined;
    }
    let alive = true;
    loadRoute(selectedId)
      .then((data) => alive && setRoute({ id: selectedId, chain: routeChain(selectedId, sourceId, treeVia, data.chain) }))
      .catch(() => alive && setRoute({ id: selectedId, chain: null }));
    return () => {
      alive = false;
    };
  }, [selectedId, sourceId, treeVia, loadRoute]);
  const shownRoute = route && route.id === selectedId ? route.chain : null;
  // First frame and Fit: the shock and the countries with most of the loss, or the route while one is shown.
  const framed = useMemo(
    () => (shownRoute ? [...new Set(shownRoute.map((id) => splitIndustryId(id).country))] : framedCountries(results.countries, shocked)),
    [shownRoute, results.countries, shocked],
  );

  const dataById = useMemo(() => new Map(results.countries.map((row) => [row.iso3, row])), [results.countries]);
  const cardFor = (iso3: string) => {
    const data = dataById.get(iso3);
    if (!data || (data.lossLowUsd <= 0 && data.lossHighUsd <= 0)) return null;
    const top = topHitsOf(results.hits, iso3).map((hit) => ({ name: hit.name, lossLowUsd: hit.lossLowUsd }));
    return mapCountryCard(data.name, { lowUsd: data.lossLowUsd, highUsd: data.lossHighUsd, lowPct: data.pctLow, highPct: data.pctHigh }, top);
  };

  // The list follows the switches (share or USD, low or high end).
  const countries = useMemo(
    () =>
      results.countries
        .filter((row) => row.isEconomy && (row.lossLowUsd > 0 || row.lossHighUsd > 0))
        .sort((a, b) => mapValue(b, mapBound, metric) - mapValue(a, mapBound, metric) || a.name.localeCompare(b.name)),
    [results.countries, mapBound, metric],
  );
  const valueText = (row: ScenarioResults["countries"][number]): string =>
    metric === "usd" ? formatUsd(mapBound === "low" ? row.lossLowUsd : row.lossHighUsd) : formatLossPct(mapBound === "low" ? row.pctLow : row.pctHigh);

  const setFocus = (iso3: string | null): void => actions.setCountry(iso3 ?? "all");
  // In narrow windows (under 1360 px) the list starts folded, so the map gets the width (run B2, X1).
  const [listOpen, setListOpen] = useState(() => typeof window === "undefined" || window.innerWidth >= LIST_OPEN_MIN_WIDTH);

  return (
    <div className="map-tab">
      <div className="map-canvas">
        <WorldMap
          countries={results.countries}
          bound={mapBound}
          metric={metric}
          bins={bins}
          shocked={shocked}
          paths={arcs}
          route={shownRoute}
          framed={framed}
          focusCountry={focusCountry}
          onFocus={setFocus}
          cardFor={cardFor}
          isoNumericToIso3={isoLookup}
        />
        <MapLegend
          bins={bins}
          bound={mapBound}
          metric={metric}
          direct={arcs.some((arc) => arc.step === 0)}
          route={shownRoute !== null && shownRoute.length > 1}
        />
      </div>
      {listOpen ? (
      <aside className="map-countries">
        <div className="map-country-head">
          <span className="section-title">{MAP_TEXT.countries}</span>
          <button type="button" className="icon-button" onClick={() => setListOpen(false)} aria-label={MAP_TEXT.hideCountries} title={MAP_TEXT.hideCountries}>
            ›
          </button>
        </div>
        <div className="map-country-list">
          {countries.map((row) => (
            <button
              key={row.iso3}
              type="button"
              className={focusCountry === row.iso3 ? "map-country selected" : "map-country"}
              aria-pressed={focusCountry === row.iso3}
              onClick={() => setFocus(focusCountry === row.iso3 ? null : row.iso3)}
            >
              <span className="map-country-name">{row.name}</span>
              <span className="map-country-pct mono">{valueText(row)}</span>
            </button>
          ))}
        </div>
        <div className="map-credit">{MAP_TEXT.credit}</div>
      </aside>
      ) : (
        <aside className="map-countries-folded">
          <button type="button" className="icon-button" onClick={() => setListOpen(true)} aria-label={MAP_TEXT.showCountries} title={MAP_TEXT.showCountries}>
            ‹
          </button>
          <span className="rail-collapsed-label">{MAP_TEXT.countries}</span>
        </aside>
      )}
    </div>
  );
}
