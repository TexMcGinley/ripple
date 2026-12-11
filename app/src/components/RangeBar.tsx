import type { CSSProperties, ReactNode } from "react";

export interface RangeBarProps {
  /** Low-end value used for the bar scale (a percentage or USD). */
  low: number;
  /** High-end value used for the bar scale. */
  high: number;
  /** Scale maximum shared by every bar in a list. */
  max: number;
  lowLabel: string;
  highLabel: string;
  size?: "row" | "large";
  lowNote?: ReactNode;
  highNote?: ReactNode;
  /** When both ends are the same, the reason from the shared helper. */
  equalReason?: string;
  /** Previous high end (same scale as low/high), marked with a tick. */
  oldHigh?: number;
  oldHighLabel?: string;
}

function clamp(value: number): number {
  return Math.min(100, Math.max(0, value));
}

/**
 * A range bar: solid cobalt up to the low end, hatched cobalt to the high end,
 * with mono values at both ends. Equal ends show "same" plus the reason.
 */
export function RangeBar({
  low,
  high,
  max,
  lowLabel,
  highLabel,
  size = "row",
  lowNote,
  highNote,
  equalReason,
  oldHigh,
  oldHighLabel,
}: RangeBarProps) {
  const scale = Math.max(max, low, high, Number.EPSILON);
  const lowPct = clamp((low / scale) * 100);
  const highPct = clamp((high / scale) * 100);
  const oldPct = oldHigh === undefined ? null : clamp((oldHigh / scale) * 100);
  const equalScale = Math.max(Math.abs(low), Math.abs(high), Number.EPSILON);
  const equal = Math.abs(high - low) <= equalScale * 1e-4;
  const className = size === "large" ? "rangebar large" : "rangebar";
  const oldMarker =
    oldPct === null ? null : (
      <div className="rangebar-old" style={{ left: `${oldPct}%` }} title={oldHighLabel} />
    );

  if (equal) {
    const reason = equalReason?.replace(/^same:\s*/i, "") ?? "";
    return (
      <div className={className}>
        <div className="rangebar-track" aria-hidden="true">
          <div className="rangebar-solid" style={{ width: `${lowPct}%` }} />
          {oldMarker}
        </div>
        <div className="rangebar-same">
          <span className="same-word">same</span>
          {reason ? <span className="same-reason">{reason}</span> : null}
        </div>
      </div>
    );
  }

  const solidStyle: CSSProperties = { width: `${lowPct}%` };
  const hatchStyle: CSSProperties = {
    left: `${lowPct}%`,
    width: `${Math.max(highPct - lowPct, 0)}%`,
  };

  const labels = (
    <div className={size === "large" ? "rangebar-labels large" : "rangebar-labels"}>
      <span className="mono">{lowLabel}</span>
      <span className="mono">{highLabel}</span>
    </div>
  );
  const track = (
    <div className="rangebar-track" aria-hidden="true">
      <div className="rangebar-solid" style={solidStyle} />
      <div className="rangebar-hatch" style={hatchStyle} />
      {oldMarker}
    </div>
  );

  // Rows read bar first, then numbers, like S1. The large detail bar puts the
  // percentage labels above the bar.
  return (
    <div className={className} role="img" aria-label={`${lowLabel} to ${highLabel}`}>
      {size === "row" ? (
        <>
          {track}
          {labels}
        </>
      ) : (
        <>
          {labels}
          {track}
        </>
      )}
      {lowNote || highNote ? (
        <div className="rangebar-notes">
          <span>{lowNote}</span>
          <span>{highNote}</span>
        </div>
      ) : null}
    </div>
  );
}