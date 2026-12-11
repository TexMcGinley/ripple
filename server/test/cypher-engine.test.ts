// The Cypher engine (scenario child) must equal the TypeScript engine at
// threshold 0, and at a positive threshold too since both prune the same way.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildModel, runScenario } from "@ripple/engine";
import type { Assumptions, MoveFix as Fix, Shock, StockRule } from "@ripple/shared";
import { fixtureAssumptions, fixtureInput } from "../src/data/fixture.js";
import { buildRunInput } from "../src/scenario/run-input.js";
import { compareEngines, INDUSTRY_RESULT_QUERY, parseIndustryRows } from "../src/scenario/engine-compare.js";
import { ScenarioStoreRegistry } from "../src/store/registry.js";
import type { EngineProgress, ScenarioNode } from "../src/store/protocol.js";
import { CHILD_SCRIPT, buildBaseStore } from "./helpers.js";

const model = buildModel(fixtureInput());
const rule = (supplier: string, buyer: string, days: number): StockRule => ({
  supplier, buyer, days, source: "test", year: null, placeholder: true, setBy: "default",
});
const stock = [rule("*", "*", 20), rule("X", "*", 5), rule("X", "Z", 10), rule("HS:111111", "*", 15)];
// A group rule (goods suppliers into service buyers): Y into Z uses 12 days, X into Z still the supplier's 5.
const groupRule: StockRule = {
  ...rule("@goods", "@services", 12), supplierIn: ["X", "Y"], buyerIn: ["Y", "Z"],
};
const groupStock = [rule("*", "*", 20), rule("X", "*", 5), groupRule, rule("*", "Z", 25)];
const industry: Shock = { kind: "industry", source: "AAA_X", cut: 0.4, destinations: "all" };
const product: Shock = { kind: "product", product: "111111", exporter: "AAA", cut: 0.74, destinations: "all" };

let dir = "";
let basePath = "";
let stores: ScenarioStoreRegistry;
let count = 0;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "ripple-cypher-engine-"));
  basePath = buildBaseStore(dir);
  stores = new ScenarioStoreRegistry({ childScript: CHILD_SCRIPT, baseSource: basePath, maxChildren: 2 });
});

afterAll(async () => {
  await stores.closeAll();
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch {
    // Windows may still hold a native handle; the temp dir is disposable.
  }
});

function node(id: string): ScenarioNode {
  return {
    id, name: id, created: "", dataVersion: "test", baseFile: "fixture", shockJson: "{}",
    assumptionsJson: "{}", fixJson: "null", parentId: null,
  };
}

async function compare(shock: Shock, a: Assumptions, fix: Fix | null = null, thresholdUsd = 0, maxSteps: number | null = null) {
  const id = `run-${++count}`;
  const file = join(dir, `${id}.rl`);
  const progress: EngineProgress[] = [];
  const stats = await stores.run(file, {
    scenario: node(id),
    input: buildRunInput(model, id, shock, a, fix, thresholdUsd, maxSteps),
    onProgress: (p) => progress.push(p),
  });
  const rows = parseIndustryRows((await stores.query(file, "write", INDUSTRY_RESULT_QUERY, {}, 5000)).rows);
  const res = runScenario(model, shock, a, fix, { thresholdUsd, maxRounds: maxSteps ?? undefined });
  return { diff: compareEngines(model, res, rows, stats), stats, res, progress, file };
}

function expectEqual(diff: ReturnType<typeof compareEngines>): void {
  expect(diff.worstRel, `${diff.worstId} ${diff.worstField}`).toBeLessThan(1e-6);
  expect(diff.knockOnLowRel).toBeLessThan(1e-6);
  expect(diff.knockOnHighRel).toBeLessThan(1e-6);
  expect(diff.directRel).toBeLessThan(1e-6);
  expect(diff.reasonMismatches).toBe(0);
  expect(diff.roundsMatch).toBe(true);
  expect(diff.runawayMatch).toBe(true);
  expect(diff.reached.countMismatches, "reached counts").toBe(0);
  expect(diff.reached.setMismatches, "reached industries").toBe(0);
  expect(diff.reached.viaMismatches, "main incoming links").toBe(0);
  expect(diff.reached.worstRel, "reached USD").toBeLessThan(1e-6);
}

