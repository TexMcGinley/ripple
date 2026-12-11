// Small flags kept in browser storage. Every read and write is wrapped in
// try/catch: storage can be missing or blocked (private mode, disabled), and
// the app must still work then (it just forgets).

/** The intro was shown in this browser. */
export const INTRO_SEEN_KEY = "ripple.introSeen";
/** The small-ripple dialog was shown in this browser. */
export const SMALL_RIPPLE_SEEN_KEY = "ripple.smallRippleSeen";

export function readFlag(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

export function writeFlag(key: string): void {
  try {
    window.localStorage.setItem(key, "1");
  } catch {
    // Storage is unavailable; the flag is simply not remembered.
  }
}
