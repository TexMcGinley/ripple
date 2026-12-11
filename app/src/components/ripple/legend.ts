// The ripple legend: the shock and the three ring colors, in one place.
import { RIPPLE_TEXT } from "@ripple/shared";
import { RING_COLORS } from "../../lib/ringColors";

export const RIPPLE_LEGEND_DOTS: { label: string; color: string }[] = [
  { label: RIPPLE_TEXT.shock, color: "#171923" },
  { label: RIPPLE_TEXT.ring1, color: RING_COLORS[0] },
  { label: RIPPLE_TEXT.ring2, color: RING_COLORS[1] },
  { label: RIPPLE_TEXT.ring3, color: RING_COLORS[2] },
];
