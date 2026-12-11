// Scenario creation runs the Cypher engine; results are read back from the
// scenario store with Cypher, also by a fresh service after a restart.
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildModel, runScenario, topPaths, totals } from "@ripple/engine";
import type { RunProgress, StockRule } from "@ripple/shared";
import { fixtureBaseData, fixtureInput } from "../src/data/fixture.js";
import { EMPTY_STATIC_DATA } from "../src/data/static.js";
import { ScenarioService } from "../src/scenario/service.js";
import { CHILD_SCRIPT, FIXTURE_ASSUMPTIONS, fixtureShock, makeService } from "./helpers.js";

const stock: StockRule[] = [
  { supplier: "*", buyer: "*", days: 20, source: "test", year: null, placeholder: true, setBy: "default" },
  { supplier: "X", buyer: "*", days: 5, source: "test", year: null, placeholder: false, setBy: "default" },
];

describe("results from the scenario store", () => {
  it("match the TypeScript engine, survive a restart and report progress", async () => {
    const ctx = makeService();
    try {
      const shock = { ...fixtureShock(), durationDays: 90 };
      const assumptions = { ...FIXTURE_ASSUMPTIONS, stock };
      const results = await ctx.service.create({ name: "Aland 90 days", shock, assumptions, runId: "run-1" });

      expect(results.engine.kind).toBe("cypher");
      expect(results.engine.rounds.length).toBeGreaterThan(0);
      expect(results.totals.durationDays).toBe(90);
      expect(results.totals.thresholdUsd).toBe(1e6);
      const progress = ctx.service.progress("run-1") as RunProgress;
      expect(progress.stage).toBe("done");

      const model = buildModel(fixtureInput());
      const res = runScenario(model, shock, assumptions, null, { thresholdUsd: 1e6 });
      const t = totals(model, res);
      expect(results.totals.knockOnLowUsd).toBeCloseTo(t.knockOnLowUsd, 0);
      expect(results.totals.knockOnHighUsd).toBeCloseTo(t.knockOnHighUsd, 0);
      expect(results.totals.directHitUsd).toBeCloseTo(res.directHitUsd, 0);
      const byId = new Map(results.hits.map((h) => [h.industryId, h]));
      const bbbY = model.indexOf.get("BBB_Y") as number;
      expect(byId.get("BBB_Y")?.windowLowDays).toBeCloseTo(res.windowLow[bbbY] as number, 6);
      expect(byId.get("BBB_Y")?.startDay).toBeCloseTo(90 - (res.windowLow[bbbY] as number), 6);

      // Ring paths from the store equal the TypeScript path search.
      const expected = topPaths(model, res, 18).map((p) => ({ chain: p.chain.map((i) => model.ids[i]).join(">"), usd: p.usd }));
      const actual = results.ring.paths.map((p) => ({ chain: p.chain.join(">"), usd: p.usd }));
      expect(actual.map((p) => p.chain)).toEqual(expected.map((p) => p.chain));
      for (let k = 0; k < expected.length; k++) expect(actual[k]?.usd).toBeCloseTo(expected[k]?.usd ?? 0, 3);

      // A fresh service (as after a restart) reads the same results from the file.
      await ctx.service.closeAll();
      const fresh = new ScenarioService({
        root: ctx.dir,
        base: fixtureBaseData(),
        baseStorePath: ctx.basePath,
        scenariosDir: join(ctx.dir, "scenarios"),
        registryPath: join(ctx.dir, "scenarios", "registry.json"),
        presetsPath: join(ctx.dir, "presets.json"),
        childScript: CHILD_SCRIPT,
        staticData: EMPTY_STATIC_DATA,
      });
      try {
        const again = await fresh.results(results.scenario.id);
        expect(again.engine.kind).toBe("cypher");
        expect(again.totals.knockOnLowUsd).toBeCloseTo(results.totals.knockOnLowUsd, 3);
        expect(again.hits.map((h) => h.industryId)).toEqual(results.hits.map((h) => h.industryId));
        const rounds = await fresh.cypher(results.scenario.id, "MATCH (:Scenario)-[:HAS_ROUND]->(r:Round) RETURN count(r) AS n");
        expect(Number(rounds.rows[0]?.n)).toBe(results.engine.rounds.length);
      } finally {
        await fresh.closeAll();
      }
    } finally {
      await ctx.cleanup();
    }
  }, 90_000);

  it("refuses a duration outside 1 to 3650 days", async () => {
    const ctx = makeService();
    try {
      await expect(
        ctx.service.create({ name: "Bad", shock: { ...fixtureShock(), durationDays: 0 }, assumptions: FIXTURE_ASSUMPTIONS }),
      ).rejects.toThrow(/duration/);
    } finally {
      await ctx.cleanup();
    }
  }, 30_000);
});
