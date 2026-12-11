// Long lists (the results list, the compare list: over 1,000 rows, each with
// its bars) mount their first rows at once and the rest in small parts when
// the browser is idle. Mounting every row in one go blocked the page for
// 200 to 300 ms whenever the list opened or was sorted again (run C4, F).
import { useEffect, useState } from "react";

/** Rows mounted at once: more than a tall window shows. */
export const FIRST_ROWS = 60;
/** Rows added each time the browser is idle. */
export const ROW_CHUNK = 150;

type IdleWindow = Window & {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
  cancelIdleCallback?: (id: number) => void;
};

/**
 * The part of `rows` to render now. A new `rows` array (a new sort, filter or
 * search) starts again from FIRST_ROWS, so pass a memoized array.
 */
export function useProgressiveRows<T>(rows: T[]): T[] {
  const [state, setState] = useState({ rows, limit: FIRST_ROWS });
  const limit = state.rows === rows ? state.limit : FIRST_ROWS;
  useEffect(() => {
    if (state.rows !== rows) {
      setState({ rows, limit: FIRST_ROWS });
      return undefined;
    }
    if (limit >= rows.length) return undefined;
    const grow = (): void => setState((prev) => (prev.rows === rows ? { rows, limit: prev.limit + ROW_CHUNK } : prev));
    const idle = window as IdleWindow;
    if (idle.requestIdleCallback && idle.cancelIdleCallback) {
      const id = idle.requestIdleCallback(grow, { timeout: 250 });
      return () => idle.cancelIdleCallback?.(id);
    }
    const id = window.setTimeout(grow, 16);
    return () => window.clearTimeout(id);
  }, [rows, limit, state.rows]);
  return limit >= rows.length ? rows : rows.slice(0, limit);
}
