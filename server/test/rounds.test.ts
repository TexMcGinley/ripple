// GET /api/scenarios/:id/rounds: rounds with their REACHED lists, read with
// Cypher from the scenario file; progress carries the same lists while a run is open.
import { describe, expect, it } from "vitest";
import type { ReachedIndustry, RoundReach } from "@ripple/shared";
import { completeRounds, firstStepOf, focusChains, ROUND_INFO_QUERY, ROUND_UPSTREAM_QUERY, type RoundRead } from "../src/scenario/reach.js";
import { FIXTURE_ASSUMPTIONS, fixtureShock, makeService } from "./helpers.js";

function hit(id: string, usdLow: number, via: string): ReachedIndustry {
  return { id, name: id, countryName: "Aland", usdLow, usdHigh: usdLow, via };
}

function round(n: number, reached: ReachedIndustry[]): RoundReach {
  return { n, reachedCount: reached.length, addedLowUsd: 0, industriesHit: reached.length, lowSoFarUsd: 0, untracedLowUsd: 0, reached };
}

describe("rounds of a run", () => {
  it("reads every round's REACHED industries from the scenario file", async () => {
    const ctx = makeService();
    try {
      const results = await ctx.service.create({
        name: "Aland rounds",
        shock: { ...fixtureShock(), durationDays: 90 },
        assumptions: FIXTURE_ASSUMPTIONS,
        runId: "rounds-run",
      });
      const rounds = await ctx.service.rounds(results.scenario.id);
      expect(rounds.length).toBe(results.engine.rounds.length);
      expect(rounds[0]?.n).toBe(1);
      const first = rounds[0]?.reached ?? [];
      expect(first.length).toBeGreaterThan(0);
      expect(first.every((x) => x.via === "AAA_X")).toBe(true);
      expect(first[0]?.name).not.toBe(first[0]?.id);
      // Largest first.
      for (let k = 1; k < first.length; k++) expect(first[k - 1]!.usdLow).toBeGreaterThanOrEqual(first[k]!.usdLow);
      expect(rounds[0]?.reachedCount).toBeGreaterThanOrEqual(first.length);

      // Every reached industry has its full chain back to the shock, and the
      // hover-card fields come from the scenario file.
      const byId = new Map<string, ReachedIndustry>();
      for (const round of rounds) for (const x of round.reached) byId.set(x.id, x);
      for (const x of byId.values()) {
        expect(typeof x.lossLowUsd).toBe("number");
        expect(x.lossLowUsd).toBeGreaterThan(0);
        expect(x.lossHighUsd).toBeGreaterThanOrEqual(x.lossLowUsd ?? 0);
        expect(x.lossLowPct).toBeGreaterThan(0);
        expect(x.firstShortDay === null || typeof x.firstShortDay === "number").toBe(true);
        let at = x;
        for (let guard = 0; at.via !== "AAA_X" && guard < 40; guard++) {
          const parent = byId.get(at.via);
          expect(parent, `missing parent ${at.via} of ${at.id}`).toBeDefined();
          at = parent as ReachedIndustry;
        }
        expect(at.via).toBe("AAA_X");
      }

      // The progress record kept every round's list too.
      const progress = ctx.service.progress("rounds-run");
      expect(progress?.stage).toBe("done");
      expect(progress?.rounds.map((r) => r.n)).toEqual(rounds.map((r) => r.n));
      expect(progress?.rounds[0]?.reached.map((x) => x.id)).toEqual(first.map((x) => x.id));
    } finally {
      await ctx.cleanup();
    }
  }, 60_000);

  it("returns an empty list for a file without REACHED relationships", async () => {
    const ctx = makeService({ engine: "typescript" });
    try {
      const results = await ctx.service.create({
        name: "Aland old style",
        shock: fixtureShock(),
        assumptions: FIXTURE_ASSUMPTIONS,
      });
      expect(await ctx.service.rounds(results.scenario.id)).toEqual([]);
    } finally {
      await ctx.cleanup();
    }
  }, 60_000);
});

