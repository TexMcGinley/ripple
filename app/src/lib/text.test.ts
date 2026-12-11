import { describe, expect, it } from "vitest";
import { middleEllipsis } from "./text";

describe("middleEllipsis", () => {
  it("leaves short text unchanged", () => {
    expect(middleEllipsis("short.rl", 24)).toBe("short.rl");
  });

  it("keeps the start, an ellipsis and the .rl end", () => {
    const name = "aland-parts-40-assumptions-fix-1.rl";
    const short = middleEllipsis(name, 24);
    expect(short.length).toBe(24);
    expect(short).toContain("…");
    expect(short.startsWith("aland")).toBe(true);
    expect(short.endsWith(".rl")).toBe(true);
    expect(short.endsWith("fix-1.rl")).toBe(true);
  });

  it("handles very small budgets", () => {
    expect(middleEllipsis("abcdef", 0)).toBe("");
    expect(middleEllipsis("abcdef", 1)).toBe("…");
  });
});