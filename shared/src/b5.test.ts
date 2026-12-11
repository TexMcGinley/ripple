// Run B5: the new texts, word for word.
import { describe, expect, it } from "vitest";
import { LAYOUT_TEXT, TOUR_TEXT, WIZARD_TEXT } from "./index.js";

describe("run B5 texts", () => {
  it("names the right panel's collapse button and the wizard's Cancel", () => {
    expect(LAYOUT_TEXT.collapseRight).toBe("Collapse results panel");
    expect(WIZARD_TEXT.cancel).toBe("Cancel");
    expect(WIZARD_TEXT.back).toBe("Back");
    expect(TOUR_TEXT.step5Map).toBe("Click Map to see the route.");
  });

  it("uses no em dashes", () => {
    for (const text of [LAYOUT_TEXT.collapseRight, WIZARD_TEXT.cancel]) expect(text).not.toContain("\u2014");
  });
});
