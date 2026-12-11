import { describe, expect, it } from "vitest";
import type { ScenarioMeta } from "@ripple/shared";
import { cleanScenarioName, defaultAssumptionsName, deletedFileSentence, exportedFileSentence, withScenario } from "./scenarios";

function scenario(id: string): ScenarioMeta {
  return {
    id,
    name: id,
    file: `${id}.rl`,
    path: `scenarios/${id}.rl`,
    parentId: null,
    created: "2026-12-06T00:00:00.000Z",
    shock: { kind: "industry", source: "A1_X", cut: 0.4, destinations: "all" },
    assumptions: { critical: [], substitution: [], endUse: [] },
    fix: null,
    preset: false,
    sentence: "Aland cuts parts exports by 40% to all countries",
  };
}

describe("cleanScenarioName", () => {
  it("strips whitespace and a trailing .rl", () => {
    expect(cleanScenarioName("  aland-edit.rl  ")).toBe("aland-edit");
    expect(cleanScenarioName("aland-edit.RL")).toBe("aland-edit");
    expect(cleanScenarioName("aland-edit")).toBe("aland-edit");
  });

  it("returns an empty string when nothing is left", () => {
    expect(cleanScenarioName("  .rl ")).toBe("");
  });
});

describe("defaultAssumptionsName", () => {
  it("adds the assumptions suffix without doubling .rl", () => {
    expect(defaultAssumptionsName("aland-parts-40.rl")).toBe("aland-parts-40-assumptions");
    expect(defaultAssumptionsName("aland-parts-40")).toBe("aland-parts-40-assumptions");
  });
});

describe("withScenario", () => {
  it("appends a new scenario", () => {
    expect(withScenario([scenario("a")], scenario("b")).map((entry) => entry.id)).toEqual(["a", "b"]);
  });

  it("does not duplicate an existing scenario", () => {
    const list = [scenario("a")];
    expect(withScenario(list, scenario("a"))).toBe(list);
  });
});

describe("file notices", () => {
  it("names the deleted file", () => {
    expect(deletedFileSentence("a.rl")).toBe("Deleted a.rl.");
  });

  it("names the exported file and its path", () => {
    expect(exportedFileSentence("a.rl", "scenarios/a.rl")).toBe(
      "Exported a.rl. The store file is at scenarios/a.rl.",
    );
  });
});