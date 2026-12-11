// Trace upstream (spec A2): one Cypher query per expansion on the scenario
// file; routes carry the day their shortage starts.
import { describe, expect, it } from "vitest";
import { UPSTREAM_SHOWN_QUERY } from "../src/scenario/service.js";
import { FIXTURE_ASSUMPTIONS, fixtureShock, makeService } from "./helpers.js";

describe("trace upstream", () => {
  it("lists the largest suppliers into an industry, the shock marked, down to the source", async () => {
    const ctx = makeService();
    try {
      const results = await ctx.service.create({
        name: "Aland upstream",
        shock: { ...fixtureShock(), durationDays: 90 },
        assumptions: FIXTURE_ASSUMPTIONS,
      });
      const id = results.scenario.id;

      // BBB_Z buys from BBB_Y only.
      const z = await ctx.service.upstream(id, "BBB_Z");
      expect(z.cypher.query).toBe(UPSTREAM_SHOWN_QUERY);
      expect(z.cypher.params).toEqual({ target: "BBB_Z" });
      // The shown query reads names and rounded USD, in the tree's order (run B4, T5).
      const shown = await ctx.service.cypher(id, z.cypher.query, z.cypher.params);
      expect(shown.error).toBeUndefined();
      expect(shown.columns).toEqual(["supplier", "usdLost", "id"]);
      expect(shown.rows.map((row) => row.id)).toEqual(z.suppliers.map((s) => s.id));
      expect(shown.rows[0]?.usdLost).toBe(Math.round(z.suppliers[0]?.usdLow ?? 0));
      expect(String(shown.rows[0]?.supplier)).toMatch(/ vehicles$/);
      expect(z.suppliers.map((s) => s.id)).toEqual(["BBB_Y"]);
      expect(z.suppliers[0]?.shock).toBe(false);
      expect(z.suppliers[0]?.usdLow).toBeGreaterThan(1e4);
      expect(z.suppliers[0]?.name).toBe("vehicles");

      // BBB_Y gets the shock directly (SHOCK_LINK) and through BBB_X.
      const y = await ctx.service.upstream(id, "BBB_Y");
      expect(y.suppliers.length).toBeLessThanOrEqual(3);
      const shock = y.suppliers.find((s) => s.shock);
      expect(shock?.id).toBe("AAA_X");
      expect(shock?.firstShortDay).toBe(0);
      for (let k = 1; k < y.suppliers.length; k++) {
        expect(y.suppliers[k - 1]!.usdLow).toBeGreaterThanOrEqual(y.suppliers[k]!.usdLow);
      }
    } finally {
      await ctx.cleanup();
    }
  }, 60_000);

  it("gives each route the day its shortage starts", async () => {
    const ctx = makeService();
    try {
      const results = await ctx.service.create({
        name: "Aland routes",
        shock: { ...fixtureShock(), durationDays: 90 },
        assumptions: FIXTURE_ASSUMPTIONS,
      });
      const detail = await ctx.service.hit(results.scenario.id, "BBB_Z");
      // No stock in the fixture assumptions: every route starts on day 0.
      expect(detail.paths.length).toBeGreaterThan(0);
      for (const path of detail.paths) expect(path.startDay).toBe(0);
    } finally {
      await ctx.cleanup();
    }
  }, 60_000);
});
