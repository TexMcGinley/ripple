// Display helpers for the Cypher drawer. They never change the query that is
// copied or sent to the server; they only prepare text for the screen.

const CLAUSES = ["ORDER BY", "MATCH", "WHERE", "WITH", "RETURN"] as const;

function isWordBoundary(character: string | undefined): boolean {
  return character === undefined || !/[A-Za-z0-9_]/.test(character);
}

/**
 * Break before the top-level Cypher clauses and trim the outer whitespace.
 * Parentheses, brackets, braces and quoted strings are tracked so an inner
 * WHERE (as in all(x IN r WHERE x.display)) stays on its own line.
 */
export function formatCypherForDisplay(query: string): string {
  const source = query.trim();
  let out = "";
  let depth = 0;
  let quote: string | null = null;

  for (let index = 0; index < source.length; index += 1) {
    const character = source.charAt(index);

    if (quote !== null) {
      out += character;
      if (character === "\\") {
        const next = source.charAt(index + 1);
        if (next !== "") {
          out += next;
          index += 1;
        }
      } else if (character === quote) {
        quote = null;
      }
      continue;
    }

    if (character === '"' || character === "'" || character === "`") {
      quote = character;
      out += character;
      continue;
    }
    if (character === "(" || character === "[" || character === "{") depth += 1;
    else if (character === ")" || character === "]" || character === "}") depth = Math.max(0, depth - 1);

    const atClauseStart =
      depth === 0 && (index === 0 || /\s/.test(source.charAt(index - 1)));
    if (atClauseStart) {
      const rest = source.slice(index);
      const clause = CLAUSES.find(
        (candidate) => rest.startsWith(candidate) && isWordBoundary(rest.charAt(candidate.length)),
      );
      if (clause) {
        if (out.length > 0) out = `${out.replace(/\s+$/, "")}\n`;
        out += clause;
        index += clause.length - 1;
        continue;
      }
    }

    out += character;
  }

  return out;
}

const NUMBER_FORMAT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

function rawText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  try {
    return JSON.stringify(value) ?? "";
  } catch {
    return String(value);
  }
}

export interface CypherCell {
  text: string;
  /** Raw value for the title tooltip. */
  title: string;
}

/**
 * Format one result cell. Numbers get thousands separators and at most two
 * decimals; a list whose elements are all strings joins with " > " (path ids).
 * Other values fall back to their JSON text.
 */
export function formatCypherCell(value: unknown): CypherCell {
  if (value === null || value === undefined) return { text: "", title: "" };
  if (typeof value === "number") {
    return { text: NUMBER_FORMAT.format(value), title: String(value) };
  }
  if (Array.isArray(value) && value.every((entry) => typeof entry === "string")) {
    return { text: value.join(" > "), title: rawText(value) };
  }
  if (typeof value === "object") {
    const raw = rawText(value);
    return { text: raw, title: raw };
  }
  const text = String(value);
  return { text, title: text };
}
/** A query's kind, for the one plain line above it (run B3, F5). */
export type CypherKind = "upstream" | "routes" | "sample" | "own";

/**
 * What a query asks, from its shape: the detail panel's trace upstream (an
 * industry's suppliers along SUPPLIES and SHOCK_LINK), its route query
 * (SHOCK_LINK then up to two SUPPLIES links), the tab's sample, or the
 * user's own edit.
 */
export function cypherKind(query: string, shownQuery: string | null, sampleQuery: string): CypherKind {
  if (shownQuery === null || query.trim() !== shownQuery.trim()) return query.trim() === sampleQuery.trim() ? "sample" : "own";
  if (/\[\w*:SUPPLIES\|SHOCK_LINK\]->\(\w*:Industry \{id: \$target\}\)/.test(query)) return "upstream";
  if (/SUPPLIES\*0\.\.2/.test(query) && /SHOCK_LINK/.test(query)) return "routes";
  return "own";
}

/**
 * The industry a result's first row names: an "id" column (trace upstream),
 * or the supplier just before the end of a "chain" column (routes).
 */
export function topIndustryOf(rows: Record<string, unknown>[]): string | null {
  const first = rows[0];
  if (!first) return null;
  if (typeof first.id === "string") return first.id;
  const chain = first.chain;
  if (Array.isArray(chain) && chain.length >= 2 && typeof chain[chain.length - 2] === "string") return chain[chain.length - 2] as string;
  return null;
}
