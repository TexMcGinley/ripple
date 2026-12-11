// Validation for number boxes. The box keeps the text the user typed; this
// only decides, on blur or Enter, whether the text is a value to keep.
// An empty or broken box never turns into 0.

export interface NumberRules {
  min?: number;
  max?: number;
  /** True for whole numbers only (days, percent steps). */
  integer?: boolean;
  /** Word used in the whole-number error, e.g. "days". */
  unit?: string;
}

export type DraftResult = { ok: true; value: number } | { ok: false; error: string };

/** Formats a value for the box: no float noise, no trailing ".0". */
export function formatDraft(value: number, digits = 1): string {
  if (!Number.isFinite(value)) return "";
  const rounded = Number(value.toFixed(digits));
  return String(rounded);
}

export function parseNumberDraft(text: string, rules: NumberRules = {}): DraftResult {
  const trimmed = text.trim().replace(/,/g, "");
  if (trimmed === "") return { ok: false, error: "Enter a number." };
  // Number("1e3") and Number("0x10") are numbers too; only plain decimals count here.
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(trimmed)) return { ok: false, error: "Enter a number." };
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return { ok: false, error: "Enter a number." };
  if (rules.integer && !Number.isInteger(value)) {
    return { ok: false, error: rules.unit ? `Use whole ${rules.unit}.` : "Use a whole number." };
  }
  if (rules.min !== undefined && value < rules.min) return { ok: false, error: `Use at least ${rules.min}.` };
  if (rules.max !== undefined && value > rules.max) return { ok: false, error: `Use at most ${rules.max}.` };
  return { ok: true, value };
}
