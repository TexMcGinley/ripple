// Time model (docs/engine-cypher-spec.md section 3): shock duration, days of
// stock per hop, rate-weighted windows, pruning, and the invariant that
// D = 365 with no stock gives the old engine's numbers.
import { describe, expect, it } from "vitest";
import type { Assumptions, CriticalPair, Fix, Shock, StockRule } from "@ripple/shared";
import { buildModel, pathsTo, runScenario, topPaths, totals, type EngineResult, type ModelInput } from "../src/index.js";
import { runScenario as runLegacy } from "./legacy-run.js";

const none: Assumptions = { critical: [], substitution: [], endUse: [] };
const crit = (supplier: string, buyer: string): CriticalPair => ({ supplier, buyer, on: true, setBy: "default" });
const rule = (supplier: string, buyer: string, days: number): StockRule => ({
  supplier, buyer, days, source: "test", year: null, placeholder: true, setBy: "default",
});

/** Same graph as engine.test.ts. */
function toy(opts: { feedback?: boolean; tinyBuyer?: boolean } = {}): ModelInput {
  const industries = [
    { id: "H_X", country: "H", sector: "X", outputUsd: 100 },
    { id: "A_X", country: "A", sector: "X", outputUsd: 200 },
    { id: "A_Y", country: "A", sector: "Y", outputUsd: 400 },
    { id: "B_Y", country: "B", sector: "Y", outputUsd: 300 },
    { id: "B_Z", country: "B", sector: "Z", outputUsd: 500 },
    { id: "H_Y", country: "H", sector: "Y", outputUsd: 100 },
  ];
  const links = [
    { seller: "H_X", buyer: "A_X", valueUsd: 20, display: true },
    { seller: "H_X", buyer: "A_Y", valueUsd: 10, display: true },
    { seller: "H_X", buyer: "H_Y", valueUsd: 30, display: true },
    { seller: "A_X", buyer: "A_Y", valueUsd: 40, display: true },
    { seller: "A_X", buyer: "B_Y", valueUsd: 20, display: true },
    { seller: "A_Y", buyer: "B_Z", valueUsd: 8, display: true },
    { seller: "B_Y", buyer: "B_Z", valueUsd: 6, display: true },
  ];
  if (opts.feedback) links.push({ seller: "B_Z", buyer: "A_X", valueUsd: 5, display: true });
  if (opts.tinyBuyer) {
    industries.push({ id: "B_X", country: "B", sector: "X", outputUsd: 1 });
    links.push({ seller: "H_X", buyer: "B_X", valueUsd: 10, display: true });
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

/** A straight chain C0 -> C1 -> ... -> C5, each sector its own, outputs 100, links 50. */
function chain(): ModelInput {
  const industries = [0, 1, 2, 3, 4, 5].map((k) => ({
    id: `${k === 0 ? "H" : "A"}_S${k}`, country: k === 0 ? "H" : "A", sector: `S${k}`, outputUsd: 100,
  }));
  const links = [0, 1, 2, 3, 4].map((k) => ({
    seller: industries[k]!.id, buyer: industries[k + 1]!.id, valueUsd: 50, display: true,
  }));
  return {
    industries,
    links,
    sectorInputs: [],
    exports: [{ industry: "H_S0", country: "A", valueUsd: 50 }],
    products: [],
  };
}

/** Source P feeds M1 (sector Q) and M2 (sector R); both feed E (sector T), which feeds F (sector U). */
function diamond(): ModelInput {
  return {
    industries: [
      { id: "H_P", country: "H", sector: "P", outputUsd: 100 },
      { id: "A_Q", country: "A", sector: "Q", outputUsd: 100 },
      { id: "A_R", country: "A", sector: "R", outputUsd: 100 },
      { id: "A_T", country: "A", sector: "T", outputUsd: 100 },
      { id: "A_U", country: "A", sector: "U", outputUsd: 100 },
    ],
    links: [
      { seller: "H_P", buyer: "A_Q", valueUsd: 40, display: true },
      { seller: "H_P", buyer: "A_R", valueUsd: 20, display: true },
      { seller: "A_Q", buyer: "A_T", valueUsd: 50, display: true },
      { seller: "A_R", buyer: "A_T", valueUsd: 50, display: true },
      { seller: "A_T", buyer: "A_U", valueUsd: 50, display: true },
    ],
    sectorInputs: [],
    exports: [{ industry: "H_P", country: "A", valueUsd: 60 }],
    products: [],
  };
}

const shock: Shock = { kind: "industry", source: "H_X", cut: 0.5, destinations: "all" };

function expectRel(actual: number, expected: number, rel = 1e-9): void {
  const scale = Math.max(Math.abs(expected), 1e-12);
  expect(Math.abs(actual - expected) / scale).toBeLessThanOrEqual(rel);
}

function expectArraysRel(a: ArrayLike<number>, b: ArrayLike<number>, rel = 1e-9): void {
  expect(a.length).toBe(b.length);
  for (let k = 0; k < a.length; k++) {
    const x = a[k] as number;
    const y = b[k] as number;
    if (Math.abs(y) < 1e-12) expect(Math.abs(x)).toBeLessThan(1e-9);
    else expectRel(x, y, rel);
  }
}

describe("invariant: D = 365 and no stock give the old engine's numbers", () => {
  const cases: { name: string; input: ModelInput; shock: Shock; a: Assumptions; fix?: Fix }[] = [
    { name: "industry, no assumptions", input: toy(), shock, a: none },
    { name: "industry, critical input", input: toy(), shock, a: { ...none, critical: [crit("X", "Y")] } },
    { name: "industry, substitution", input: toy(), shock, a: { ...none, substitution: [{ supplier: "X", buyer: "Y", share: 0.5 }] } },
    { name: "feedback loop", input: toy({ feedback: true }), shock, a: { ...none, critical: [crit("X", "Y")] } },
    { name: "capped buyer", input: toy({ tinyBuyer: true }), shock: { ...shock, cut: 1 }, a: none },
    { name: "output mode", input: toy(), shock: { ...shock, mode: "output" }, a: { ...none, critical: [crit("X", "Y")] } },
    {
      name: "product shock",
      input: toy(),
      shock: { kind: "product", product: "000001", exporter: "H", cut: 0.5, destinations: "all" },
      a: { ...none, critical: [crit("HS:000001", "Y"), crit("X", "Y")] },
    },
    { name: "fix", input: toy(), shock, a: none, fix: { kind: "move", from: "A_Y", to: "A_X", amountUsd: 3 } },
    { name: "explicit 365 days and zero stock", input: toy(), shock: { ...shock, durationDays: 365 }, a: { ...none, stock: [rule("*", "*", 0)] } },
  ];

  for (const c of cases) {
    it(c.name, () => {
      const model = buildModel(c.input);
      const now = runScenario(model, c.shock, c.a, c.fix ?? null);
      const old = runLegacy(model, c.shock, c.a, c.fix ?? null);
      expectRel(now.directHitUsd, old.directHitUsd);
      expectArraysRel(now.lossLow, old.lossLow);
      expectArraysRel(now.lossHigh, old.lossHigh);
      expectArraysRel(now.orders, old.orders);
      expectArraysRel(now.linkLossLow, old.linkLossLow);
      expectArraysRel(now.linkLossHigh, old.linkLossHigh);
      expect(Array.from(now.highReason)).toEqual(Array.from(old.highReason));
      expect(now.roundsLow).toBe(old.roundsLow);
      expect(now.roundsHigh).toBe(old.roundsHigh);
      expect(now.runawayGuard).toBe(old.runawayGuard);
      if (old.fix) {
        expectRel(now.fix?.appliedUsd ?? 0, old.fix.appliedUsd);
        expectRel(now.fix?.capUsd ?? 0, old.fix.capUsd);
      }
    });
  }
});

describe("shock duration without stock", () => {
  it("scales every USD value by D / 365", () => {
    const model = buildModel(toy());
    const a = { ...none, critical: [crit("X", "Y")] };
    const year = runScenario(model, shock, a);
    const short = runScenario(model, { ...shock, durationDays: 73 }, a);
    expectRel(short.directHitUsd, year.directHitUsd * 0.2);
    for (let j = 0; j < model.n; j++) {
      expect(short.lossLow[j]).toBeCloseTo((year.lossLow[j] as number) * 0.2, 9);
      expect(short.lossHigh[j]).toBeCloseTo((year.lossHigh[j] as number) * 0.2, 9);
    }
    const at = model.indexOf.get("A_Y") as number;
    expect(short.windowLow[at]).toBeCloseTo(73);
  });

  it("reads the fix amount as USD during the shock", () => {
    const model = buildModel(toy());
    const res = runScenario(model, { ...shock, durationDays: 73 }, none, { kind: "move", from: "A_Y", to: "A_X", amountUsd: 0.6 });
    expect(res.fix?.capUsd).toBeCloseTo(1); // 5 a year, a fifth of a year
    expect(res.fix?.appliedUsd).toBeCloseTo(0.6);
    const ax = model.indexOf.get("A_X") as number;
    expect(res.orders[ax * 4]).toBeCloseTo((10 - 3) * 0.2); // 3 a year moved away from A_X
  });
});

describe("days of stock", () => {
  const model = buildModel(chain());
  const at = (k: number) => model.indexOf.get(`A_S${k}`) as number;
  const chainShock: Shock = { kind: "industry", source: "H_S0", cut: 1, destinations: "all", durationDays: 100 };
  const res = runScenario(model, chainShock, { ...none, stock: [rule("*", "*", 30)] });

  it("each hop eats its own stock: windows 70, 40, 10 days", () => {
    expect(res.windowLow[at(1)]).toBeCloseTo(70);
    expect(res.windowLow[at(2)]).toBeCloseTo(40);
    expect(res.windowLow[at(3)]).toBeCloseTo(10);
  });

  it("loss is the daily rate times the window", () => {
    expect(res.lossLow[at(1)]).toBeCloseTo((50 / 365) * 70, 9); // 50 a year lost
    expect(res.lossLow[at(2)]).toBeCloseTo((25 / 365) * 40, 9); // half of C1's output goes to C2
    expect(res.lossLow[at(3)]).toBeCloseTo((12.5 / 365) * 10, 9);
    expect(res.orders[at(3) * 4 + 2]).toBeCloseTo((12.5 / 365) * 10, 9);
  });

  it("long chains die out once windows reach 0, and the run stops", () => {
    expect(res.lossLow[at(4)]).toBe(0);
    expect(res.lossLow[at(5)]).toBe(0);
    expect(res.roundsLow).toBe(4);
  });

  it("the direct hit covers the shock only", () => {
    expect(res.directHitUsd).toBeCloseTo((50 * 100) / 365, 9);
  });

  it("a first hop whose stock outlasts the shock loses nothing", () => {
    const r = runScenario(model, chainShock, { ...none, stock: [rule("S0", "*", 100)] });
    expect(totals(model, r).knockOnLowUsd).toBe(0);
    // Nothing to pass on: the run stops after one step instead of running to the cap.
    expect(r.roundsLow).toBe(1);
    expect(r.roundsHigh).toBe(1);
  });

  it("supplier overrides beat the buyer default", () => {
    const r = runScenario(model, chainShock, { ...none, stock: [rule("*", "*", 30), rule("S1", "*", 5)] });
    expect(r.windowLow[at(2)]).toBeCloseTo(65); // 70 minus 5 days of C1's goods
    expect(r.windowLow[at(3)]).toBeCloseTo(35);
  });

  it("paths carry the window left at their end", () => {
    const { paths } = pathsTo(model, res, at(3), 5);
    expect(paths[0]?.usd).toBeCloseTo(res.lossLow[at(3)] as number, 9);
    const top = topPaths(model, res, 10);
    expect(top.length).toBe(3); // paths to C4 and C5 carry nothing
  });
});

describe("first day short", () => {
  // H_S0 feeds A_S1 and A_S2; A_S1 feeds A_S2 too, so A_S2 is hit twice:
  // first hop (window 70) and second hop (window 40).
  const model = buildModel({
    industries: [
      { id: "H_S0", country: "H", sector: "S0", outputUsd: 100 },
      { id: "A_S1", country: "A", sector: "S1", outputUsd: 100 },
      { id: "A_S2", country: "A", sector: "S2", outputUsd: 100 },
    ],
    links: [
      { seller: "H_S0", buyer: "A_S1", valueUsd: 50, display: true },
      { seller: "H_S0", buyer: "A_S2", valueUsd: 10, display: true },
      { seller: "A_S1", buyer: "A_S2", valueUsd: 50, display: true },
    ],
    sectorInputs: [],
    exports: [{ industry: "H_S0", country: "A", valueUsd: 60 }],
    products: [],
  });
  const at = (id: string) => model.indexOf.get(id) as number;
  const s: Shock = { kind: "industry", source: "H_S0", cut: 1, destinations: "all", durationDays: 100 };
  const res = runScenario(model, s, { ...none, stock: [rule("*", "*", 30)] });

  it("is the earliest start over all of an industry's losses", () => {
    expect(res.firstShortDay[at("A_S1")]).toBeCloseTo(30, 9);
    expect(res.firstShortDay[at("A_S2")]).toBeCloseTo(30, 9);
  });

  it("comes before the loss-weighted start when later hops add loss", () => {
    const window = (10 * 70 + 25 * 40) / 35;
    expect(res.windowLow[at("A_S2")]).toBeCloseTo(window, 9);
    expect(100 - window).toBeGreaterThan(res.firstShortDay[at("A_S2")] as number);
  });

  it("records each round's REACHED industries and their main incoming link", () => {
    const [r1, r2] = res.rounds;
    expect(r1?.reachedCount).toBe(2);
    expect(r1?.reached.map((x) => model.ids[x.industry])).toEqual(["A_S1", "A_S2"]);
    expect(r1?.reached.every((x) => x.via === at("H_S0"))).toBe(true);
    expect(r1?.reached[0]?.usdLow).toBeCloseTo((50 / 365) * 70, 9);
    expect(r2?.reached.map((x) => model.ids[x.industry])).toEqual(["A_S2"]);
    expect(r2?.reached[0]?.via).toBe(at("A_S1"));
    expect(r2?.reached[0]?.usdLow).toBeCloseTo((25 / 365) * 40, 9);
    // No critical inputs here, so the high end adds the same as the low end.
    expect(r2?.reached[0]?.usdHigh).toBeCloseTo((25 / 365) * 40, 9);
  });

  it("is 0 for industries with no loss and for the source", () => {
    expect(res.firstShortDay[at("H_S0")]).toBe(0);
    const whole = runScenario(model, { ...s, durationDays: 365 }, none);
    expect(whole.firstShortDay[at("A_S2")]).toBe(0); // no stock: short from day 0
  });
});

describe("main incoming link", () => {
  // Industries that sell to themselves: A_S2's own sales carry more than
  // A_S1's, yet the main link shown is A_S1. A_S1 is only fed by itself in round 2.
  const model = buildModel({
    industries: [
      { id: "H_S0", country: "H", sector: "S0", outputUsd: 100 },
      { id: "A_S1", country: "A", sector: "S1", outputUsd: 100 },
      { id: "A_S2", country: "A", sector: "S2", outputUsd: 100 },
    ],
    links: [
      { seller: "H_S0", buyer: "A_S1", valueUsd: 50, display: true },
      { seller: "H_S0", buyer: "A_S2", valueUsd: 40, display: true },
      { seller: "A_S1", buyer: "A_S1", valueUsd: 20, display: true },
      { seller: "A_S1", buyer: "A_S2", valueUsd: 10, display: true },
      { seller: "A_S2", buyer: "A_S2", valueUsd: 90, display: true },
    ],
    sectorInputs: [],
    exports: [{ industry: "H_S0", country: "A", valueUsd: 90 }],
    products: [],
  });
  const at = (id: string) => model.indexOf.get(id) as number;
  const res = runScenario(model, { kind: "industry", source: "H_S0", cut: 1, destinations: "all", durationDays: 100 }, none);
  const round2 = res.rounds[1]?.reached ?? [];
  const viaOf = (id: string) => round2.find((x) => x.industry === at(id))?.via;

  it("prefers another industry over the industry's own sales", () => {
    expect(viaOf("A_S2")).toBe(at("A_S1"));
  });

  it("keeps the industry itself when it was its only sender", () => {
    expect(viaOf("A_S1")).toBe(at("A_S1"));
  });
});

describe("rate-weighted windows where paths meet", () => {
  const model = buildModel(diamond());
  const at = (id: string) => model.indexOf.get(id) as number;
  const s: Shock = { kind: "industry", source: "H_P", cut: 1, destinations: "all", durationDays: 100 };
  const stock = [rule("P", "Q", 10), rule("P", "R", 40), rule("*", "U", 20)];
  const res = runScenario(model, s, { ...none, stock });

  it("a node fed by two paths gets the rate-weighted window", () => {
    // M1 (Q) loses 40/yr for 90 days; M2 (R) loses 20/yr for 60 days.
    // E gets 20/yr from M1 (window 90) and 10/yr from M2 (window 60).
    const window = (20 * 90 + 10 * 60) / 30;
    expect(res.windowLow[at("A_T")]).toBeCloseTo(window, 9);
    expect(res.lossLow[at("A_T")]).toBeCloseTo((20 * 90 + 10 * 60) / 365, 9);
  });

  it("passes the weighted window on, minus the next stock", () => {
    // E loses 30/yr and passes half of it to F: 15/yr for (80 - 20) days.
    expect(res.windowLow[at("A_U")]).toBeCloseTo(60, 9);
    expect(res.lossLow[at("A_U")]).toBeCloseTo((15 * 60) / 365, 9);
  });
});

describe("pruning threshold", () => {
  const model = buildModel(toy());
  const exact = runScenario(model, shock, none);

  it("threshold 0 is exact", () => {
    expect(exact.untracedLowUsd).toBe(0);
    expect(exact.thresholdUsd).toBe(0);
  });

  it("deltas at or below the threshold are counted but not passed on", () => {
    const pruned: EngineResult = runScenario(model, shock, none, null, { thresholdUsd: 6 });
    const ax = model.indexOf.get("A_X") as number;
    const ay = model.indexOf.get("A_Y") as number;
    const by = model.indexOf.get("B_Y") as number;
    expect(pruned.lossLow[ax]).toBeCloseTo(10); // above 6: spreads
    expect(pruned.orders[ay * 4]).toBeCloseTo(5); // 5 stays, untraced
    expect(pruned.lossLow[by]).toBeCloseTo(1); // reached from A_X
    expect(pruned.rounds[0]?.untracedLowUsd).toBeCloseTo(5);
    expect(pruned.rounds[0]?.frontierLow).toBe(1);
  });
});
