import { useMemo, type JSX } from "react";
import { FIX_TEXT, compareRowChange, formatUsd, type Comparison } from "@ripple/shared";
import { baseValue, changeOf, deltaValue, fixValue, rowsByChange, type CompareBound } from "../../lib/compare";
import { useProgressiveRows } from "../../lib/useProgressiveRows";

export interface CompareListProps {
  comparison: Comparison;
  bound: CompareBound;
  /** "Fix" or the comparison preset's name, for the value under each bar. */
  fixLabel: string;
  selectedId: string | null;
  onSelect(id: string): void;
}

/**
 * Results list for compare mode, at the chosen end, largest change first. The
 * baseline is an outline bar, the fix a filled bar; the change reads "USD 2.8B
 * less" or "USD 144M more" (run B2.1, C3), so color is never the only signal.
 */
export function CompareList({ comparison, bound, fixLabel, selectedId, onSelect }: CompareListProps): JSX.Element {
  const rows = useMemo(() => rowsByChange(comparison.industries, bound), [comparison.industries, bound]);
  const max = useMemo(() => Math.max(1, ...rows.map((row) => Math.max(baseValue(row, bound), fixValue(row, bound)))), [rows, bound]);
  // Over 1,000 rows: the first ones mount at once, the rest while the browser is idle.
  const shownRows = useProgressiveRows(rows);
  return (
    <div className="compare-list" aria-label="Baseline versus fix by industry">
      {shownRows.map((row) => {
        const selected = row.id === selectedId;
        const change = changeOf(deltaValue(row, bound));
        const base = baseValue(row, bound);
        const fix = fixValue(row, bound);
        return (
          <div
            key={row.id}
            role="button"
            tabIndex={0}
            aria-pressed={selected}
            aria-label={`${row.countryName} ${row.name}, ${compareRowChange(deltaValue(row, bound))}`}
            className={selected ? "compare-row selected" : "compare-row"}
            onClick={() => onSelect(row.id)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onSelect(row.id);
              }
            }}
          >
            <div className="compare-row-head">
              <span>
                {row.countryName} {"\u00B7"} {row.name}
              </span>
              <span className={`compare-change compare-${change}`}>{compareRowChange(deltaValue(row, bound))}</span>
            </div>
            <div className="compare-bars">
              <div className="compare-bar-base" style={{ width: `${Math.min(100, (base / max) * 100)}%` }} />
              <div className={`compare-bar-fix compare-bg-${change}`} style={{ width: `${Math.min(100, (fix / max) * 100)}%` }} />
            </div>
            <div className="compare-values mono">
              <span>
                {FIX_TEXT.baseline.toLowerCase()} {formatUsd(base)}
              </span>
              <span>
                {fixLabel} {formatUsd(fix)}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default CompareList;
