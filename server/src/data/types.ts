// Contract between the base-store loader (Track store) and the HTTP/scenario
// server (Track server). Implemented by load-base.ts; tests may build it from
// a fixture instead of a store.
import type { ModelInput } from "@ripple/engine";
import type { CountryInfo, ProductInfo, SectorInfo } from "@ripple/shared";

export interface IndustryInfo {
  id: string;
  country: string;
  sector: string;
  /** Sector short name, e.g. "motor vehicles". */
  name: string;
  countryName: string;
  outputUsd: number;
}

export interface BaseData {
  /** Arrays for buildModel(). */
  input: ModelInput;
  industries: IndustryInfo[];
  countries: CountryInfo[];
  sectors: SectorInfo[];
  products: ProductInfo[];
  /** Path of the base store the data came from, relative to the repo root. */
  baseFile: string;
  /** Milliseconds to open the store and read everything (for the run report). */
  loadMs: number;
}

/** Signature implemented by server/src/data/load-base.ts. */
export type LoadBaseData = (storePath: string) => BaseData;
