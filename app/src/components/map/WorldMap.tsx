// Choropleth of output loss on a Natural Earth projection centered on the
// shocked country, framed on the countries that matter for this shock, with
// zoom and pan. Every Natural Earth country is drawn (Antarctica left out);
// countries with a loss are colored by equal-count bins, the rest are neutral.
// Hover a country for its card, click it to focus on it (shared with the graph
// and the results). Direct-trade lines are ring 1; the selected industry's main
// route is drawn hop by hop in ring colors. The numeric-to-ISO3 lookup is
// supplied by the shell.
import { createPortal } from "react-dom";
import { useEffect, useMemo, useRef, useState, type JSX, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { MAP_TEXT, type CountryTotal, type RippleNodeCard } from "@ripple/shared";
import { geoCentroid, geoPath } from "d3-geo";
import { feature } from "topojson-client";
import type { Feature, GeometryObject } from "geojson";
import type { GeometryCollection, Topology } from "topojson-specification";
import worldData from "world-atlas/countries-110m.json";
import { binOf, frameView, mapValue, routeHops, type MapMetric, type MapView } from "../../lib/map";
import { placeHoverCard, tourCalloutBox } from "../../lib/hoverCard";
import { RING_COLORS, ringColor } from "../../lib/ringColors";
import { arcDirection, arcMidpoint, arcPath, arcPoint, arrowParam, binColor, createProjection } from "./geo.js";

export interface WorldMapProps {
  countries: CountryTotal[];
  bound: "low" | "high";
  metric: MapMetric;
  /** Bin edges for the colors (see `mapBins`). */
  bins: number[];
  shocked: string | null;
  /** Lines of the top supply paths; step 0 (direct trade from the shock) is drawn, faded while a route is shown. */
  paths: { from: string; to: string; step: number }[];
  /** Industry ids from the shock to the selected industry, or null. */
  route: string[] | null;
  /** Countries the first frame and Fit show. */
  framed: string[];
  focusCountry: string | null;
  onFocus(iso3: string | null): void;
  /** The hover card of a country, or null when it has no loss. */
  cardFor(iso3: string): RippleNodeCard | null;
  isoNumericToIso3: Record<string, string>;
}

interface CountryProperties {
  name?: string;
}

interface CountryShape {
  /** ICIO code, or "" for a country outside the model. */
  iso3: string;
  key: string;
  feature: Feature<GeometryObject, CountryProperties>;
  lon: number;
  lat: number;
}

const COLORS = {
  ink: "#171923",
  graphite: "#5C5E6B",
  silver: "#D9D8DE",
  empty: "#EFEEEA",
  paper: "#F5F3EF",
};

const MIN_ZOOM = 1;
const WORLD_VIEW: MapView = { k: 1, tx: 0, ty: 0 };
const MAX_ZOOM = 12;
const CLICK_SLOP = 4;
/** First frame and Fit never zoom in further than this: about one region. */
const MAX_FIT_ZOOM = 4;
const DOT_PX = 3.5;
const HOP_PX = 8;
/** The shock's marker: an ink dot with a paper ring, so no line seems to end in an arrowhead. */
const SHOCK_PX = 5;
/** Extra width of the paper halo under a line, so it reads on any fill (px). */
const HALO_PX = 3;
const ARROW_PX = 5;
const ANTARCTICA_ID = 10;
/** Room kept free for the legend at the bottom of the map (px). */
const LEGEND_PX = 64;

const topology = worldData as unknown as Topology;
const countryCollection = topology.objects.countries as unknown as GeometryCollection<CountryProperties>;
/** Every Natural Earth country shape, Antarctica left out. */
export const WORLD_FEATURES = feature(topology, countryCollection).features.filter((shape) => Number(shape.id) !== ANTARCTICA_ID);
const LAND = { type: "FeatureCollection" as const, features: WORLD_FEATURES };

/** Atlas ids are zero-padded strings ("076"); the lookup keys are not. */
export function atlasKey(id: string | number | undefined): string {
  return id === undefined ? "" : String(Number(id));
}

/**
 * City-states with no polygon in the 110m atlas, drawn as dots at their
 * capitals' coordinates (longitude, latitude). An approximation, noted in the
 * map credit line.
 */
export const MICRO_STATES: { iso3: string; lon: number; lat: number }[] = [
  { iso3: "SGP", lon: 103.82, lat: 1.35 },
  { iso3: "HKG", lon: 114.17, lat: 22.32 },
];

function shapeCentroid(featureShape: Feature<GeometryObject, CountryProperties>): [number, number] {
  const centroid = geoCentroid(featureShape);
  return [centroid[0], centroid[1]];
}

function useContainerSize(): { ref: RefObject<HTMLDivElement | null>; width: number; height: number } {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    setSize({ width: element.clientWidth, height: element.clientHeight });
    return () => observer.disconnect();
  }, []);
  return { ref, width: size.width, height: size.height };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** The country code under a pointer event, from the nearest element marked data-iso3. */
