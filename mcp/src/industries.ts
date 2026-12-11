// Finding industry ids from words, for find_industry. An industry is a
// country (ICIO area) times a sector, with the id "<ISO3>_<sector code>".
import type { CountryInfo, Meta, SectorInfo } from "@ripple/shared";

export interface IndustryMatch {
  id: string;
  /** "Germany motor vehicles", as the app names it. */
  name: string;
  country: string;
  countryName: string;
  sector: string;
  sectorName: string;
}

const STOP_WORDS = new Set(["the", "of", "and", "in", "a", "an", "for", "s", "industry", "industries", "sector", "makers", "maker"]);

function words(text: string): string[] {
  return text
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((word) => word && !STOP_WORDS.has(word));
}

/** True when some word of `field` starts with `token` (so "pharmaceutical" finds "pharmaceuticals"). */
function hasWordStart(field: string[], token: string): boolean {
  return field.some((word) => word.startsWith(token));
}

/** A country by ISO3 code or name: exact first, then the start of the name, then any part of it. */
export function resolveCountry(countries: CountryInfo[], query: string): CountryInfo | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  return (
    countries.find((c) => c.iso3.toLowerCase() === q) ??
    countries.find((c) => c.name.toLowerCase() === q) ??
    countries.find((c) => c.name.toLowerCase().startsWith(q)) ??
    countries.find((c) => c.name.toLowerCase().includes(q)) ??
    null
  );
}

/** How well a sector's names fit the tokens; -1 when a token fits nowhere. */
function score(tokens: string[], sector: SectorInfo, country: CountryInfo): number {
  const short = words(sector.shortName);
  const noun = words(sector.exportNoun);
  const long = words(sector.name);
  const place = words(country.name);
  const codes = [sector.code.toLowerCase(), country.iso3.toLowerCase(), `${country.iso3}_${sector.code}`.toLowerCase()];
  let total = 0;
  for (const token of tokens) {
    if (hasWordStart(short, token)) total += 3;
    else if (hasWordStart(noun, token)) total += 2;
    else if (hasWordStart(long, token)) total += 1;
    else if (hasWordStart(place, token) || codes.includes(token)) total += 1;
    else return -1;
  }
  // The whole query is the sector's short name ("motor vehicles").
  const sectorTokens = tokens.filter((token) => !hasWordStart(place, token));
  if (sectorTokens.length > 0 && sectorTokens.join(" ") === short.join(" ")) total += 5;
  return total;
}

/** Industries whose names fit the query, best first, at most `limit`. */
export function findIndustries(meta: Pick<Meta, "sectors" | "countries">, query: string, country?: CountryInfo | null, limit = 10): IndustryMatch[] {
  const tokens = words(query);
  if (tokens.length === 0) return [];
  const countries = country ? [country] : meta.countries;
  const scored: { match: IndustryMatch; score: number; output: number }[] = [];
  for (const c of countries) {
    for (const s of meta.sectors) {
      const value = score(tokens, s, c);
      if (value <= 0) continue;
      scored.push({
        score: value,
        output: c.outputUsd,
        match: {
          id: `${c.iso3}_${s.code}`,
          name: `${c.name} ${s.shortName}`,
          country: c.iso3,
          countryName: c.name,
          sector: s.code,
          sectorName: s.name,
        },
      });
    }
  }
  scored.sort((a, b) => b.score - a.score || b.output - a.output || a.match.id.localeCompare(b.match.id));
  return scored.slice(0, limit).map((entry) => entry.match);
}
