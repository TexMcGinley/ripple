// Where the tour's callout goes and what the spotlight looks like (run B2.1,
// T2 and T3). Pure, so it can be tested at 1280x720 and 1440x900.

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Corner radii of the lit area, in the order of CSS: top-left, top-right, bottom-right, bottom-left. */
export type Radii = [number, number, number, number];

/** The lit area: the target's box and its own corner radii. */
export interface Spot extends Rect {
  radii: Radii;
}

export interface Size {
  width: number;
  height: number;
}

export interface CalloutPlace {
  left: number;
  top: number;
  width: number;
}

/**
 * Where a step wants its callout when it fits: a window corner, the top right
 * or bottom left of an anchor box, or the left side of the lit area (run B3, F3).
 */
export type CalloutHint =
  | { kind: "corner" }
  | { kind: "anchor"; box: Rect }
  | { kind: "bottom-left"; box: Rect }
  | { kind: "left" }
  | { kind: "below" }
  | null;

const GAP = 14;
const MARGIN = 10;
/** Callout widths, widest first: the callout narrows only when no side has room. */
export const CALLOUT_WIDTHS = [340, 300, 260, 220] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

export function overlaps(a: Rect, b: Rect): boolean {
  return a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
}

export function inside(a: Rect, window: Size): boolean {
  return a.left >= 0 && a.top >= 0 && a.left + a.width <= window.width && a.top + a.height <= window.height;
}

/**
 * True when a box covers part of a rounded lit area. The smallest corner
 * radius stands for all four, so the test never misses an overlap.
 */
export function coversSpot(box: Rect, spot: Spot): boolean {
  if (!overlaps(box, spot)) return false;
  const r = Math.min(...spot.radii, spot.width / 2, spot.height / 2);
  if (r <= 0) return true;
  // The rounded box is the inner box grown by r in every direction.
  const inner = { left: spot.left + r, top: spot.top + r, right: spot.left + spot.width - r, bottom: spot.top + spot.height - r };
  const dx = Math.max(0, inner.left - (box.left + box.width), box.left - inner.right);
  const dy = Math.max(0, inner.top - (box.top + box.height), box.top - inner.bottom);
  return Math.hypot(dx, dy) < r;
}

/** One length of a computed border radius ("8px", "50%", "8px 4px") in px. */
export function parseRadius(value: string, side: number): number {
  const first = value.trim().split(/\s+/)[0] ?? "0";
  const number = Number.parseFloat(first);
  if (!Number.isFinite(number)) return 0;
  return first.endsWith("%") ? (number / 100) * side : number;
}

/** Radii clamped so opposite corners never cross (as browsers draw them). */
export function clampRadii(radii: Radii, width: number, height: number): Radii {
  const max = Math.max(0, Math.min(width, height) / 2);
  return radii.map((r) => clamp(r, 0, max)) as Radii;
}

/** SVG path of a box with four corner radii. */
export function roundedPath(spot: Spot): string {
  const { left: x, top: y, width: w, height: h } = spot;
  const [tl, tr, br, bl] = clampRadii(spot.radii, w, h);
  return [
    `M${x + tl},${y}`,
    `H${x + w - tr}`,
    tr ? `A${tr},${tr} 0 0 1 ${x + w},${y + tr}` : "",
    `V${y + h - br}`,
    br ? `A${br},${br} 0 0 1 ${x + w - br},${y + h}` : "",
    `H${x + bl}`,
    bl ? `A${bl},${bl} 0 0 1 ${x},${y + h - bl}` : "",
    `V${y + tl}`,
    tl ? `A${tl},${tl} 0 0 1 ${x + tl},${y}` : "",
    "Z",
  ]
    .filter(Boolean)
    .join(" ");
}

/** Free room on each side of the lit area, largest first. */
function sidesByRoom(spot: Rect, window: Size): ("right" | "left" | "below" | "above")[] {
  const room = {
    right: window.width - (spot.left + spot.width),
    left: spot.left,
    below: window.height - (spot.top + spot.height),
    above: spot.top,
  };
  // Width is compared with width and height with height: a side counts by how much callout it holds.
  const score = (side: keyof typeof room) => (side === "right" || side === "left" ? room[side] / 340 : room[side] / 200);
  return (Object.keys(room) as (keyof typeof room)[]).sort((a, b) => score(b) - score(a));
}

