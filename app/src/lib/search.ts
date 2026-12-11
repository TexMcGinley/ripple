import type { HitRow } from "@ripple/shared";

/** Higher means a better match; 0 means the row does not match. */
function matchScore(hit: HitRow, query: string): number {
  const name = hit.name.toLowerCase();
  const country = hit.countryName.toLowerCase();
  const code = hit.industryId.toLowerCase();
  if (code === query || name === query) return 5;
  if (name.startsWith(query)) return 4;
  if (country.startsWith(query) || code.startsWith(query)) return 3;
  if (name.includes(query)) return 2;
  if (country.includes(query) || code.includes(query) || hit.sector.toLowerCase().includes(query)) return 1;
  return 0;
}

/**
 * Industries matching a free-text query by name, country, code or sector.
 * Case-insensitive. Words are matched one by one and every word must match
 * somewhere, so "germany motor" finds Germany, motor vehicles. Better matches
 * come first, then larger losses. An empty query matches nothing, so the field
 * shows no list until the user types.
 */
export function searchIndustries(hits: HitRow[], query: string, limit = 8): HitRow[] {
  const text = query.trim().toLowerCase();
  if (text === "") return [];
  const words = text.split(/\s+/);
  return hits
    .map((hit) => {
      // The whole phrase is tried first so "motor vehicles" keeps its old rank.
      const whole = matchScore(hit, text);
      if (whole > 0) return { hit, score: whole * 10 };
      const scores = words.map((word) => matchScore(hit, word));
      return { hit, score: scores.every((score) => score > 0) ? Math.min(...scores) + scores.length : 0 };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || b.hit.lossLowUsd - a.hit.lossLowUsd)
    .slice(0, limit)
    .map((entry) => entry.hit);
}