function isoAt(target: EventTarget | null): string | null {
  return target instanceof Element ? (target.closest("[data-iso3]")?.getAttribute("data-iso3") ?? null) : null;
}

export function WorldMap({
  countries,
  bound,
  metric,
  bins,
  shocked,
  paths,
  route,
  framed,
  focusCountry,
  onFocus,
  cardFor,
  isoNumericToIso3,
}: WorldMapProps): JSX.Element {
  const { ref, width, height } = useContainerSize();
  const svgRef = useRef<SVGSVGElement>(null);
  const [view, setView] = useState<MapView>({ k: 1, tx: 0, ty: 0 });
  // The cursor in window coordinates: the card is drawn on the page (fixed), not inside the map (run B3, F4).
  const [hover, setHover] = useState<{ iso3: string; x: number; y: number } | null>(null);
  const [panning, setPanning] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ distance: number; mid: { x: number; y: number }; view: MapView } | null>(null);
  const dragging = useRef<{ x: number; y: number; view: MapView } | null>(null);
  const pressed = useRef<{ x: number; y: number; iso3: string | null } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardSize, setCardSize] = useState({ width: 240, height: 140 });

  const shapes = useMemo<CountryShape[]>(
    () =>
      WORLD_FEATURES.map((shape, index) => {
        const [lon, lat] = shapeCentroid(shape);
        const iso3 = isoNumericToIso3[atlasKey(shape.id)] ?? "";
        return { iso3, key: `country-${String(shape.id ?? `n${index}`)}`, feature: shape, lon, lat };
      }),
    [isoNumericToIso3],
  );
  const dots = useMemo(() => MICRO_STATES.filter((dot) => !shapes.some((shape) => shape.iso3 === dot.iso3)), [shapes]);

  const dataById = useMemo(() => new Map(countries.map((country) => [country.iso3, country])), [countries]);
  // The shocked country sits on the center line; a region with no shape keeps Greenwich there.
  const centerLongitude = useMemo(() => {
    const place = shocked ? (shapes.find((shape) => shape.iso3 === shocked) ?? MICRO_STATES.find((dot) => dot.iso3 === shocked)) : undefined;
    return place ? place.lon : 0;
  }, [shapes, shocked]);
  // The legend sits in the bottom-left corner: the world and every frame fit above it.
  const fitHeight = height - Math.min(LEGEND_PX, height * 0.2);
  const projection = useMemo(() => createProjection(width, fitHeight, centerLongitude, LAND, 10), [width, fitHeight, centerLongitude]);
  const pathGenerator = useMemo(() => geoPath(projection), [projection]);

  // Where routes and lines start and end: a country's centroid, or its dot.
  const centroids = useMemo(() => {
    const map = new Map<string, [number, number]>();
    for (const place of [...shapes, ...dots]) {
      const point = projection([place.lon, place.lat]);
      if (point) map.set(place.iso3, [point[0], point[1]]);
    }
    return map;
  }, [shapes, dots, projection]);

  // First frame and Fit: the framed countries' box. A shape wider than half the
  // map (one that wraps around) counts by its centroid.
  const fitView = useMemo<MapView>(() => {
    let box: { x0: number; y0: number; x1: number; y1: number } | null = null;
    const add = (x0: number, y0: number, x1: number, y1: number): void => {
      box = box ? { x0: Math.min(box.x0, x0), y0: Math.min(box.y0, y0), x1: Math.max(box.x1, x1), y1: Math.max(box.y1, y1) } : { x0, y0, x1, y1 };
    };
    for (const iso3 of framed) {
      const shape = shapes.find((entry) => entry.iso3 === iso3);
      const bounds = shape ? pathGenerator.bounds(shape.feature) : null;
      if (bounds && Number.isFinite(bounds[0][0]) && bounds[1][0] - bounds[0][0] < width / 2) {
        add(bounds[0][0], bounds[0][1], bounds[1][0], bounds[1][1]);
        continue;
      }
      const point = centroids.get(iso3);
      if (point) add(point[0], point[1], point[0], point[1]);
    }
    return frameView(box, width, fitHeight, { maxK: MAX_FIT_ZOOM });
  }, [framed, shapes, pathGenerator, centroids, width, fitHeight]);

  useEffect(() => setView(fitView), [fitView]);

  // Esc clears the country focus, unless a dialog or a field already used it.
  useEffect(() => {
    if (!focusCountry) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.closest("[role='dialog']") || /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName))) return;
      onFocus(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focusCountry, onFocus]);

  // Zoomed all the way out is the world view itself, so no country is cut by the panel.
  const zoomAt = (factor: number, point: { x: number; y: number }): void => {
    setView((current) => {
      const k = clamp(current.k * factor, MIN_ZOOM, MAX_ZOOM);
      if (k <= MIN_ZOOM) return WORLD_VIEW;
      const ratio = k / current.k;
      return { k, tx: point.x - (point.x - current.tx) * ratio, ty: point.y - (point.y - current.ty) * ratio };
    });
  };

  // React adds wheel listeners as passive, so this one is added by hand.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return undefined;
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const rect = svg.getBoundingClientRect();
      zoomAt(Math.pow(1.0016, -event.deltaY), { x: event.clientX - rect.left, y: event.clientY - rect.top });
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [width, height]);

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>): void => {
    const iso3 = isoAt(event.target);
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    pressed.current = pointers.current.size === 1 ? { x: event.clientX, y: event.clientY, iso3 } : null;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      if (a && b) gesture.current = { distance: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, view };
      dragging.current = null;
    } else if (pointers.current.size === 1) {
      dragging.current = { x: event.clientX, y: event.clientY, view };
    }
  };

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!pointers.current.has(event.pointerId)) {
      const iso3 = isoAt(event.target);
      setHover(iso3 && dataById.has(iso3) ? { iso3, x: event.clientX, y: event.clientY } : null);
      return;
    }
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2 && gesture.current) {
      const [a, b] = [...pointers.current.values()];
      if (!a || !b) return;
      const start = gesture.current;
      const factor = start.distance > 0 ? Math.hypot(a.x - b.x, a.y - b.y) / start.distance : 1;
      const k = clamp(start.view.k * factor, MIN_ZOOM, MAX_ZOOM);
      const ratio = k / start.view.k;
      const mid = { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top };
      setView(
        k <= MIN_ZOOM
          ? WORLD_VIEW
          : { k, tx: mid.x - (start.mid.x - rect.left - start.view.tx) * ratio, ty: mid.y - (start.mid.y - rect.top - start.view.ty) * ratio },
      );
      return;
    }
    const drag = dragging.current;
    if (!drag) return;
    if (!panning && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > CLICK_SLOP) {
      setPanning(true);
      setHover(null);
    }
    setView({ ...drag.view, tx: drag.view.tx + event.clientX - drag.x, ty: drag.view.ty + event.clientY - drag.y });
  };

  const endPointer = (event: ReactPointerEvent<SVGSVGElement>): void => {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) gesture.current = null;
    if (pointers.current.size === 0) {
      dragging.current = null;
      setPanning(false);
    }
  };

  // A click (not a drag): a country with a loss toggles the focus, the sea clears it,
  // a country with no loss does nothing.
  const onClick = (event: ReactMouseEvent<SVGSVGElement>): void => {
    const start = pressed.current;
    pressed.current = null;
    if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > CLICK_SLOP) return;
    if (start.iso3 === null) {
      if (focusCountry) onFocus(null);
      return;
    }
    const data = dataById.get(start.iso3);
    if (!data || (data.lossLowUsd <= 0 && data.lossHighUsd <= 0)) return;
    onFocus(start.iso3 === focusCountry ? null : start.iso3);
  };

  const fillOf = (iso3: string): string => {
    const data = dataById.get(iso3);
    return (data && binColor(binOf(mapValue(data, bound, metric), bins))) ?? COLORS.empty;
  };

  const k = view.k;
  const toScreen = (point: [number, number]): { x: number; y: number } => ({ x: point[0] * k + view.tx, y: point[1] * k + view.ty });
  const hops = route ? routeHops(route) : [];
  // Hop numbers: on the arc for a cross-border hop, on the country for a hop inside it
  // (several in one country sit side by side).
  const badges: { n: number; x: number; y: number }[] = [];
  // Arrowheads just past each cross-border badge, pointing away from the shock.
  const arrows: { n: number; x: number; y: number; angle: number }[] = [];
  const insideCount = new Map<string, number>();
  for (const hop of hops) {
    const from = centroids.get(hop.from);
    const to = centroids.get(hop.to);
    if (!from || !to) continue;
    if (hop.inside) {
      const index = insideCount.get(hop.to) ?? 0;
      insideCount.set(hop.to, index + 1);
      const at = toScreen(to);
      badges.push({ n: hop.n, x: at.x + index * (2 * HOP_PX + 2), y: at.y });
    } else {
      const mid = toScreen(((m) => [m.x, m.y] as [number, number])(arcMidpoint(from[0], from[1], to[0], to[1])));
      badges.push({ n: hop.n, ...mid });
      const t = arrowParam(from[0], from[1], to[0], to[1], HOP_PX + ARROW_PX + 3, k);
      const at = toScreen(((p) => [p.x, p.y] as [number, number])(arcPoint(from[0], from[1], to[0], to[1], t)));
      const dir = arcDirection(from[0], from[1], to[0], to[1], t);
      arrows.push({ n: hop.n, ...at, angle: (Math.atan2(dir.y, dir.x) * 180) / Math.PI });
    }
  }

  const shockPoint = shocked ? centroids.get(shocked) : undefined;
  const shockAt = shockPoint ? toScreen(shockPoint) : null;
  const directLines = paths.filter((path) => path.step === 0);

  const card = hover ? cardFor(hover.iso3) : null;
  useEffect(() => {
    const element = cardRef.current;
    if (!element) return;
    const next = { width: element.offsetWidth, height: element.offsetHeight };
    setCardSize((current) => (current.width === next.width && current.height === next.height ? current : next));
  }, [hover?.iso3]);
  // The card's CSS is position: fixed (it is drawn above the tour), so its place is in window coordinates.
  const cardAt = hover && card ? placeHoverCard({ x: hover.x, y: hover.y }, cardSize, { width: window.innerWidth, height: window.innerHeight }, tourCalloutBox()) : null;
  const hoverHasLoss = hover !== null && card !== null;

  return (
    <div ref={ref} className="world-map" style={{ position: "relative", width: "100%", height: "100%", minHeight: 300 }}>
      {width > 0 && height > 0 ? (
        <>
          <svg
            ref={svgRef}
            width={width}
            height={height}
            role="img"
            aria-label={MAP_TEXT.aria}
            className="world-map-svg"
            style={{ display: "block", touchAction: "none", cursor: panning ? "grabbing" : hoverHasLoss ? "pointer" : "grab" }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endPointer}
            onPointerCancel={endPointer}
            onPointerLeave={() => setHover(null)}
            onClick={onClick}
          >
            <g transform={`translate(${view.tx} ${view.ty}) scale(${k})`}>
              <g>
                {shapes.map((shape) => {
                  const data = dataById.get(shape.iso3);
                  return (
                    <path
                      key={shape.key}
                      data-iso3={shape.iso3}
                      className="map-country-shape"
                      d={pathGenerator(shape.feature) ?? ""}
                      fill={fillOf(shape.iso3)}
                      stroke={COLORS.silver}
                      strokeWidth={0.5}
                      vectorEffect="non-scaling-stroke"
                      aria-label={data ? data.name : shape.feature.properties?.name}
                    />
                  );
                })}
                {/* The shocked and the focused country's outlines on top of their neighbors. */}
                {shapes
                  .filter((shape) => shape.iso3 !== "" && (shape.iso3 === focusCountry || shape.iso3 === shocked))
                  .map((shape) => (
                    <path
                      key={`outline-${shape.key}`}
                      d={pathGenerator(shape.feature) ?? ""}
                      fill="none"
                      stroke={COLORS.ink}
                      strokeWidth={shape.iso3 === focusCountry ? 1.5 : 1}
                      vectorEffect="non-scaling-stroke"
                      pointerEvents="none"
                    />
                  ))}
              </g>

              <g pointerEvents="none">
                {directLines.map((path, index) => {
                  const from = centroids.get(path.from);
                  const to = centroids.get(path.to);
                  if (!from || !to) return null;
                  const d = arcPath(from[0], from[1], to[0], to[1]);
                  return (
                    <g key={`${path.from}-${path.to}-${index}`} className="map-direct" opacity={route ? 0.15 : 1}>
                      <path d={d} fill="none" stroke={COLORS.paper} strokeWidth={1.8 + HALO_PX} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                      <path d={d} fill="none" stroke={RING_COLORS[0]} strokeWidth={1.8} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                    </g>
                  );
                })}
              </g>

              {/* The selected industry's route: what the guided tour lights after the Map click, with room around it. */}
              <g pointerEvents="none" data-tour={route ? "map-route" : undefined} data-tour-pad={route ? 28 : undefined}>
                {hops
                  .filter((hop) => !hop.inside)
                  .map((hop) => {
                    const from = centroids.get(hop.from);
                    const to = centroids.get(hop.to);
                    if (!from || !to) return null;
                    const d = arcPath(from[0], from[1], to[0], to[1]);
                    return (
                      <g key={`hop-${hop.n}`} className="map-route">
                        <path d={d} fill="none" stroke={COLORS.paper} strokeWidth={2 + HALO_PX} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                        <path d={d} fill="none" stroke={ringColor(hop.n)} strokeWidth={2} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                      </g>
                    );
                  })}
              </g>

              <g>
                {dots.map((dot) => {
                  const point = centroids.get(dot.iso3);
                  if (!point) return null;
                  const focused = dot.iso3 === focusCountry;
                  return (
                    <circle
                      key={`dot-${dot.iso3}`}
                      data-iso3={dot.iso3}
                      cx={point[0]}
                      cy={point[1]}
                      r={DOT_PX / k}
                      fill={fillOf(dot.iso3)}
                      stroke={COLORS.ink}
                      strokeWidth={focused ? 1.5 : 0.8}
                      vectorEffect="non-scaling-stroke"
                      aria-label={dataById.get(dot.iso3)?.name}
                    />
                  );
                })}
              </g>
            </g>

            {/* The shock's marker, at a fixed size over the lines that start there. */}
            {shockAt ? (
              <circle className="map-shock" cx={shockAt.x} cy={shockAt.y} r={SHOCK_PX} fill={COLORS.ink} stroke={COLORS.paper} strokeWidth={1.5} pointerEvents="none" />
            ) : null}

            {/* Arrowheads past each badge, pointing away from the shock, in the hop's ring color. */}
            <g pointerEvents="none" className="map-arrows">
              {arrows.map((arrow) => (
                <path
                  key={`arrow-${arrow.n}`}
                  d={`M${ARROW_PX},0 L${-ARROW_PX},${-ARROW_PX * 0.8} L${-ARROW_PX * 0.5},0 L${-ARROW_PX},${ARROW_PX * 0.8} Z`}
                  transform={`translate(${arrow.x} ${arrow.y}) rotate(${arrow.angle})`}
                  fill={ringColor(arrow.n)}
                  stroke={COLORS.paper}
                  strokeWidth={1}
                  strokeLinejoin="round"
                />
              ))}
            </g>

            {/* Hop numbers at a fixed size, 1 for the hop out of the shock. */}
            <g pointerEvents="none" className="map-hops">
              {badges.map((badge) => (
                <g key={`badge-${badge.n}`} transform={`translate(${badge.x} ${badge.y})`}>
                  <circle r={HOP_PX} fill={COLORS.ink} stroke={COLORS.paper} strokeWidth={1.5} />
                  <text textAnchor="middle" dominantBaseline="central" fontSize={10} fontWeight={700} fill={COLORS.paper} fontFamily="'IBM Plex Mono', monospace">
                    {badge.n}
                  </text>
                </g>
              ))}
            </g>

          </svg>

          <div className="ripple-toolbar map-toolbar" role="toolbar" aria-label={MAP_TEXT.aria}>
            <div className="ripple-zoom">
              <button type="button" onClick={() => zoomAt(1.3, { x: width / 2, y: height / 2 })} aria-label={MAP_TEXT.zoomIn} title={MAP_TEXT.zoomIn}>
                +
              </button>
              <button type="button" onClick={() => zoomAt(1 / 1.3, { x: width / 2, y: height / 2 })} aria-label={MAP_TEXT.zoomOut} title={MAP_TEXT.zoomOut}>
                {"−"}
              </button>
              <button type="button" onClick={() => setView(fitView)} aria-label={MAP_TEXT.fit} title={MAP_TEXT.fit}>
                Fit
              </button>
            </div>
          </div>

          {card && cardAt ? createPortal(
            <div ref={cardRef} className="ripple-card map-card" data-testid="map-card" style={{ left: cardAt.left, top: cardAt.top }}>
              <div className="ripple-card-title">{card.title}</div>
              <dl>
                {card.rows.map((row) => (
                  <div key={row.label}>
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                ))}
              </dl>
              {card.list ? (
                <>
                  <div className="ripple-card-subtitle ripple-card-list-title">{card.list.title}</div>
                  <dl>
                    {card.list.rows.map((row) => (
                      <div key={row.label}>
                        <dt>{row.label}</dt>
                        <dd>{row.value}</dd>
                      </div>
                    ))}
                  </dl>
                </>
              ) : null}
            </div>,
            document.body,
          ) : null}
        </>
      ) : null}
    </div>
  );
}

export default WorldMap;
