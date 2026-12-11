// A reusable tooltip for technical terms (spec A4): a dotted underline (or a
// small info mark) on the label, and a short popup on hover and on keyboard
// focus. The popup is fixed to the viewport, so scrolling panels never clip it.
import { useId, useRef, useState, type JSX, type ReactNode } from "react";

export interface TermProps {
  /** The explanation shown in the popup. */
  tip: string;
  children: ReactNode;
  /** "underline" (default) dots the label; "info" adds a small (i) after it. */
  mark?: "underline" | "info";
}

const TIP_WIDTH = 280;

export function Term({ tip, children, mark = "underline" }: TermProps): JSX.Element {
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState<{ left: number; top: number; below: boolean } | null>(null);

  const show = (): void => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - TIP_WIDTH - 8));
    // Below the label when there is no room above it.
    const below = rect.top < 90;
    setAt({ left, top: below ? rect.bottom + 6 : rect.top - 6, below });
  };
  const hide = (): void => setAt(null);

  return (
    <span
      ref={ref}
      className={mark === "info" ? "term term-info" : "term"}
      tabIndex={0}
      aria-describedby={id}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onKeyDown={(event) => {
        if (event.key === "Escape") hide();
      }}
    >
      <span className="term-label">{children}</span>
      {mark === "info" ? (
        <span className="term-mark" aria-hidden="true">
          i
        </span>
      ) : null}
      <span
        role="tooltip"
        id={id}
        className="term-tip"
        style={
          at
            ? { display: "block", left: at.left, top: at.top, transform: at.below ? "none" : "translateY(-100%)" }
            : undefined
        }
      >
        {tip}
      </span>
    </span>
  );
}
