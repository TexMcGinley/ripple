import { describe, expect, it } from "vitest";
import { FIXTURE_ASSUMPTIONS, fixtureShock, makeService } from "./helpers.js";

describe("flows and parameterized cypher", () => {
  it("lists an industry's exports by destination, largest first, without its own country", async () => {
    const ctx = makeService();
    try {
      const rows = ctx.service.flows({ source: "AAA_X" });
      expect(rows.every((r) => r.country !== "AAA" && r.valueUsd > 0)).toBe(true);
      expect(rows.map((r) => r.valueUsd)).toEqual([...rows.map((r) => r.valueUsd)].sort((a, b) => b - a));
      expect(() => ctx.service.flows({ source: "NOPE_X" })).toThrow();
    } finally {
      await ctx.cleanup();
    }
  });

  it("runs a query with parameters and still rejects writes", async () => {
    const ctx = makeService();
    try {
      const results = await ctx.service.create({ name: "param test", shock: fixtureShock(), assumptions: FIXTURE_ASSUMPTIONS });
      const ok = await ctx.service.cypher(
        results.scenario.id,
        "MATCH (i:Industry {id: $id}) RETURN i.id AS id",
        { id: "BBB_Y" },
      );
      expect(ok.error).toBeUndefined();
      expect(ok.rows).toEqual([{ id: "BBB_Y" }]);
      const bad = await ctx.service.cypher(results.scenario.id, "CREATE (:X {id: $id})", { id: "x" });
      expect(bad.error).toMatch(/read queries/i);
      await ctx.service.closeAll();
    } finally {
      await ctx.cleanup();
    }
  }, 60_000);
});
