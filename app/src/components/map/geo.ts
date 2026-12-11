// Pure geo helpers for the world map: the projection (Natural Earth, centered
// on the shock), the five cobalt bin colors and the arc shape of supply paths
// and routes.

import { geoNaturalEarth1, type GeoPermissibleObjects, type GeoProjection } from "d3-geo";

/** Cobalt ramp, light to dark, one color per map bin. */
export const COBALT_SCALE = ["#E9ECFF", "#C9D2FF", "#7B90FF", "#4A66FF", "#2448FF"] as const;

/**
 * Natural Earth projection of the land, centered on a longitude (the shocked
 * country's) and fitted to the panel's width and height, so the world view
 * fills the panel and shows every country whole, top to bottom. `land` is what
 * must fit: every country shape except Antarctica.
 */
export function createProjection(
  width: number,
  height: number,
  centerLongitude: number,
  land: GeoPermissibleObjects,
  padding = 0,
): GeoProjection {
  const projection = geoNaturalEarth1().rotate([-centerLongitude, 0]);
  const w = Math.max(1, width - padding * 2);
  const h = Math.max(1, height - padding * 2);
  return projection.fitExtent(
    [
      [padding, padding],
      [padding + w, padding + h],
    ],
    land,
  );
}

/** The control point of the arc between two projected points: bowed upward by a lift that grows with the gap. */
export function arcControl(x1: number, y1: number, x2: number, y2: number): { x: number; y: number } {
  const distance = Math.hypot(x2 - x1, y2 - y1);
  const lift = Math.max(12, Math.min(90, distance * 0.18));
  return { x: (x1 + x2) / 2, y: Math.min(y1, y2) - lift };
}

/** A point on the arc at t (0 at the first point, 1 at the second). */
export function arcPoint(x1: number, y1: number, x2: number, y2: number, t: number): { x: number; y: number } {
  const c = arcControl(x1, y1, x2, y2);
  const u = 1 - t;
  return { x: u * u * x1 + 2 * u * t * c.x + t * t * x2, y: u * u * y1 + 2 * u * t * c.y + t * t * y2 };
}

/** The arc's direction at t, from the first point toward the second, as a unit vector. */
export function arcDirection(x1: number, y1: number, x2: number, y2: number, t: number): { x: number; y: number } {
  const c = arcControl(x1, y1, x2, y2);
  const dx = 2 * (1 - t) * (c.x - x1) + 2 * t * (x2 - c.x);
  const dy = 2 * (1 - t) * (c.y - y1) + 2 * t * (y2 - c.y);
  const length = Math.hypot(dx, dy);
  return length > 0 ? { x: dx / length, y: dy / length } : { x: 1, y: 0 };
}

/**
 * Where an arrowhead sits: the first point past the middle that is `gap`
 * screen pixels from it (the badge sits at the middle), at most t = 0.85.
 * `scale` turns map units into screen pixels.
 */
export function arrowParam(x1: number, y1: number, x2: number, y2: number, gap: number, scale: number): number {
  const mid = arcPoint(x1, y1, x2, y2, 0.5);
  for (let t = 0.5; t <= 0.85; t += 0.01) {
    const p = arcPoint(x1, y1, x2, y2, t);
    if (Math.hypot(p.x - mid.x, p.y - mid.y) * scale >= gap) return t;
  }
  return 0.85;
}

/** The middle of the arc (t = 0.5 on the quadratic curve), where a hop number sits. */
export function arcMidpoint(x1: number, y1: number, x2: number, y2: number): { x: number; y: number } {
  const c = arcControl(x1, y1, x2, y2);
  return { x: 0.25 * x1 + 0.5 * c.x + 0.25 * x2, y: 0.25 * y1 + 0.5 * c.y + 0.25 * y2 };
}

/** Bin color of a value: -1 (no loss) gives null. */
export function binColor(bin: number): string | null {
  return bin < 0 ? null : (COBALT_SCALE[Math.min(COBALT_SCALE.length - 1, bin)] ?? COBALT_SCALE[0]);
}

/**
 * Quadratic arc between two projected points, bowed upward by a distance that
 * grows with the gap.
 */
export function arcPath(x1: number, y1: number, x2: number, y2: number): string {
  const { x: midX, y: controlY } = arcControl(x1, y1, x2, y2);
  return `M${x1.toFixed(2)},${y1.toFixed(2)} Q${midX.toFixed(2)},${controlY.toFixed(
    2,
  )} ${x2.toFixed(2)},${y2.toFixed(2)}`;
}