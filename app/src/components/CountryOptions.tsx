// The <option> list of every country picker: countries first, then the ICIO
// regions that group smaller countries, under their own heading.
import type { JSX } from "react";
import { COUNTRY_PICKER_TEXT, groupCountries, type CountryLike } from "@ripple/shared";

export interface CountryOptionsProps<T extends CountryLike> {
  list: readonly T[];
  /** Order inside each group; A to Z by default. */
  compare?: (a: T, b: T) => number;
  /** Option text; the name by default. */
  label?: (entry: T) => string;
}

export function CountryOptions<T extends CountryLike>({ list, compare, label }: CountryOptionsProps<T>): JSX.Element {
  const { countries, regions } = groupCountries(list, compare);
  const text = label ?? ((entry: T) => entry.name);
  return (
    <>
      {countries.map((entry) => (
        <option key={entry.code} value={entry.code}>
          {text(entry)}
        </option>
      ))}
      {regions.length > 0 ? (
        <optgroup label={COUNTRY_PICKER_TEXT.regions}>
          {regions.map((entry) => (
            <option key={entry.code} value={entry.code}>
              {text(entry)}
            </option>
          ))}
        </optgroup>
      ) : null}
    </>
  );
}

/** Meta countries as picker entries. */
export function metaCountryList(countries: readonly { iso3: string; name: string; isEconomy: boolean }[]): CountryLike[] {
  return countries.map((country) => ({ code: country.iso3, name: country.name, isEconomy: country.isEconomy }));
}
