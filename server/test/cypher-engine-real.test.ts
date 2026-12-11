// Slow: the Cypher engine equals the TypeScript engine on the real base store
// for both presets at threshold 0 (exact). About 1.5 minutes in all.
// Run with RIPPLE_SLOW_TESTS=1 npm test, or use npm run check:engine.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildModel, runScenario } from "@ripple/engine";
import { defaultAssumptions, setStockOption, type Assumptions, type Shock } from "@ripple/shared";
import { loadBaseData } from "../src/data/load-base.js";
import { loadStockCover } from "../src/data/stock-cover.js";
import { buildRunInput } from "../src/scenario/run-input.js";
import { compareEngines, INDUSTRY_RESULT_QUERY, parseIndustryRows } from "../src/scenario/engine-compare.js";
import { ScenarioStoreRegistry } from "../src/store/registry.js";
import { CHILD_SCRIPT, REPO_ROOT } from "./helpers.js";

const slow = process.env.RIPPLE_SLOW_TESTS === "1";

describe.skipIf(!slow)("Cypher engine equals the TypeScript engine (real base store, slow)", () => {
  const storePath = resolve(REPO_ROOT, "stores", "base.rl");
  const base = loadBaseData(storePath);
  const model = buildModel(base.input);
  const assumptions = { ...defaultAssumptions(), stock: loadStockCover(resolve(REPO_ROOT, "data", "model", "stock_cover.json")) };
  const dir = mkdtempSync(join(tmpdir(), "ripple-cypher-real-"));
  const stores = new ScenarioStoreRegistry({ childScript: CHILD_SCRIPT, baseSource: storePath, maxChildren: 1 });

  afterAll(async () => {
    await stores.closeAll();
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // Windows may still hold a native handle; the temp dir is disposable.
    }
  });

  const taiwan: Shock = { kind: "industry", source: "TWN_C26", cut: 0.4, destinations: "all", durationDays: 90 };
  const presets: [string, Shock, Assumptions][] = [
    ["taiwan", taiwan, assumptions],
    // Thin chip stocks (5 days) reach both engines like any other stock value.
    ["taiwan-thin-chips", taiwan, setStockOption(assumptions, "thin")],
    ["magnets", { kind: "product", product: "850511", exporter: "CHN", cut: 0.74, destinations: "all", durationDays: 60 }, assumptions],
  ];
  for (const [id, shock, assumptions] of presets) {
    it(id, async () => {
      const file = join(dir, `${id}.rl`);
      const stats = await stores.run(file, {
        scenario: {
          id, name: id, created: "", dataVersion: "test", baseFile: "base", shockJson: "{}",
          assumptionsJson: "{}", fixJson: "null", parentId: null,
        },
        input: buildRunInput(model, id, shock, assumptions, null, 0),
      });
      const rows = parseIndustryRows((await stores.query(file, "write", INDUSTRY_RESULT_QUERY, {}, 30_000)).rows);
      await stores.closeAll();
      const diff = compareEngines(model, runScenario(model, shock, assumptions), rows, stats);
      expect(diff.worstRel, `${diff.worstId} ${diff.worstField}`).toBeLessThan(1e-6);
      expect(diff.knockOnLowRel).toBeLessThan(1e-6);
      expect(diff.knockOnHighRel).toBeLessThan(1e-6);
      expect(diff.reasonMismatches).toBe(0);
      expect(diff.roundsMatch).toBe(true);
      expect(diff.reached.rows).toBeGreaterThan(0);
      expect(diff.reached.countMismatches).toBe(0);
      expect(diff.reached.setMismatches).toBe(0);
      expect(diff.reached.viaMismatches).toBe(0);
      expect(diff.reached.worstRel).toBeLessThan(1e-6);
    }, 600_000);
  }
});
