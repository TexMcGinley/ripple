import { formatShare, orderSplitParts, type OrderSplit } from "@ripple/shared";

const ORDER_COLORS = ["var(--cobalt)", "var(--cobalt-2)", "var(--cobalt-3)", "var(--silver)"];

export interface OrderSplitBarProps {
  split: OrderSplit;
  /** "bar" for headline and detail, "strip" for a results row. */
  variant?: "bar" | "strip";
  legend?: boolean;
  /** A line at the right end of the legend row: the knock-on two or more steps away (run C3). */
  note?: string;
}

/** The legend under the bar: one row, left to right (run B5), each label with a dot in its segment's color (run B4, G1). */
function OrderLegend({ parts, note }: { parts: { label: string; share: number }[]; note?: string }) {
  return (
    <div className="order-legend">
      {parts.map((part, index) => (
        <span key={part.label} className="order-legend-item">
          <span className="order-dot" style={{ background: ORDER_COLORS[index] ?? "var(--silver)" }} aria-hidden="true" />
          {part.label} <span className="mono">{formatShare(part.share)}</span>
        </span>
      ))}
      {note ? (
        <span className="order-legend-note mono" data-testid="further-steps">
          {note}
        </span>
      ) : null}
    </div>
  );
}

export function OrderSplitBar({ split, variant = "bar", legend = true, note }: OrderSplitBarProps) {
  const parts = orderSplitParts(split);
  const className = variant === "strip" ? "order-strip" : "order-bar";
  return (
    <div>
      <div className={className} aria-hidden="true">
        {parts.map((part, index) => (
          <span
            key={part.label}
            style={{
              width: `${part.share * 100}%`,
              background: ORDER_COLORS[index] ?? "var(--silver)",
            }}
            title={`${part.label} ${formatShare(part.share)}`}
          />
        ))}
      </div>
      {legend && variant !== "strip" ? <OrderLegend parts={parts} note={note} /> : null}
    </div>
  );
}
