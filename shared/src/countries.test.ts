import { describe, expect, it } from "vitest";
import { groupCountries } from "./countries.js";
import { REGION_NAMES, regionDisplayName } from "./text.js";

describe("regionDisplayName", () => {
  it("uses the plain name for every known region", () => {
    expect(regionDisplayName("S2_X", "Eastern Asia unspecified")).toBe("Rest of Eastern Asia");
    expect(regionDisplayName("A9_X", "Latin America and the Caribbean unspecified")).toBe("Rest of Latin America and the Caribbean");
    expect(regionDisplayName("ROW", "Rest of the world")).toBe("Rest of the world");
    expect(Object.values(REGION_NAMES).every((name) => name.startsWith("Rest of "))).toBe(true);
  });

  it("falls back to a rule for an unknown region", () => {
    expect(regionDisplayName("Z1_X", "Middle Aland unspecified")).toBe("Rest of Middle Aland");
    expect(regionDisplayName("Z2_O", "Other Bland")).toBe("Rest of Bland");
    expect(regionDisplayName("Z3", "Cland")).toBe("Cland");
  });
});

describe("groupCountries", () => {
  const list = [
    { code: "ROW", name: "Rest of the world", isEconomy: false },
    { code: "BBB", name: "Bland", isEconomy: true },
    { code: "R1", name: "Rest of Aland", isEconomy: false },
    { code: "AAA", name: "Aland", isEconomy: true },
    { code: "R9", name: "Rest of Zland", isEconomy: false },
  ];

  it("lists countries A to Z, then regions, with the rest of the world last", () => {
    const groups = groupCountries(list);
    expect(groups.countries.map((entry) => entry.code)).toEqual(["AAA", "BBB"]);
    expect(groups.regions.map((entry) => entry.code)).toEqual(["R1", "R9", "ROW"]);
  });

  it("takes another order inside each group", () => {
    const loss: Record<string, number> = { AAA: 1, BBB: 5, R1: 2, R9: 9, ROW: 100 };
    const groups = groupCountries(list, (a, b) => (loss[b.code] ?? 0) - (loss[a.code] ?? 0));
    expect(groups.countries.map((entry) => entry.code)).toEqual(["BBB", "AAA"]);
    expect(groups.regions.map((entry) => entry.code)).toEqual(["R9", "R1", "ROW"]);
  });
});
