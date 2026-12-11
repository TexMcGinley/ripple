export interface LayoutMap {
  [panelId: string]: number;
}

/**
 * Parse a stored layout value. Returns null for anything that is not a map of
 * finite panel percentages in 0..100, so a corrupt value falls back cleanly.
 */
export function parseLayout(raw: string | null): LayoutMap | null {
  if (raw === null || raw === "") return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const out: LayoutMap = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry === "number" && Number.isFinite(entry) && entry >= 0 && entry <= 100) {
      out[key] = entry;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** Read a layout from localStorage, swallowing storage and parse errors. */
export function loadLayout(key: string): LayoutMap | undefined {
  try {
    return parseLayout(window.localStorage.getItem(key)) ?? undefined;
  } catch {
    return undefined;
  }
}

/** Persist a layout to localStorage, swallowing quota and privacy errors. */
export function saveLayout(key: string, layout: LayoutMap): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(layout));
  } catch {
    // Storage can be unavailable (private mode, disabled). Panels still work.
  }
}
/** Drawer height limits, as a percentage of the workspace column. */
export const DRAWER_MIN_PCT = 20;
// 90% of the column below the top bar is about 85% of the window (spec A6).
export const DRAWER_MAX_PCT = 90;
export const DRAWER_DEFAULT_PCT = 40;

/** A stored drawer height, clamped to the limits; the default when missing or broken. */
export function parseDrawerHeight(raw: string | null): number {
  const value = raw === null || raw.trim() === "" ? Number.NaN : Number(raw);
  if (!Number.isFinite(value)) return DRAWER_DEFAULT_PCT;
  return Math.min(DRAWER_MAX_PCT, Math.max(DRAWER_MIN_PCT, value));
}

/** The "full height" button toggles between the tallest drawer and the default. */
export function nextDrawerHeight(current: number): number {
  return current >= DRAWER_MAX_PCT - 2 ? DRAWER_DEFAULT_PCT : DRAWER_MAX_PCT;
}

const DRAWER_KEY = "ripple.drawer.height";

export function loadDrawerHeight(): number {
  try {
    return parseDrawerHeight(window.localStorage.getItem(DRAWER_KEY));
  } catch {
    return DRAWER_DEFAULT_PCT;
  }
}

export function saveDrawerHeight(pct: number): void {
  try {
    window.localStorage.setItem(DRAWER_KEY, String(Math.round(pct * 10) / 10));
  } catch {
    // Storage can be unavailable; the drawer still opens at the default height.
  }
}

const SUMMARY_KEY = "ripple.summaryHidden";

/** Whether the headline summary is hidden in this browser; false when unknown. */
export function loadSummaryHidden(): boolean {
  try {
    return window.localStorage.getItem(SUMMARY_KEY) === "1";
  } catch {
    return false;
  }
}

/** Remember the headline choice in this browser, swallowing storage errors. */
export function saveSummaryHidden(hidden: boolean): void {
  try {
    window.localStorage.setItem(SUMMARY_KEY, hidden ? "1" : "0");
  } catch {
    // Storage can be unavailable (private mode, disabled). The button still works.
  }
}
