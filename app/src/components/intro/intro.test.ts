import { describe, expect, it } from "vitest";
import { INTRO_TEXT } from "@ripple/shared";
import { splitStat } from "./Intro";

describe("intro stat block (run B2.1, I)", () => {
  it("keeps the first line word for word around its figure", () => {
    const stat = splitStat(INTRO_TEXT.lines[0], INTRO_TEXT.statFigure);
    expect(stat.figure).toBe("9.5 million");
    expect(`${stat.lead} ${stat.figure} ${stat.tail}`).toBe(INTRO_TEXT.lines[0]);
  });
});
