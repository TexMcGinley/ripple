import { describe, expect, it } from "vitest";
import { MICRO_STATES } from "./WorldMap";

describe("MICRO_STATES", () => {
  it("lists Singapore and Hong Kong as dots at their capitals", () => {
    expect(MICRO_STATES.map((s) => s.iso3).sort()).toEqual(["HKG", "SGP"]);
    for (const s of MICRO_STATES) {
      expect(s.lon).toBeGreaterThan(100);
      expect(s.lat).toBeGreaterThan(0);
    }
  });
});
