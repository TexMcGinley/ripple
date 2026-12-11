import { useState, type JSX } from "react";
import { COMPARE_TABLE_TEXT, FIX_TEXT, compareExpandLabel, compareRowChange, formatUsd, type Comparison } from "@ripple/shared";
import { changeOf, groupedTable, type CompareBound, type MultiRow } from "../../lib/compare";

export interface CompareTableProps {
  /** One comparison per fix (and the comparison preset), all against the same baseline. */
  comparisons: Comparison[];
  labels: string[];
  bound: CompareBound;
  sentence: string;
  onExportCsv(): void;
}

interface RowProps {
  row: MultiRow;
  columns: number;
  kind: "world" | "country" | "industry";
  /** Country rows with industries: open or closed, and the toggle. */
  open?: boolean;
  onToggle?(): void;
}

/** One table row: name, baseline, then value and change per comparison ("USD 5.8B worse", run B4, C). */
function Row({ row, columns, kind, open, onToggle }: RowProps): JSX.Element {
  const className = kind === "world" ? "compare-table-world" : kind === "industry" ? "compare-table-industry" : undefined;
  return (
    <tr className={className}>
      <td className="compare-table-name">
        {kind === "country" ? (
          onToggle ? (
            <button
              type="button"
              className="compare-expand"
              aria-expanded={open}
              aria-label={compareExpandLabel(row.label, open === true)}
              title={compareExpandLabel(row.label, open === true)}
              onClick={onToggle}
              data-testid={`compare-expand-${row.id}`}
            >
              <span className="compare-chevron" aria-hidden="true">
                {open ? "▾" : "▸"}
              </span>
              {row.label}
            </button>
          ) : (
            <span className="compare-expand-none">{row.label}</span>
          )
        ) : (
          row.label
        )}
      </td>
      <td className="num">{formatUsd(row.base)}</td>
      {Array.from({ length: columns }, (_, index) => {
        const cell = row.values[index];
        if (!cell) {
          return [
            <td key={`v${index}`} className="num group-start">
              –
            </td>,
            <td key={`d${index}`} className="num" />,
          ];
        }
        return [
          <td key={`v${index}`} className="num group-start">
            {formatUsd(cell.value)}
          </td>,
          <td key={`d${index}`} className={`num compare-${changeOf(cell.delta)}`}>
            {compareRowChange(cell.delta)}
          </td>,
        ];
      })}
    </tr>
  );
}

/**
 * The drawer table in Compare (run B4, G4): the world row pinned at the top,
 * then one row per country by the size of its change at the chosen end, each
 * opening to its industries (closed at first). One column group per fix or
 * comparison (value and change). Export CSV stays the flat table.
 */
export function CompareTable({ comparisons, labels, bound, sentence, onExportCsv }: CompareTableProps): JSX.Element {
  const table = groupedTable(comparisons, bound);
  const columns = comparisons.length;
  const end = bound === "low" ? FIX_TEXT.low : FIX_TEXT.high;
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <div className="compare-table" data-tour="compare-table">
      <div className="compare-table-head">
        <p>{sentence}</p>
        <button type="button" className="secondary-button" onClick={onExportCsv}>
          {COMPARE_TABLE_TEXT.exportCsv}
        </button>
      </div>
      <div className="compare-table-scroll">
        <table>
          <thead>
            <tr>
              <th />
              <th className="num">{FIX_TEXT.baseline}</th>
              {labels.map((label) => (
                <th key={label} colSpan={2} className="num group-start">
                  {label}
                </th>
              ))}
            </tr>
            <tr className="compare-table-sub">
              <th>{end}</th>
              <th className="num">{COMPARE_TABLE_TEXT.usd}</th>
              {labels.map((label) => [
                <th key={`${label}-v`} className="num group-start">
                  {COMPARE_TABLE_TEXT.usd}
                </th>,
                <th key={`${label}-d`} className="num">
                  {COMPARE_TABLE_TEXT.change}
                </th>,
              ])}
            </tr>
          </thead>
          <tbody>
            {table.world.map((row) => (
              <Row key={row.id} row={row} columns={columns} kind="world" />
            ))}
            {table.countries.map(({ row, industries }) => {
              const isOpen = open.has(row.id);
              return [
                <Row
                  key={row.id}
                  row={row}
                  columns={columns}
                  kind="country"
                  open={isOpen}
                  onToggle={industries.length > 0 ? () => toggle(row.id) : undefined}
                />,
                ...(isOpen ? industries.map((industry) => <Row key={industry.id} row={industry} columns={columns} kind="industry" />) : []),
              ];
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default CompareTable;