describe("completing the ripple tree", () => {
  it("adds a missing supplier from its largest stored lost link upstream", async () => {
    const upstream: Record<string, { via: string; usd: number; shock: boolean }> = {
      M1: { via: "AAA_X", usd: 5e6, shock: false },
      M2: { via: "M1", usd: 3e6, shock: false },
    };
    const read: RoundRead = async (query) => {
      if (query === ROUND_UPSTREAM_QUERY) {
        return { rows: Object.entries(upstream).map(([id, link]) => ({ id, ...link })) };
      }
      if (query === ROUND_INFO_QUERY) {
        return { rows: [{ id: "BBB_Y", lowUsd: 8e8, highUsd: 1.6e9, lowPct: 0.1, highPct: 0.2, fsd: 9, o1: 0, o2: 3e8, o3: 0 }] };
      }
      return { rows: [] };
    };
    const rounds = [
      round(1, [hit("BBB_Y", 2e7, "AAA_X")]),
      round(2, [hit("BBB_Z", 1e7, "M1")]),
      round(3, [hit("AAA_Z", 5e6, "M2")]),
    ];
    const names = new Map([
      ["BBB_Y", { name: "vehicles", countryName: "Borduria" }],
      ["BBB_Z", { name: "services", countryName: "Borduria" }],
      ["AAA_Z", { name: "services", countryName: "Aland" }],
      ["M1", { name: "parts", countryName: "Bland" }],
      ["M2", { name: "parts", countryName: "Cland" }],
    ]);
    const done = await completeRounds(rounds, "AAA_X", read, names);

    const added = done.flatMap((r) => r.reached).filter((x) => x.added);
    expect(added.map((x) => x.id).sort()).toEqual(["M1", "M2"]);
    // M1 sits one ring inside the node it supplied, M2 one inside M1.
    expect(done[0]?.reached.find((x) => x.id === "M1")?.via).toBe("AAA_X");
    expect(done[1]?.reached.find((x) => x.id === "M2")?.via).toBe("M1");
    // Output and first short day are merged onto stored nodes.
    const y = done[0]?.reached.find((x) => x.id === "BBB_Y");
    expect([y?.lossLowUsd, y?.lossHighUsd, y?.lossLowPct, y?.lossHighPct]).toEqual([8e8, 1.6e9, 0.1, 0.2]);
    expect(done[0]?.reached.find((x) => x.id === "BBB_Y")?.firstShortDay).toBe(9);
    // The first step with a loss comes from the per-step USD.
    expect(y?.firstStep).toBe(2);
  });

  it("leaves a gap when no stored link exists, so no line gets a missing end", async () => {
    const read: RoundRead = async () => ({ rows: [] });
    const rounds = [round(1, [hit("BBB_Y", 2e7, "AAA_X")]), round(2, [hit("BBB_Z", 1e7, "GONE")])];
    const done = await completeRounds(rounds, "AAA_X", read, new Map());
    expect(done.flatMap((r) => r.reached).some((x) => x.added)).toBe(false);
    expect(done[1]?.reached.map((x) => x.id)).toEqual(["BBB_Z"]);
  });
});

describe("first step hit", () => {
  it("is the first of steps 1 to 3 with a loss, else 4 (step 4 or later)", () => {
    expect(firstStepOf(1, 0, 0)).toBe(1);
    expect(firstStepOf(0, 0, 5)).toBe(3);
    expect(firstStepOf(0, 0, 0)).toBe(4);
  });
});

describe("country focus chains", () => {
  const names = new Map([["CCC_Y", { name: "vehicles", countryName: "Cland" }]]);

  it("follows the largest stored lost link up to the shock", async () => {
    const upstream: Record<string, { via: string; usd: number; shock: boolean }> = {
      CCC_Y: { via: "BBB_Y", usd: 4e6, shock: false },
      BBB_Y: { via: "AAA_X", usd: 9e6, shock: true },
    };
    const read: RoundRead = async (query, params) => {
      if (query === ROUND_UPSTREAM_QUERY) {
        const ids = (params?.ids as string[]) ?? [];
        return { rows: ids.filter((id) => upstream[id]).map((id) => ({ id, ...upstream[id] })) };
      }
      if (query === ROUND_INFO_QUERY) return { rows: [{ id: "CCC_Y", lowUsd: 5e6, highUsd: 7e6, lowPct: 0.01, highPct: 0.02, fsd: 50, o1: 0, o2: 0, o3: 1e6 }] };
      return { rows: [] };
    };
    const [entry] = await focusChains(["CCC_Y"], "AAA_X", read, names);
    expect(entry?.chain.map((x) => [x.id, x.via])).toEqual([
      ["CCC_Y", "BBB_Y"],
      ["BBB_Y", "AAA_X"],
    ]);
    expect(entry?.chain.every((x) => x.added)).toBe(true);
    expect(entry?.chain[0]?.firstStep).toBe(3);
    expect(entry?.chain[0]?.countryName).toBe("Cland");
  });

  it("leaves out a chain that loops or has no stored link", async () => {
    const upstream: Record<string, { via: string; usd: number; shock: boolean }> = {
      L1: { via: "L2", usd: 2e6, shock: false },
      L2: { via: "L1", usd: 2e6, shock: false },
    };
    const read: RoundRead = async (query, params) => {
      if (query === ROUND_UPSTREAM_QUERY) {
        const ids = (params?.ids as string[]) ?? [];
        return { rows: ids.filter((id) => upstream[id]).map((id) => ({ id, ...upstream[id] })) };
      }
      return { rows: [] };
    };
    const chains = await focusChains(["L1", "NONE"], "AAA_X", read, new Map());
    expect(chains.map((entry) => entry.chain.length)).toEqual([0, 0]);
  });
});
