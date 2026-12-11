// Country pickers: real countries first (A to Z), then the ICIO regions that
// group smaller countries, in their own group. One helper for every picker.

export interface CountryLike {
  code: string;
  name: string;
  /** False for an ICIO region that groups smaller countries. */
  isEconomy: boolean;
}

export interface CountryGroups<T extends CountryLike> {
  countries: T[];
  regions: T[];
}

/** "Rest of the world" closes the regions list. */
const LAST_REGION = "ROW";

function byName(a: CountryLike, b: CountryLike): number {
  return a.name.localeCompare(b.name, "en");
}

/**
 * Split a list into countries and regions. Each group is sorted by `compare`
 * (A to Z by default); "Rest of the world" is always the last region.
 */
export function groupCountries<T extends CountryLike>(
  list: readonly T[],
  compare: (a: T, b: T) => number = byName,
): CountryGroups<T> {
  const countries = list.filter((entry) => entry.isEconomy).sort(compare);
  const regions = list
    .filter((entry) => !entry.isEconomy)
    .sort((a, b) => Number(a.code === LAST_REGION) - Number(b.code === LAST_REGION) || compare(a, b));
  return { countries, regions };
}
