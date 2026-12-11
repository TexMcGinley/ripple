// "Advanced" caps (spec A5): the cut-off and step cap reach the engine, are
// kept on the scenario, and a fix inherits its parent's caps.
import { describe, expect, it } from "vitest";
import { FIXTURE_ASSUMPTIONS, fixtureShock, makeService } from "./helpers.js";

describe("run caps", () => {
  it("runs with the chosen cut-off and step cap, and a fix keeps them", async () => {
    const ctx = makeService();
    try {
      const results = await ctx.service.create({
        name: "Aland capped",
        shock: { ...fixtureShock(), durationDays: 90 },
        assumptions: FIXTURE_ASSUMPTIONS,
        caps: { thresholdUsd: 0, maxSteps: 3 },
      });
      expect(results.scenario.caps).toEqual({ thresholdUsd: 0, maxSteps: 3 });
      expect(results.totals.thresholdUsd).toBe(0);
      expect(results.engine.rounds.length).toBeLessThanOrEqual(3);

      const fixed = await ctx.service.fix(results.scenario.id, {
        name: "Aland capped fix",
        fix: { kind: "move", from: "BBB_X", to: "BBB_Y", amountUsd: 1e7 },
      });
      expect(fixed.scenario.caps).toEqual({ thresholdUsd: 0, maxSteps: 3 });
    } finally {
      await ctx.cleanup();
    }
  }, 60_000);

  it("runs a fix on a parent without caps (a preset) exactly: threshold 0, no step cap", async () => {
    const ctx = makeService({ presets: [{ id: "aland-preset", name: "Aland preset", file: "aland-preset.rl" }] });
    try {
      expect(ctx.service.findMeta("aland-preset").caps).toBeUndefined();
      const fixed = await ctx.service.fix("aland-preset", {
        name: "Aland preset fix",
        fix: { kind: "move", from: "BBB_X", to: "BBB_Y", amountUsd: 1e7 },
      });
      expect(fixed.scenario.caps).toEqual({ thresholdUsd: 0, maxSteps: null });
      expect(fixed.totals.thresholdUsd).toBe(0);
    } finally {
      await ctx.cleanup();
    }
  }, 60_000);

  it("uses the defaults when no caps are sent and rejects other values", async () => {
    const ctx = makeService();
    try {
      const results = await ctx.service.create({ name: "Aland default caps", shock: fixtureShock(), assumptions: FIXTURE_ASSUMPTIONS });
      expect(results.scenario.caps).toEqual({ thresholdUsd: 1e6, maxSteps: null });
      expect(results.totals.thresholdUsd).toBe(1e6);
      await expect(
        ctx.service.create({ name: "Aland bad caps", shock: fixtureShock(), assumptions: FIXTURE_ASSUMPTIONS, caps: { thresholdUsd: 123 } }),
      ).rejects.toThrow(/cut-off/);
    } finally {
      await ctx.cleanup();
    }
  }, 60_000);
});
