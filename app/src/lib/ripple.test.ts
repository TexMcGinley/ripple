import { describe, expect, it } from "vitest";
import { buildLargeRippleRounds, industryLabel, LARGE_RIPPLE_PER_STEP, LARGE_RIPPLE_STEPS, shockSourceId } from "./ripple";

const meta = {
  countries: [{ iso3: "TWN", name: "Taiwan", outputUsd: 1, isEconomy: true }],
  sectors: [{ code: "C26", name: "Computer, electronic and optical", shortName: "electronics", exportNoun: "chip" }],
  products: [
    { hs6: "850511", name: "magnets", noun: "magnet", exporter: "CHN", sourceSector: "C25", userSectors: [], exporterTotalUsd: 1, destinations: [] },
  ],
};

describe("ripple names", () => {
  it("labels an industry with its country and short sector name", () => {
    expect(industryLabel(meta, "TWN_C26")).toBe("Taiwan · electronics");
    expect(industryLabel(meta, "XYZ_Q")).toBe("XYZ · Q");
  });

  it("finds the shocked industry of industry and product shocks", () => {
    expect(shockSourceId({ kind: "industry", source: "TWN_C26", cut: 0.4, destinations: "all" }, meta)).toBe("TWN_C26");
    expect(shockSourceId({ kind: "product", product: "850511", exporter: "CHN", cut: 0.7, destinations: "all" }, meta)).toBe("CHN_C25");
  });
});

describe("large neutral ripple", () => {
  it("builds 600 industries over 15 steps with complete chains", () => {
    const rounds = buildLargeRippleRounds("A1_X");
    expect(rounds.length).toBe(LARGE_RIPPLE_STEPS);
    const ids = new Set<string>(["A1_X"]);
    for (const round of rounds) for (const x of round.reached) ids.add(x.id);
    expect(rounds.reduce((sum, round) => sum + round.reached.length, 0)).toBe(LARGE_RIPPLE_STEPS * LARGE_RIPPLE_PER_STEP);
    for (const round of rounds) {
      expect(round.reachedCount).toBeGreaterThanOrEqual(round.reached.length);
      for (const x of round.reached) {
        let at = x;
        for (let guard = 0; at.via !== "A1_X" && guard < 40; guard++) {
          expect(ids.has(at.via), `missing parent ${at.via}`).toBe(true);
          at = rounds.flatMap((r) => r.reached).find((candidate) => candidate.id === at.via) as typeof x;
        }
        expect(at.via).toBe("A1_X");
      }
    }
  });
});
