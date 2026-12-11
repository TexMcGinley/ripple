import { describe, expect, it } from "vitest";
import { DRAWER_DEFAULT_PCT, DRAWER_MAX_PCT, DRAWER_MIN_PCT, nextDrawerHeight, parseDrawerHeight, parseLayout } from "./layout";

describe("parseLayout", () => {
  it("reads a valid layout map", () => {
    expect(parseLayout('{"left":24,"center":52,"right":24}')).toEqual({
      left: 24,
      center: 52,
      right: 24,
    });
  });

  it("drops out-of-range and non-numeric entries", () => {
    expect(parseLayout('{"left":24,"right":140,"center":"x","other":-3}')).toEqual({ left: 24 });
  });

  it("returns null when nothing usable remains", () => {
    expect(parseLayout('{"left":"x"}')).toBeNull();
  });

  it("returns null for missing or corrupt values", () => {
    expect(parseLayout(null)).toBeNull();
    expect(parseLayout("")).toBeNull();
    expect(parseLayout("not json")).toBeNull();
    expect(parseLayout("[]")).toBeNull();
    expect(parseLayout("null")).toBeNull();
  });
});
describe("drawer height", () => {
  it("falls back to the default for missing or broken values", () => {
    expect(parseDrawerHeight(null)).toBe(DRAWER_DEFAULT_PCT);
    expect(parseDrawerHeight("")).toBe(DRAWER_DEFAULT_PCT);
    expect(parseDrawerHeight("tall")).toBe(DRAWER_DEFAULT_PCT);
  });

  it("clamps stored values to the limits", () => {
    expect(parseDrawerHeight("60")).toBe(60);
    expect(parseDrawerHeight("99")).toBe(DRAWER_MAX_PCT);
    expect(parseDrawerHeight("5")).toBe(DRAWER_MIN_PCT);
  });

  it("toggles between full height and the default", () => {
    expect(nextDrawerHeight(40)).toBe(DRAWER_MAX_PCT);
    expect(nextDrawerHeight(DRAWER_MAX_PCT)).toBe(DRAWER_DEFAULT_PCT);
    expect(nextDrawerHeight(DRAWER_MAX_PCT - 1)).toBe(DRAWER_DEFAULT_PCT);
  });
});
