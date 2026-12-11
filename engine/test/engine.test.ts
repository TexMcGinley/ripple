// Engine tests on a small hand-checked graph with neutral names.
// Countries H (home of the shock), A, B. Sectors X (parts), Y (assembly), Z (services).
import { describe, expect, it } from "vitest";
import type { Assumptions, CriticalPair } from "@ripple/shared";
import { buildModel, countryTotals, mainOrder, pathsTo, runScenario, topPaths, totals, type ModelInput } from "../src/index.js";

const none: Assumptions = { critical: [], substitution: [], endUse: [] };
const crit = (supplier: string, buyer: string): CriticalPair => ({ supplier, buyer, on: true, setBy: "default" });

function toy(opts: { feedback?: boolean; display?: boolean; tinyBuyer?: boolean } = {}): ModelInput {
  const industries = [
    { id: "H_X", country: "H", sector: "X", outputUsd: 100 },
    { id: "A_X", country: "A", sector: "X", outputUsd: 200 },
    { id: "A_Y", country: "A", sector: "Y", outputUsd: 400 },
    { id: "B_Y", country: "B", sector: "Y", outputUsd: 300 },
    { id: "B_Z", country: "B", sector: "Z", outputUsd: 500 },
    { id: "H_Y", country: "H", sector: "Y", outputUsd: 100 },
  ];
  const d = opts.display ?? true;
  const links = [
    { seller: "H_X", buyer: "A_X", valueUsd: 20, display: d },
    { seller: "H_X", buyer: "A_Y", valueUsd: 10, display: d },
    { seller: "H_X", buyer: "H_Y", valueUsd: 30, display: d },
    { seller: "A_X", buyer: "A_Y", valueUsd: 40, display: d },
    { seller: "A_X", buyer: "B_Y", valueUsd: 20, display: d },
    { seller: "A_Y", buyer: "B_Z", valueUsd: 8, display: d },
    { seller: "B_Y", buyer: "B_Z", valueUsd: 6, display: d },
  ];
  if (opts.feedback) links.push({ seller: "B_Z", buyer: "A_X", valueUsd: 5, display: d });
  if (opts.tinyBuyer) {
    industries.push({ id: "B_X", country: "B", sector: "X", outputUsd: 1 });
    links.push({ seller: "H_X", buyer: "B_X", valueUsd: 10, display: d });
  }
  return {
    industries,
    links,
    sectorInputs: [
      { buyer: "A_Y", sector: "X", valueUsd: 50 },
      { buyer: "B_Y", sector: "X", valueUsd: 40 },
      { buyer: "A_X", sector: "X", valueUsd: 100 },
    ],
    exports: [
      { industry: "H_X", country: "A", valueUsd: 50 },
      { industry: "H_X", country: "B", valueUsd: 10 },
    ],
    products: [
      {
        hs6: "000001", name: "widgets", exporter: "H", sourceSector: "X", endUseSourceSectors: ["X"],
        userSectors: ["Y"], flows: [
          { country: "A", valueUsd: 10, importerTotalUsd: 40 },
          { country: "ZZ", valueUsd: 4, importerTotalUsd: 8 },
        ],
      },
    ],
  };
}

const shock = { kind: "industry" as const, source: "H_X", cut: 0.5, destinations: "all" as const };

