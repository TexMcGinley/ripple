// Ring colors, shared by the ripple graph and the map (direct trade is ring 1,
// route hop k is ring k). Three steps that differ clearly in lightness and hue:
// amber, red-orange and dark brown, so they never read as the cobalt blues of
// the steps (effect bar). Contrast against the paper background (#F5F3EF):
// 3.21, 5.48 and 12.94 to 1; CIE lightness about 57, 42 and 17.
export const RING_COLORS = ["#B97A00", "#B03A0A", "#45200A"] as const;

/** Ring 1, ring 2, ring 3 and further. */
export function ringColor(ring: number): string {
  if (ring <= 1) return RING_COLORS[0];
  if (ring === 2) return RING_COLORS[1];
  return RING_COLORS[2];
}
