import { describe, expect, it } from "vitest";
import type { Fix } from "@ripple/shared";
import { FIXTURE_ASSUMPTIONS, fixtureShock, makeService } from "./helpers.js";

describe("fix and compare", () => {
  it("writes a child scenario and compares it with the baseline", async () => {
    const ctx = makeService();
    try {
      const baseline = await ctx.service.create({
        name: "Aland baseline",
        shock: fixtureShock(),
        assumptions: FIXTURE_ASSUMPTIONS,
      });
      const fixed = await ctx.service.fix(baseline.scenario.id, {
        name: "Move parts supply",
        fix: { kind: "move", from: "BBB_X", to: "BBB_Y", amountUsd: 20e6 },
      });

      expect(fixed.scenario.parentId).toBe(baseline.scenario.id);
      expect(fixed.scenario.fix).toEqual({ kind: "move", from: "BBB_X", to: "BBB_Y", amountUsd: 20e6 });
      expect(fixed.scenario.file).not.toBe(baseline.scenario.file);

      const comparison = await ctx.service.compare(baseline.scenario.id, fixed.scenario.id);
      expect(comparison.a.id).toBe(baseline.scenario.id);
      expect(comparison.b.id).toBe(fixed.scenario.id);
      expect(comparison.industries.length).toBeGreaterThan(0);
      expect(comparison.countries.length).toBeGreaterThan(0);
      expect(comparison.world.id).toBe("world");
      expect(comparison.sentence.length).toBeGreaterThan(0);

      const receiver = comparison.industries.find((row) => row.id === "BBB_Y");
      const mover = comparison.industries.find((row) => row.id === "BBB_X");
      expect(receiver?.deltaLowUsd).toBeLessThan(0);
      expect(receiver?.change).toBe("better");
      expect(mover?.deltaLowUsd).toBeGreaterThan(0);
      expect(mover?.change).toBe("worse");
    } finally {
      await ctx.cleanup();
    }
  }, 90_000);

  it("runs stock and substitution fixes as the parent's assumptions with one setting changed", async () => {
    const ctx = makeService();
    try {
      const baseline = await ctx.service.create({ name: "Aland kinds", shock: { ...fixtureShock(), durationDays: 90 }, assumptions: FIXTURE_ASSUMPTIONS });
      const stock = await ctx.service.fix(baseline.scenario.id, { name: "Aland more stock", fix: { kind: "stock", days: 60 } });
      expect(stock.scenario.fix).toEqual({ kind: "stock", days: 60 });
      expect(stock.scenario.caps).toEqual(baseline.scenario.caps);
      const rule = (stock.scenario.assumptions.stock ?? []).find((entry) => entry.supplier === "X" && entry.buyer === "*");
      expect(rule?.days).toBe(60);
      // A floor: buyers that already hold more keep their days (run C1).
      expect(rule?.atLeast).toBe(true);

      const sub = await ctx.service.fix(baseline.scenario.id, { name: "Aland other suppliers", fix: { kind: "substitution", share: 0.2 } });
      expect(sub.scenario.fix).toEqual({ kind: "substitution", share: 0.2 });
      const shares = sub.scenario.assumptions.substitution.filter((entry) => entry.supplier === "X");
      expect(shares.length).toBeGreaterThan(0);
      expect(shares.every((entry) => Math.abs(entry.share - 0.2) < 1e-9)).toBe(true);
      // Replacing a share of the lost input lowers the world loss.
      expect(sub.totals.knockOnLowUsd).toBeLessThan(baseline.totals.knockOnLowUsd);
      // The parent is unchanged.
      expect(ctx.service.findMeta(baseline.scenario.id).assumptions.substitution).toEqual(FIXTURE_ASSUMPTIONS.substitution);
    } finally {
      await ctx.cleanup();
    }
  }, 90_000);

  it("refuses per-country fixes and unknown kinds", async () => {
    const ctx = makeService();
    try {
      const baseline = await ctx.service.create({ name: "Aland refuse", shock: fixtureShock(), assumptions: FIXTURE_ASSUMPTIONS });
      await expect(
        ctx.service.fix(baseline.scenario.id, { name: "x", fix: { kind: "stock", days: 60, countries: ["BBB"] } }),
      ).rejects.toThrow("Per-country fixes are not available yet.");
      await expect(
        ctx.service.fix(baseline.scenario.id, { name: "x", fix: { kind: "nope" } as unknown as Fix }),
      ).rejects.toThrow(/kind/);
      // An empty country list means everyone.
      const ok = await ctx.service.fix(baseline.scenario.id, { name: "Aland empty countries", fix: { kind: "substitution", share: 0.1, countries: [] } });
      expect(ok.scenario.fix).toEqual({ kind: "substitution", share: 0.1 });
    } finally {
      await ctx.cleanup();
    }
  }, 90_000);
});