describe("industry shock, low end", () => {
  const model = buildModel(toy());
  const res = runScenario(model, shock, none);
  const at = (id: string) => model.indexOf.get(id) as number;

  it("direct hit is the cut times exports to the destinations", () => {
    expect(res.directHitUsd).toBeCloseTo(30);
  });

  it("first hop cuts only foreign buyers", () => {
    expect(res.firstHops.map((h) => [model.ids[h.buyer], h.lostUsd])).toEqual([
      ["A_X", 10],
      ["A_Y", 5],
    ]);
  });

  it("passes losses on round by round, recorded by order", () => {
    const o = (id: string) => Array.from(res.orders.slice(at(id) * 4, at(id) * 4 + 4));
    expect(o("A_X")).toEqual([10, 0, 0, 0]);
    expect(o("A_Y")[0]).toBeCloseTo(5);
    expect(o("A_Y")[1]).toBeCloseTo(2); // 40 * 10/200
    expect(o("B_Y")[1]).toBeCloseTo(1); // 20 * 10/200
    expect(o("B_Z")[1]).toBeCloseTo(0.1); // 8 * 5/400
    expect(o("B_Z")[2]).toBeCloseTo(0.06); // 8 * 2/400 + 6 * 1/300
    expect(res.lossLow[at("H_Y")]).toBe(0);
    expect(mainOrder(res, at("B_Y"))).toBe(2);
  });

  it("totals and country sums exclude the source", () => {
    const t = totals(model, res);
    expect(t.knockOnLowUsd).toBeCloseTo(10 + 7 + 1 + 0.16);
    const c = countryTotals(model, res);
    const b = c.find((r) => model.countryCodes[r.country] === "B");
    expect(b?.lossLowUsd).toBeCloseTo(1.16);
  });

  it("path contributions sum to the low-end loss when nothing is pruned", () => {
    for (const id of ["A_Y", "B_Y", "B_Z"]) {
      const { paths, otherShare } = pathsTo(model, res, at(id), 50);
      const sum = paths.reduce((a, p) => a + p.usd, 0);
      expect(sum).toBeCloseTo(res.lossLow[at(id)]);
      expect(otherShare).toBeCloseTo(0);
    }
    const { paths } = pathsTo(model, res, at("B_Z"), 5);
    expect(paths[0]?.chain.map((i) => model.ids[i])).toEqual(["H_X", "A_Y", "B_Z"]);
    expect(paths[0]?.usd).toBeCloseTo(0.1);
  });

  it("top paths overall are ranked by USD", () => {
    const top = topPaths(model, res, 3);
    expect(top.map((p) => p.chain.map((i) => model.ids[i]).join(">"))).toEqual(["H_X>A_X", "H_X>A_Y", "H_X>A_X>A_Y"]);
  });

  it("paths use every link, displayed or not", () => {
    const m2 = buildModel(toy({ display: false }));
    const r2 = runScenario(m2, shock, none);
    const { paths, otherShare } = pathsTo(m2, r2, m2.indexOf.get("A_Y") as number);
    expect(paths.length).toBe(2);
    expect(otherShare).toBeCloseTo(0);
  });

  it("paths longer than the depth limit stay in the other share", () => {
    const { otherShare } = pathsTo(model, res, at("B_Z"), 50, 0);
    expect(otherShare).toBeCloseTo(1); // B_Z has no first-hop shortfall, so no path of length 0
  });
});

