import { describe, expect, it } from "vitest";
import { changeKind, changeRoots, deltaOf, worstIds, type ChangeInfo } from "./change";

const info: ChangeInfo = {
  byId: new Map([
    ["A", { base: 10e6, fix: 2e6 }],
    ["B", { base: 1e6, fix: 5e6 }],
    ["C", { base: 1e6, fix: 1.5e6 }],
    ["D", { base: 0, fix: 20e6 }],
  ]),
  labels: { base: "Baseline", fix: "Fix 1" },
};

describe("change view", () => {
  it("colors by the change, with USD 1M as about the same", () => {
    expect(changeKind(deltaOf(info, "A"))).toBe("better");
    expect(changeKind(deltaOf(info, "B"))).toBe("worse");
    expect(changeKind(deltaOf(info, "C"))).toBe("same");
    expect(changeKind(deltaOf(info, "missing"))).toBe("same");
  });
  it("sizes by the square root of the change and finds the worst three", () => {
    const roots = changeRoots(["A", "B", "D"], info);
    expect(roots.get("D")).toBe(1);
    expect(roots.get("B")).toBeCloseTo(Math.sqrt(4 / 20));
    expect(worstIds(["A", "B", "C", "D"], info)).toEqual(["D", "B"]);
  });
});
