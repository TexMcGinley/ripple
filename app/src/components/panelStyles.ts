import type { CSSProperties } from "react";

export const C = {
  ink: "#171923", graphite: "#5C5E6B", silver: "#D9D8DE", cobalt: "#2448FF", cobalt2: "#7B90FF",
  tint: "#E9ECFF", darkCobalt: "#1A33B8", vermilion: "#C23D14", paper: "#FFFFFF",
};

export const mono: CSSProperties = { fontFamily: "'IBM Plex Mono', monospace" };

export const labelStyle: CSSProperties = {
  ...mono, fontSize: 10, letterSpacing: 0.7, textTransform: "uppercase", color: C.graphite, margin: "0 0 4px",
};

export const fieldStyle: CSSProperties = {
  width: "100%", boxSizing: "border-box", fontSize: 13, padding: "7px 9px", borderRadius: 3,
  border: `1px solid ${C.silver}`, background: C.paper, color: C.ink, fontFamily: "inherit",
};

export const tagStyle: CSSProperties = {
  ...mono, fontSize: 10, letterSpacing: 0.4, padding: "2px 6px", borderRadius: 2, display: "inline-block",
};
