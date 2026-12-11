// A number box that keeps what the user types. The value is checked on blur
// or Enter (parseNumberDraft); a bad value shows a short error and is not
// written, so clearing the box never turns it into 0.
import { useEffect, useRef, useState, type CSSProperties, type JSX } from "react";
import { formatDraft, parseNumberDraft, type NumberRules } from "../lib/numberDraft";

export interface NumberFieldProps {
  value: number;
  onCommit(value: number): void;
  rules?: NumberRules;
  ariaLabel: string;
  style?: CSSProperties;
  /** Decimals shown when the box is filled from the value. */
  digits?: number;
  /** Called when the box turns invalid or valid again, so a form can block its Run button. */
  onInvalidChange?(invalid: boolean): void;
}

export function NumberField({
  value,
  onCommit,
  rules = {},
  ariaLabel,
  style,
  digits = 1,
  onInvalidChange,
}: NumberFieldProps): JSX.Element {
  const [text, setText] = useState(() => formatDraft(value, digits));
  const [error, setError] = useState<string | null>(null);
  const focused = useRef(false);

  // Follow outside changes (a slider, a reset) while the user is not typing.
  useEffect(() => {
    if (focused.current) return;
    setText(formatDraft(value, digits));
    setError(null);
  }, [value, digits]);

  const setInvalid = (next: string | null): void => {
    if ((next === null) !== (error === null)) onInvalidChange?.(next !== null);
    setError(next);
  };

  const commit = (): void => {
    const result = parseNumberDraft(text, rules);
    if (!result.ok) {
      setInvalid(result.error);
      return;
    }
    setInvalid(null);
    setText(formatDraft(result.value, digits));
    if (result.value !== value) onCommit(result.value);
  };

  const integer = rules.integer === true;
  return (
    <span className="number-field">
      <input
        type="text"
        inputMode={integer ? "numeric" : "decimal"}
        aria-label={ariaLabel}
        aria-invalid={error !== null}
        value={text}
        style={style}
        onFocus={() => {
          focused.current = true;
        }}
        onChange={(event) => {
          setText(event.target.value);
          if (error !== null) setInvalid(null);
        }}
        onBlur={() => {
          focused.current = false;
          commit();
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          }
        }}
      />
      {error ? (
        <span className="number-field-error" role="alert">
          {error}
        </span>
      ) : null}
    </span>
  );
}
