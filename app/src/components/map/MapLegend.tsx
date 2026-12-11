import type { JSX } from "react";
import { MAP_TEXT, formatPctTick, formatUsdTick, mapLegendTitle } from "@ripple/shared";
import type { MapMetric } from "../../lib/map";
import { RING_COLORS } from "../../lib/ringColors";
import { COBALT_SCALE } from "./geo.js";

export interface MapLegendProps {
  /** Bin edges, lowest first (see `mapBins`); [] when no country has a loss. */
  bins: number[];
  bound: "low" | "high";
  metric: MapMetric;
  /** Direct-trade lines are drawn. */
  direct?: boolean;
  /** A route is drawn (an industry is selected). */
  route?: boolean;
}

/** A short line sample with its paper halo, in one color or the three ring colors. */
function LineSample({ colors }: { colors: readonly string[] }): JSX.Element {
  const step = 22 / colors.length;
  return (
    <svg width={24} height={8} viewBox="0 0 24 8" aria-hidden="true" className="map-legend-line">
      <line x1={1} y1={4} x2={23} y2={4} stroke="#F5F3EF" strokeWidth={5} strokeLinecap="round" />
      {colors.map((color, index) => (
        <line key={color} x1={1 + index * step} y1={4} x2={1 + (index + 1) * step} y2={4} stroke={color} strokeWidth={2} />
      ))}
    </svg>
  );
}

/** A bin edge as the legend writes it. */
export function legendTick(value: number, metric: MapMetric): string {
  if (value <= 0) return "0";
  return metric === "usd" ? formatUsdTick(value) : formatPctTick(value);
}

/**
 * The map's bins: one cobalt swatch per bin with the edges between them, so
 * the legend states each bin; then one line entry for direct trade, and one
 * for the route while a route is drawn.
 */
export function MapLegend({ bins, bound, metric, direct = false, route = false }: MapLegendProps): JSX.Element {
  const label = mapLegendTitle(metric, bound);
  return (
    <div className="map-legend" role="group" aria-label={label}>
      <span className="map-legend-title">{label}</span>
      {bins.length > 1 ? (
        <span className="map-legend-scale">
          {COBALT_SCALE.slice(0, bins.length - 1).map((color, index) => (
            <span key={color} className="map-legend-bin">
              <span className="map-legend-tick mono">{legendTick(bins[index] ?? 0, metric)}</span>
              <span className="map-legend-swatch" style={{ background: color }} aria-hidden="true" />
            </span>
          ))}
          <span className="map-legend-tick mono">{legendTick(bins[bins.length - 1] ?? 0, metric)}</span>
        </span>
      ) : null}
      {direct || route ? (
        <span className="map-legend-lines">
          {direct ? (
            <span>
              <LineSample colors={[RING_COLORS[0]]} /> {MAP_TEXT.legendDirect}
            </span>
          ) : null}
          {route ? (
            <span>
              <LineSample colors={RING_COLORS} /> {MAP_TEXT.legendRoute}
            </span>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}

export default MapLegend;