function candidates(spot: Spot | null, callout: Size, window: Size, hint: CalloutHint): { left: number; top: number }[] {
  const maxLeft = window.width - callout.width - MARGIN;
  const maxTop = window.height - callout.height - MARGIN;
  const corners = [
    { left: maxLeft, top: maxTop },
    { left: MARGIN, top: maxTop },
    { left: maxLeft, top: MARGIN },
    { left: MARGIN, top: MARGIN },
  ];
  const out: { left: number; top: number }[] = [];
  if (hint?.kind === "anchor") out.push({ left: clamp(hint.box.left + hint.box.width - callout.width - MARGIN, MARGIN, maxLeft), top: clamp(hint.box.top + MARGIN, MARGIN, maxTop) });
  if (hint?.kind === "bottom-left") out.push({ left: clamp(hint.box.left + MARGIN, MARGIN, maxLeft), top: clamp(hint.box.top + hint.box.height - callout.height - MARGIN, MARGIN, maxTop) });
  if (hint?.kind === "corner") out.push(...corners);
  if (!spot) {
    out.push({ left: clamp((window.width - callout.width) / 2, MARGIN, maxLeft), top: clamp(window.height * 0.62, MARGIN, maxTop) });
    return out;
  }
  const midY = clamp(spot.top + spot.height / 2 - callout.height / 2, MARGIN, maxTop);
  const midX = clamp(spot.left + spot.width / 2 - callout.width / 2, MARGIN, maxLeft);
  if (hint?.kind === "left") out.push({ left: spot.left - GAP - callout.width, top: midY });
  // Just under the lit control, from its left edge, else beside it (run B5).
  if (hint?.kind === "below") {
    out.push({ left: clamp(spot.left, MARGIN, maxLeft), top: spot.top + spot.height + GAP });
    out.push({ left: spot.left + spot.width + GAP, top: clamp(spot.top, MARGIN, maxTop) });
  }
  for (const side of sidesByRoom(spot, window)) {
    if (side === "right") out.push({ left: spot.left + spot.width + GAP, top: midY });
    if (side === "left") out.push({ left: spot.left - GAP - callout.width, top: midY });
    if (side === "below") out.push({ left: midX, top: spot.top + spot.height + GAP });
    if (side === "above") out.push({ left: midX, top: spot.top - GAP - callout.height });
  }
  out.push(...corners);
  return out;
}

/**
 * The callout's place: never over the lit area, inside the window; on the
 * side with the most free room (or the step's hint first). If no side has
 * room at full width, the callout narrows (down to 220 px), never below
 * `minIndex` so it does not grow back and forth. `heightAt` estimates its
 * height at a width. With no room at any width, the corner that covers the
 * least of the lit area.
 */
export function placeCallout(
  spot: Spot | null,
  heightAt: (width: number) => number,
  window: Size,
  hint: CalloutHint = null,
  minIndex = 0,
): CalloutPlace & { index: number } {
  for (let index = minIndex; index < CALLOUT_WIDTHS.length; index += 1) {
    const width = Math.min(CALLOUT_WIDTHS[index]!, window.width - 2 * MARGIN);
    const callout = { width, height: heightAt(width) };
    for (const at of candidates(spot, callout, window, hint)) {
      const box = { ...at, ...callout };
      if (inside(box, window) && (!spot || !coversSpot(box, spot))) return { ...at, width, index };
    }
  }
  const width = Math.min(CALLOUT_WIDTHS[minIndex]!, window.width - 2 * MARGIN);
  const callout = { width, height: heightAt(width) };
  const corners = candidates(null, callout, window, { kind: "corner" }).slice(0, 4);
  const covered = (at: { left: number; top: number }) => {
    if (!spot) return 0;
    const w = Math.max(0, Math.min(at.left + width, spot.left + spot.width) - Math.max(at.left, spot.left));
    const h = Math.max(0, Math.min(at.top + callout.height, spot.top + spot.height) - Math.max(at.top, spot.top));
    return w * h;
  };
  const best = corners.reduce((a, b) => (covered(b) < covered(a) ? b : a));
  return { ...best, width, index: minIndex };
}