describe("high end and assumptions", () => {
  const model = buildModel(toy());
  const at = (id: string) => model.indexOf.get(id) as number;

  it("without critical inputs both ends are equal", () => {
    const res = runScenario(model, shock, none);
    for (let j = 0; j < model.n; j++) expect(res.lossHigh[j]).toBeCloseTo(res.lossLow[j]);
  });

  it("critical input share drives the high end", () => {
    const res = runScenario(model, shock, { ...none, critical: [crit("X", "Y")] });
    // Round 1: A_Y loses 5 of its 50 of X inputs -> 10% of 400 = 40.
    // Round 2: A_X passes 40 * 10/200 = 2 more X -> 7/50 = 14% -> 56.
    expect(res.orders[at("A_Y") * 4]).toBeCloseTo(5); // orders are low end only
    expect(res.lossHigh[at("A_Y")]).toBeCloseTo(56);
    expect(res.criticalKeys[res.highReason[at("A_Y")]]).toBe("X");
    expect(res.highReason[at("B_Z")]).toBe(-1);
  });

  it("a sector is never critical for itself", () => {
    const res = runScenario(model, shock, { ...none, critical: [crit("X", "X")] });
    expect(res.lossHigh[at("A_X")]).toBeCloseTo(res.lossLow[at("A_X")]);
  });

  it("substitution share reduces shortfalls as they enter a buyer", () => {
    const res = runScenario(model, shock, { ...none, substitution: [{ supplier: "X", buyer: "Y", share: 0.5 }] });
    expect(res.orders[at("A_Y") * 4]).toBeCloseTo(2.5);
    expect(res.orders[at("A_Y") * 4 + 1]).toBeCloseTo(1); // 2 * (1 - 0.5)
  });

  it("caps a loss at the buyer's output", () => {
    const m = buildModel(toy({ tinyBuyer: true }));
    const res = runScenario(m, { ...shock, cut: 1 }, none);
    expect(res.lossLow[m.indexOf.get("B_X") as number]).toBeCloseTo(1);
  });

  it("handles feedback loops and converges", () => {
    const m = buildModel(toy({ feedback: true }));
    const res = runScenario(m, shock, none);
    const ax = m.indexOf.get("A_X") as number;
    expect(res.orders[ax * 4 + 2]).toBeCloseTo(5 * (0.1 / 500), 8);
    expect(res.roundsLow).toBeLessThan(30);
  });

  it("output mode cuts every buyer and sizes the direct hit from output", () => {
    const res = runScenario(model, { ...shock, mode: "output" }, none);
    expect(res.directHitUsd).toBeCloseTo(50);
    expect(res.lossLow[at("H_Y")]).toBeCloseTo(15);
  });

  it("runaway guard limits the critical rule to rounds 1 to 3", () => {
    const m = buildModel({
      ...toy(),
      sectorInputs: [
        { buyer: "A_Y", sector: "X", valueUsd: 5 },
        { buyer: "B_Y", sector: "X", valueUsd: 1 },
        { buyer: "H_Y", sector: "X", valueUsd: 1 },
      ],
    });
    const res = runScenario(m, { ...shock, cut: 1, mode: "output" }, { ...none, critical: [crit("X", "Y")] });
    expect(res.runawayGuard).toBe(true);
  });
});

describe("reallocation fix", () => {
  const model = buildModel(toy());
  const at = (id: string) => model.indexOf.get(id) as number;

  it("moves lost supply within the caps", () => {
    const res = runScenario(model, shock, none, { kind: "move", from: "A_Y", to: "A_X", amountUsd: 3 });
    expect(res.fix?.capUsd).toBeCloseTo(5); // min(lost to A_X 10, remaining to A_Y 10 - 5)
    expect(res.fix?.appliedUsd).toBeCloseTo(3);
    expect(res.orders[at("A_X") * 4]).toBeCloseTo(7);
    expect(res.orders[at("A_Y") * 4]).toBeCloseTo(8);
  });

  it("caps the amount and propagates the new hit", () => {
    const base = runScenario(model, shock, none);
    const res = runScenario(model, shock, none, { kind: "move", from: "A_Y", to: "A_X", amountUsd: 100 });
    expect(res.fix?.appliedUsd).toBeCloseTo(5);
    expect(res.lossLow[at("B_Z")]).toBeGreaterThan(base.lossLow[at("B_Z")]);
  });
});

describe("product shock", () => {
  const model = buildModel(toy());
  const at = (id: string) => model.indexOf.get(id) as number;
  const p = { kind: "product" as const, product: "000001", exporter: "H", cut: 0.5, destinations: "all" as const };

  it("direct hit counts every destination, first hop goes to user sectors", () => {
    const res = runScenario(model, p, none);
    expect(res.directHitUsd).toBeCloseTo(7); // 0.5 * (10 + 4); ZZ is outside the model
    expect(res.firstHops.map((h) => [model.ids[h.buyer], h.lostUsd])).toEqual([["A_Y", 5]]);
  });

  it("the product is its own critical input", () => {
    const res = runScenario(model, p, { ...none, critical: [crit("HS:000001", "Y")] });
    expect(res.lossHigh[at("A_Y")]).toBeCloseTo(0.125 * 400); // 5 lost of 40 imported
    expect(res.criticalKeys[res.highReason[at("A_Y")]]).toBe("HS:000001");
  });

  it("custom end-use shares replace the default weights", () => {
    const res = runScenario(model, p, { ...none, endUse: [{ product: "000001", shares: [{ sector: "X", share: 1 }] }] });
    expect(res.firstHops.map((h) => model.ids[h.buyer])).toEqual(["A_X"]);
  });
});
