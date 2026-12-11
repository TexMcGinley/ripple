import { describe, expect, it } from "vitest";
import { placeHoverCard } from "./hoverCard";

const card = { width: 240, height: 140 };
const win = { width: 1280, height: 720 };

describe("hover card on the page (run B3, F4)", () => {
  it("sits right of and below the cursor when it fits", () => {
    expect(placeHoverCard({ x: 600, y: 300 }, card, win)).toEqual({ left: 614, top: 290 });
  });

  it("flips left and up near the window's right and bottom edges", () => {
    expect(placeHoverCard({ x: 1200, y: 700 }, card, win)).toEqual({ left: 1200 - 14 - 240, top: 700 + 10 - 140 });
  });

  it("stays inside the window", () => {
    const at = placeHoverCard({ x: 5, y: 5 }, card, { width: 300, height: 200 });
    expect(at.left).toBeGreaterThanOrEqual(8);
    expect(at.top).toBeGreaterThanOrEqual(8);
    expect(at.left + card.width).toBeLessThanOrEqual(300 - 8 + 0.001);
  });

  it("moves off the tour's callout", () => {
    const callout = { left: 610, top: 250, width: 340, height: 200 };
    const at = placeHoverCard({ x: 600, y: 300 }, card, win, callout);
    expect(at.left + card.width <= callout.left || at.left >= callout.left + callout.width || at.top + card.height <= callout.top || at.top >= callout.top + callout.height).toBe(true);
    expect(at.left).toBe(600 - 14 - 240);
  });
});
