import { describe, expect, it } from "vitest";
import { geoPath } from "d3-geo";
import { COBALT_SCALE, arcDirection, arcMidpoint, arcPath, arcPoint, arrowParam, binColor, createProjection } from "./geo.js";
import { WORLD_FEATURES, atlasKey } from "./WorldMap";

describe("createProjection", () => {
  const land = { type: "FeatureCollection" as const, features: WORLD_FEATURES };

  // The fit centers the land's box, which is not quite symmetric: within 1% of the width.
  it("puts the shocked country's longitude on the center line", () => {
    const germany = createProjection(800, 400, 10, land);
    expect(Math.abs((germany([10, 51])?.[0] ?? 0) - 400)).toBeLessThan(8);
    // A German shock: the Americas on the left, Asia on the right.
    expect(germany([-100, 40])?.[0] ?? 0).toBeLessThan(400);
    expect(germany([105, 35])?.[0] ?? 0).toBeGreaterThan(400);
    const taiwan = createProjection(800, 400, 121, land);
    expect(Math.abs((taiwan([121, 24])?.[0] ?? 0) - 400)).toBeLessThan(8);
  });

  it("fits every country but Antarctica inside the panel, top to bottom", () => {
    expect(WORLD_FEATURES.some((shape) => Number(shape.id) === 10)).toBe(false);
    for (const [width, height, lon] of [
      [800, 400, 10],
      [700, 520, 121],
      [900, 380, -98],
    ] as const) {
      const projection = createProjection(width, height, lon, land, 10);
      const [[x0, y0], [x1, y1]] = geoPath(projection).bounds(land);
      expect(x0).toBeGreaterThanOrEqual(9.5);
      expect(y0).toBeGreaterThanOrEqual(9.5);
      expect(x1).toBeLessThanOrEqual(width - 9.5);
      expect(y1).toBeLessThanOrEqual(height - 9.5);
      // It fills the panel in one direction.
      expect(Math.max((x1 - x0) / (width - 20), (y1 - y0) / (height - 20))).toBeGreaterThan(0.99);
    }
  });
});

describe("atlasKey", () => {
  it("drops the leading zeros of atlas ids, so Brazil (076) finds its code", () => {
    expect(atlasKey("076")).toBe("76");
    expect(atlasKey("840")).toBe("840");
    expect(atlasKey(undefined)).toBe("");
  });
});

describe("arrowheads", () => {
  it("sit on the arc past the middle and point from the first point to the second", () => {
    const t = arrowParam(0, 100, 200, 100, 16, 1);
    expect(t).toBeGreaterThan(0.5);
    const p = arcPoint(0, 100, 200, 100, t);
    const mid = arcPoint(0, 100, 200, 100, 0.5);
    expect(Math.hypot(p.x - mid.x, p.y - mid.y)).toBeGreaterThanOrEqual(16);
    expect(arcDirection(0, 100, 200, 100, 0.5)).toEqual({ x: 1, y: 0 });
    expect(arcDirection(200, 100, 0, 100, 0.5).x).toBeCloseTo(-1, 9);
  });
});

describe("binColor", () => {
  it("gives one cobalt per bin, darker for higher bins, and none for no loss", () => {
    expect(binColor(-1)).toBeNull();
    expect(binColor(0)).toBe(COBALT_SCALE[0]);
    expect(binColor(4)).toBe(COBALT_SCALE[4]);
    expect(binColor(9)).toBe(COBALT_SCALE[4]);
  });
});

describe("arcPath", () => {
  it("starts at the source and ends at the target with a curve", () => {
    const path = arcPath(10, 20, 110, 60);
    expect(path.startsWith("M10.00,20.00")).toBe(true);
    expect(path).toContain("Q");
    expect(path.endsWith("110.00,60.00")).toBe(true);
  });

  it("bows above both endpoints", () => {
    const path = arcPath(0, 100, 100, 100);
    expect(path).toContain("Q50.00,82.00");
  });
});

describe("arcMidpoint", () => {
  it("sits on the curve, above the straight line", () => {
    const mid = arcMidpoint(0, 100, 100, 100);
    expect(mid.x).toBeCloseTo(50, 9);
    expect(mid.y).toBeCloseTo(91, 9);
  });
});
