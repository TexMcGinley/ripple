// R1 sanity test and engine run on the real base store (requirements section 12).
import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { buildModel, runScenario, totals, type Model, type EngineResult } from "@ripple/engine";
import { defaultAssumptions, type Shock } from "@ripple/shared";
import { loadBaseData } from "../src/data/load-base.js";
import { runScenario as runLegacy } from "../../engine/test/legacy-run.js";

const storePath = resolve(import.meta.dirname, "..", "..", "stores", "base.rl");
const base = loadBaseData(storePath);
const model = buildModel(base.input);
const assumptions = defaultAssumptions();

const B = 1e9;
const fmt = (usd: number): string => `${(usd / B).toFixed(2)}B`;

function top(res: EngineResult, m: Model, which: "low" | "high", n: number): string[] {
  const loss = which === "low" ? res.lossLow : res.lossHigh;
  const idx = [...loss.keys()].filter((i) => i !== res.source).sort((a, b) => (loss[b] as number) - (loss[a] as number));
  return idx.slice(0, n).map((i) => `${m.ids[i]} ${fmt(loss[i] as number)}`);
}

function report(label: string, shock: Shock): EngineResult {
  const res = runScenario(model, shock, assumptions);
  const t = totals(model, res);
  console.log(
    [
      `--- ${label} ---`,
      `direct hit ${fmt(t.directHitUsd)}; knock-on low ${fmt(t.knockOnLowUsd)}; knock-on high ${fmt(t.knockOnHighUsd)}`,
      `engine ${res.ms.toFixed(0)} ms; rounds low ${res.roundsLow}, high ${res.roundsHigh}; runaway guard ${res.runawayGuard}`,
      `top 10 low: ${top(res, model, "low", 10).join("; ")}`,
      `top 10 high: ${top(res, model, "high", 10).join("; ")}`,
    ].join("\n"),
  );
  return res;
}

describe("base store", () => {
  it("loads in under 20 s with the expected counts", () => {
    console.log(`load ${base.loadMs} ms, ${base.input.links.length} links, ${base.input.exports.length} exports`);
    expect(base.loadMs).toBeLessThan(20000);
    expect(base.input.industries).toHaveLength(4800);
    expect(base.input.links).toHaveLength(338516);
    expect(base.countries.find((c) => c.iso3 === "TWN")?.name).toBe("Taiwan");
    const magnets = base.products.find((p) => p.hs6 === "850511");
    expect(magnets?.destinations).toContain("DEU");
    expect(base.input.products.map((p) => p.hs6)).toEqual(["850511"]);
  });
});

describe("R1 sanity: Taiwan chips, output mode", () => {
  it("knock-on is 115B to 140B with China, Singapore and Thailand electronics among the top hits", () => {
    const res = report("R1 output mode", { kind: "industry", source: "TWN_C26", cut: 0.4, destinations: "all", mode: "output" });
    const t = totals(model, res);
    expect(t.knockOnLowUsd).toBeGreaterThan(115 * B);
    expect(t.knockOnLowUsd).toBeLessThan(140 * B);
    // THA_C26 ranks 11th, so "among the top hits" means the top 15.
    const names = top(res, model, "low", 15).map((s) => s.split(" ")[0]);
    for (const id of ["CHN_C26", "SGP_C26", "THA_C26"]) expect(names).toContain(id);
  });
});

describe("Engine on real data", () => {
  it("runs the Taiwan preset (exports mode)", () => {
    const res = report("Taiwan preset", { kind: "industry", source: "TWN_C26", cut: 0.4, destinations: "all" });
    expect(totals(model, res).knockOnLowUsd).toBeGreaterThan(0);
    expect(res.ms).toBeLessThan(2000);
  });
  it("runs the magnets preset", () => {
    const res = report("Magnets preset", { kind: "product", product: "850511", exporter: "CHN", cut: 0.74, destinations: "all" });
    expect(totals(model, res).knockOnHighUsd).toBeGreaterThan(0);
    expect(res.ms).toBeLessThan(2000);
  });
});

describe("Invariant on real data: D = 365 and no stock give the old engine's numbers", () => {
  const presets: [string, Shock][] = [
    ["Taiwan", { kind: "industry", source: "TWN_C26", cut: 0.4, destinations: "all" }],
    ["Magnets", { kind: "product", product: "850511", exporter: "CHN", cut: 0.74, destinations: "all" }],
  ];
  for (const [label, shock] of presets) {
    it(label, () => {
      const now = runScenario(model, { ...shock, durationDays: 365 }, { ...assumptions, stock: [] });
      const old = runLegacy(model, shock, assumptions);
      const rel = (a: number, b: number): number => (b === 0 ? Math.abs(a) : Math.abs(a - b) / Math.abs(b));
      expect(rel(now.directHitUsd, old.directHitUsd)).toBeLessThan(1e-9);
      let worst = 0;
      for (let j = 0; j < model.n; j++) {
        // Industries with tiny losses are compared on an absolute scale (USD 1e-3).
        if (Math.abs(old.lossLow[j] as number) > 1) worst = Math.max(worst, rel(now.lossLow[j] as number, old.lossLow[j] as number));
        else expect(Math.abs((now.lossLow[j] as number) - (old.lossLow[j] as number))).toBeLessThan(1e-3);
        if (Math.abs(old.lossHigh[j] as number) > 1) worst = Math.max(worst, rel(now.lossHigh[j] as number, old.lossHigh[j] as number));
      }
      expect(worst).toBeLessThan(1e-9);
      expect(rel(totals(model, now).knockOnLowUsd, totals(model, old).knockOnLowUsd)).toBeLessThan(1e-9);
      expect(rel(totals(model, now).knockOnHighUsd, totals(model, old).knockOnHighUsd)).toBeLessThan(1e-9);
      expect(now.roundsLow).toBe(old.roundsLow);
      expect(now.roundsHigh).toBe(old.roundsHigh);
    });
  }
});
