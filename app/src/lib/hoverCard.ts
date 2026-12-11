// Where a hover card goes on the page (run B3, F4): next to the cursor, in
// window coordinates, flipped to stay inside the window and off a box it must
// not cover (the guided tour's callout).

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const GAP = 14;
const MARGIN = 8;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function overlapArea(a: Box, b: Box): number {
  const w = Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left));
  const h = Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));
  return w * h;
}

/**
 * The card's top left in window coordinates. Tries right and below the
 * cursor, then left, then above, each kept inside the window; the first that
 * does not cover `avoid` wins, else the one that covers the least of it.
 */
export function placeHoverCard(
  cursor: { x: number; y: number },
  card: { width: number; height: number },
  window: { width: number; height: number },
  avoid: Box | null = null,
): { left: number; top: number } {
  const right = cursor.x + GAP;
  const left = cursor.x - GAP - card.width;
  const below = cursor.y - 10;
  const above = cursor.y + 10 - card.height;
  const fitsRight = right + card.width <= window.width - MARGIN;
  const fitsBelow = below + card.height <= window.height - MARGIN;
  const xs = fitsRight ? [right, left] : [left, right];
  const ys = fitsBelow ? [below, above] : [above, below];
  const options = xs.flatMap((x) => ys.map((y) => ({
    left: clamp(x, MARGIN, window.width - card.width - MARGIN),
    top: clamp(y, MARGIN, window.height - card.height - MARGIN),
  })));
  if (!avoid) return options[0] ?? { left: MARGIN, top: MARGIN };
  const covered = (at: { left: number; top: number }) => overlapArea({ ...at, ...card }, avoid);
  return options.find((at) => covered(at) === 0) ?? options.reduce((a, b) => (covered(b) < covered(a) ? b : a));
}

/** The guided tour's callout on the page, if it is open. */
export function tourCalloutBox(): Box | null {
  const box = document.querySelector('[data-testid="tour-callout"]')?.getBoundingClientRect();
  return box ? { left: box.left, top: box.top, width: box.width, height: box.height } : null;
}
