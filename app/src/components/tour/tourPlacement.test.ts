import { describe, expect, it } from "vitest";
import { coversSpot, inside, parseRadius, placeCallout, roundedPath, type Radii, type Spot } from "./tourPlacement";

const square: Radii = [4, 4, 4, 4];
const heightAt = (width: number) => Math.ceil((180 * 340) / width);

function spot(left: number, top: number, width: number, height: number, radii: Radii = square): Spot {
  return { left, top, width, height, radii };
}

describe("tour callout placement (run B2.1, T3)", () => {
  for (const size of [{ width: 1280, height: 720 }, { width: 1440, height: 900 }]) {
    it(`stays inside ${size.width}x${size.height} and off the lit area`, () => {
      const r = Math.min(size.width, size.height) * 0.42;
      const targets = [
        spot(600, 300, 16, 16, [8, 8, 8, 8]), // the shock
        spot(1180, 14, 90, 36), // the fix button, top right
        spot(4, 70, 240, 600), // the left rail
        spot(size.width - 430, 64, 426, size.height - 70), // the right panel
        spot(260, 70, 560, 120), // the headline strip
        spot(100, size.height - 40, 200, 36), // a bottom control
        spot(size.width / 2 - r, size.height / 2 - r + 30, 2 * r, 2 * r, [r, r, r, r]), // the ring frame
        spot(44, 300, size.width - 44, size.height - 300, [0, 0, 0, 0]), // the open drawer
        spot(260, 56, size.width - 260, size.height - 100, [0, 0, 0, 0]), // the workspace beside an open left rail
      ];
      for (const target of targets) {
        const place = placeCallout(target, heightAt, size);
        const box = { left: place.left, top: place.top, width: place.width, height: heightAt(place.width) };
        expect(inside(box, size), JSON.stringify(target)).toBe(true);
        expect(coversSpot(box, target), JSON.stringify(target)).toBe(false);
      }
    });
  }

  it("goes to the side with the most room", () => {
    const size = { width: 1280, height: 720 };
    // A panel on the right: the callout goes left of it.
    const place = placeCallout(spot(860, 56, 420, 620), heightAt, size);
    expect(place.left + place.width).toBeLessThanOrEqual(860);
    // A strip at the top: the callout goes below it.
    const below = placeCallout(spot(100, 60, 1000, 120), heightAt, size);
    expect(below.top).toBeGreaterThanOrEqual(180);
  });

  it("uses a corner beside a round lit area when the hint asks", () => {
    const size = { width: 1280, height: 720 };
    const rings = spot(340, 70, 600, 600, [300, 300, 300, 300]);
    const place = placeCallout(rings, heightAt, size, { kind: "corner" });
    const box = { left: place.left, top: place.top, width: place.width, height: heightAt(place.width) };
    expect(coversSpot(box, rings)).toBe(false);
    expect([10, size.width - place.width - 10]).toContain(place.left);
  });

  it("narrows when no side has room at full width, and never widens below the floor", () => {
    const size = { width: 1280, height: 720 };
    const workspace = spot(260, 56, 1020, 620, [0, 0, 0, 0]);
    const place = placeCallout(workspace, heightAt, size);
    expect(place.width).toBeLessThan(340);
    expect(place.left + place.width).toBeLessThanOrEqual(260);
    expect(placeCallout(spot(600, 300, 16, 16), heightAt, size, null, place.index).width).toBe(place.width);
  });

  it("puts the callout at the anchor's top right when it fits", () => {
    const size = { width: 1280, height: 720 };
    const drawer = spot(44, 290, 1236, 430, [0, 0, 0, 0]);
    const place = placeCallout(drawer, (w) => (w === 340 ? 150 : 170), size, { kind: "anchor", box: { left: 44, top: 56, width: 816, height: 234 } });
    expect(place.left + place.width).toBe(860 - 10);
    expect(place.top).toBe(66);
  });

  it("puts the callout just under a small control when asked, from its left edge (run B5)", () => {
    const size = { width: 1280, height: 720 };
    const mapTab = spot(120, 66, 60, 28);
    const place = placeCallout(mapTab, heightAt, size, { kind: "below" });
    expect(place.left).toBe(120);
    expect(place.top).toBe(66 + 28 + 14);
  });
});

describe("spotlight shape (T2)", () => {
  it("reads computed radii in px or percent", () => {
    expect(parseRadius("8px", 100)).toBe(8);
    expect(parseRadius("50%", 120)).toBe(60);
    expect(parseRadius("6px 3px", 100)).toBe(6);
    expect(parseRadius("0px", 100)).toBe(0);
  });

  it("knows a rounded corner leaves room a box corner would not", () => {
    const circle = spot(0, 0, 100, 100, [50, 50, 50, 50]);
    expect(coversSpot({ left: 0, top: 0, width: 12, height: 12 }, circle)).toBe(false);
    expect(coversSpot({ left: 40, top: 40, width: 12, height: 12 }, circle)).toBe(true);
    expect(coversSpot({ left: 0, top: 0, width: 12, height: 12 }, spot(0, 0, 100, 100, [0, 0, 0, 0]))).toBe(true);
  });

  it("draws the cutout and the ring from one path, and slides between areas", () => {
    expect(roundedPath(spot(10, 20, 100, 50, [0, 0, 0, 0]))).toBe("M10,20 H110 V70 H10 V20 Z");
    expect(roundedPath(spot(0, 0, 20, 20, [10, 10, 10, 10]))).toContain("A10,10");
  });
});

describe("step 5's map callout (run C4)", () => {
  it("sits in the map's bottom left corner, off the lit route", () => {
    const size = { width: 1600, height: 730 };
    const map = { left: 0, top: 100, width: 1150, height: 630 };
    const route = spot(700, 250, 260, 200, [28, 28, 28, 28]);
    const place = placeCallout(route, heightAt, size, { kind: "bottom-left", box: map });
    const box = { left: place.left, top: place.top, width: place.width, height: heightAt(place.width) };
    expect(place.left).toBe(10);
    expect(box.top + box.height).toBe(map.top + map.height - 10);
    expect(coversSpot(box, route)).toBe(false);
  });

  it("goes elsewhere when the route reaches that corner", () => {
    const size = { width: 1600, height: 730 };
    const map = { left: 0, top: 100, width: 1150, height: 630 };
    const route = spot(0, 300, 500, 430, [28, 28, 28, 28]);
    const place = placeCallout(route, heightAt, size, { kind: "bottom-left", box: map });
    expect(coversSpot({ left: place.left, top: place.top, width: place.width, height: heightAt(place.width) }, route)).toBe(false);
  });
});
