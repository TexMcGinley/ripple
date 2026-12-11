import { useEffect, useRef, type JSX } from "react";
import { SHOCK_SUGGESTIONS, SMALL_RIPPLE_TEXT, smallRippleBody } from "@ripple/shared";

export interface SmallRippleDialogProps {
  /** "Rest of Eastern Asia electronics". */
  industry: string;
  abroadUsd: number;
  /** Readable name of an industry id, for the suggestions. */
  labelOf(id: string): string;
  onSuggestion(id: string): void;
  onPickAnother(): void;
  onRunAnyway(): void;
}

/**
 * Shown once per browser when the chosen industry sells nothing or under USD
 * 100M a year to industries abroad: the ripple will be small, and that is the
 * result, not a bug.
 */
export function SmallRippleDialog({ industry, abroadUsd, labelOf, onSuggestion, onPickAnother, onRunAnyway }: SmallRippleDialogProps): JSX.Element {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    first.current?.focus();
  }, []);
  return (
    <div
      className="dialog-backdrop small-ripple-backdrop"
      // Clicks stay here: the dialog can sit inside the Scenario settings sheet, which closes on a backdrop click.
      onClick={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.target === event.currentTarget && onPickAnother()}
    >
      <div
        className="dialog small-ripple"
        role="dialog"
        aria-modal="true"
        aria-labelledby="small-ripple-title"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            onPickAnother();
          }
        }}
        data-testid="small-ripple"
      >
        <h2 id="small-ripple-title" className="dialog-title">
          {SMALL_RIPPLE_TEXT.title}
        </h2>
        <p className="dialog-body">{smallRippleBody(industry, abroadUsd)}</p>
        <p className="dialog-body small-ripple-instead">{SMALL_RIPPLE_TEXT.instead}</p>
        <div className="small-ripple-suggestions">
          {SHOCK_SUGGESTIONS.map((id, index) => (
            <button key={id} ref={index === 0 ? first : undefined} type="button" className="wizard-chip" onClick={() => onSuggestion(id)}>
              {labelOf(id)}
            </button>
          ))}
        </div>
        <div className="dialog-actions">
          <button type="button" className="secondary-button" onClick={onPickAnother}>
            {SMALL_RIPPLE_TEXT.pickAnother}
          </button>
          <button type="button" className="primary-button" onClick={onRunAnyway}>
            {SMALL_RIPPLE_TEXT.runAnyway}
          </button>
        </div>
      </div>
    </div>
  );
}