describe("Cypher engine equals the TypeScript engine (fixture)", () => {
  it("industry shock, one year, no stock", async () => {
    const { diff } = await compare(industry, fixtureAssumptions());
    expect(diff.tsKnockOnLowUsd).toBeGreaterThan(0);
    expectEqual(diff);
  }, 60_000);

  it("industry shock, 90 days with stock overrides", async () => {
    const { diff, stats, progress } = await compare({ ...industry, durationDays: 90 }, { ...fixtureAssumptions(), stock });
    expectEqual(diff);
    expect(stats.rounds.length).toBeGreaterThan(0);
    expect(progress.some((p) => p.stage === "rounds" && p.round === 1)).toBe(true);
    // REACHED lists were compared, and round 2 reached someone through a first-hop buyer.
    expect(diff.reached.rows).toBeGreaterThan(0);
    expect(stats.rounds[1]?.reached.some((x) => x.via !== "AAA_X")).toBe(true);
    const sent = progress.filter((p) => p.stage === "rounds");
    expect(sent[0]?.reached?.[0]?.via).toBe("AAA_X");
  }, 60_000);

  it("group stock rule: lookup order and both engines agree", async () => {
    const { diff, res } = await compare({ ...industry, durationDays: 90 }, { ...fixtureAssumptions(), stock: groupStock });
    expectEqual(diff);
    expect(res.stock.sector.some((d) => d === 12)).toBe(true);
    const productRun = await compare({ ...product, durationDays: 90 }, { ...fixtureAssumptions(), stock: groupStock });
    expectEqual(productRun.diff);
  }, 60_000);

  it("product shock, 60 days with stock", async () => {
    const { diff } = await compare({ ...product, durationDays: 60 }, { ...fixtureAssumptions(), stock });
    expect(diff.tsKnockOnHighUsd).toBeGreaterThan(0);
    expectEqual(diff);
  }, 60_000);

  it("move-supply fix", async () => {
    const fix: Fix = { kind: "move", from: "AAA_Y", to: "BBB_Y", amountUsd: 5e7 };
    const { diff, stats, res } = await compare({ ...industry, durationDays: 90 }, { ...fixtureAssumptions(), stock }, fix);
    expectEqual(diff);
    expect(stats.fix?.appliedUsd).toBeCloseTo(res.fix?.appliedUsd ?? -1, 0);
    expect(stats.fix?.capUsd).toBeCloseTo(res.fix?.capUsd ?? -1, 0);
  }, 60_000);

  it("output mode, full cut (runaway guard path)", async () => {
    const { diff } = await compare({ ...industry, cut: 1, mode: "output" }, fixtureAssumptions());
    expectEqual(diff);
  }, 60_000);

  it("pruning threshold", async () => {
    const { diff, stats } = await compare({ ...industry, durationDays: 90 }, { ...fixtureAssumptions(), stock }, null, 3e7);
    expectEqual(diff);
    expect(stats.untracedLowUsd).toBeGreaterThan(0);
  }, 60_000);

  it("stock outlasts the shock: nothing lost, both engines stop after step 1", async () => {
    const { diff, stats, res } = await compare({ ...industry, durationDays: 4 }, { ...fixtureAssumptions(), stock });
    expectEqual(diff);
    expect(diff.tsKnockOnLowUsd).toBe(0);
    expect(res.roundsLow).toBe(1);
    expect(stats.roundsLow).toBe(1);
    expect(stats.roundsHigh).toBe(1);
  }, 60_000);

  it("step cap (Advanced): both engines stop after the same round", async () => {
    const { diff, stats } = await compare(industry, fixtureAssumptions(), null, 0, 2);
    expectEqual(diff);
    expect(stats.rounds.length).toBeLessThanOrEqual(2);
  }, 60_000);

  it("leaves no working properties and writes Round nodes", async () => {
    const { file, stats } = await compare({ ...industry, durationDays: 90 }, { ...fixtureAssumptions(), stock });
    const keys = await stores.query(file, "write", "MATCH (j:Industry) UNWIND keys(j) AS k RETURN DISTINCT k", {}, 5000);
    expect(keys.rows.map((r) => String(r.k)).filter((k) => k.startsWith("tmp_"))).toEqual([]);
    const rounds = await stores.query(file, "write", "MATCH (:Scenario)-[:HAS_ROUND]->(r:Round) RETURN count(r) AS n", {}, 5000);
    expect(Number(rounds.rows[0]?.n)).toBe(stats.rounds.length);
    const reached = await stores.query(
      file, "write", "MATCH (r:Round)-[x:REACHED]->(k:Industry) RETURN r.n AS n, k.id AS id, x.via AS via, x.usd_low AS usd", {}, 5000,
    );
    expect(reached.rows.length).toBe(stats.rounds.reduce((a, r) => a + r.reached.length, 0));
    const first = stats.rounds[0]?.reached[0];
    expect(reached.rows.some((row) => Number(row.n) === 1 && row.id === first?.id && row.via === first?.via)).toBe(true);
  }, 60_000);
});
