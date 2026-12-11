// Names for the ripple view, built from meta.
import type { Meta, ReachedIndustry, RoundReach, Shock } from "@ripple/shared";
import { splitIndustryId } from "@ripple/shared";

/** "Taiwan · electronics" for "TWN_C26". */
export function industryLabel(meta: Pick<Meta, "countries" | "sectors">, id: string): string {
  const { country, sector } = splitIndustryId(id);
  const countryName = meta.countries.find((c) => c.iso3 === country)?.name ?? country;
  const sectorName = meta.sectors.find((s) => s.code === sector)?.shortName ?? sector;
  return sector ? `${countryName} · ${sectorName}` : id;
}

/** The shocked industry of a shock: the source, or the exporter's industry for a product. */
export function shockSourceId(shock: Shock, meta: Pick<Meta, "products">): string {
  if (shock.kind === "industry") return shock.source;
  const sector = meta.products.find((p) => p.hs6 === shock.product)?.sourceSector ?? "";
  return `${shock.exporter}_${sector}`;
}

/** Steps and industries per step of the large neutral ripple used for performance checks. */
export const LARGE_RIPPLE_STEPS = 15;
export const LARGE_RIPPLE_PER_STEP = 40;

/** How many industries each step hit in the large neutral ripple (the honest count). */
const LARGE_RIPPLE_HITS = [120, 300, 620, 1100, 1700, 2300, 2900, 3300, 3600, 3800, 3900, 4000, 4050, 4080, 4102];

/** Invented country names and codes; never a real result. */
const LARGE_COUNTRIES = [
  { code: "A1", name: "Aland" },
  { code: "B2", name: "Bland" },
  { code: "C3", name: "Cland" },
  { code: "D4", name: "Dland" },
  { code: "E5", name: "Eland" },
  { code: "F6", name: "Fland" },
];

const LARGE_SECTORS = ["parts", "assemblies", "machinery", "vehicles", "electronics"];

/**
 * A large, deterministic, neutral ripple: about 600 industries over 15 steps.
 * Each step's suppliers hang off the step before, so every chain reaches the
 * shock. Used by the mock and the frame-time check; the numbers are invented.
 */
export function buildLargeRippleRounds(
  sourceId: string,
  countries: { code: string; name: string }[] = LARGE_COUNTRIES,
  sectors: string[] = LARGE_SECTORS,
): RoundReach[] {
  const rounds: RoundReach[] = [];
  let previous: string[] = [];
  let lowSoFar = 0;
  let industriesHit = 0;
  for (let step = 1; step <= LARGE_RIPPLE_STEPS; step++) {
    const reached: ReachedIndustry[] = [];
    const base = 1.6e9 / Math.pow(step, 1.35);
    for (let k = 0; k < LARGE_RIPPLE_PER_STEP; k++) {
      const country = countries[(step + k) % countries.length] ?? LARGE_COUNTRIES[0]!;
      const sector = sectors[(k + step) % sectors.length] ?? LARGE_SECTORS[0]!;
      const id = `${country.code}_S${step}x${String(k).padStart(2, "0")}`;
      const via = step === 1 ? sourceId : previous[(k * 7) % Math.max(1, previous.length)] ?? sourceId;
      const usdLow = Math.max(1000, base * (1 + (k % 9) / 10));
      reached.push({
        id,
        name: `${sector} ${step}.${k}`,
        countryName: country.name,
        usdLow,
        usdHigh: usdLow * 2.1,
        via,
        lossLowUsd: usdLow,
        lossHighUsd: usdLow * 2.1,
        lossLowPct: 0.083,
        lossHighPct: 0.175,
        firstShortDay: 2 + step * 2 + (k % 5),
      });
    }
    previous = reached.map((x) => x.id);
    const added = reached.reduce((sum, x) => sum + x.usdLow, 0);
    lowSoFar += added;
    industriesHit = Math.max(industriesHit, LARGE_RIPPLE_HITS[step - 1] ?? industriesHit + LARGE_RIPPLE_PER_STEP);
    rounds.push({
      n: step,
      reachedCount: Math.max(reached.length, LARGE_RIPPLE_HITS[step - 1] ?? reached.length),
      addedLowUsd: added,
      industriesHit,
      lowSoFarUsd: lowSoFar,
      untracedLowUsd: 0,
      reached,
    });
  }
  return rounds;
}
