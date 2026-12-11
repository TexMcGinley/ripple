import { describe, expect, it } from "vitest";
import { FIXTURE_ASSUMPTIONS, fixtureShock, makeService } from "./helpers.js";

describe("read-only Cypher guard", () => {
  it("rejects writes and accepts reads", async () => {
    const ctx = makeService();
    try {
      const results = await ctx.service.create({
        name: "Aland cypher",
        shock: fixtureShock(),
        assumptions: FIXTURE_ASSUMPTIONS,
      });
      const id = results.scenario.id;

      const read = await ctx.service.cypher(id, "MATCH (n:Scenario) RETURN n.id AS id");
      expect(read.error).toBeUndefined();
      expect(read.rows[0]?.id).toBe(id);
      expect(read.columns).toEqual(["id"]);

      const create = await ctx.service.cypher(id, "CREATE (n:Bad {name: 'x'}) RETURN n");
      expect(create.error).toContain("Only read queries");
      expect(create.rows).toEqual([]);

      const set = await ctx.service.cypher(id, "MATCH (n:Industry) SET n.bad = 1 RETURN n.id");
      expect(set.error).toContain("Only read queries");

      const merge = await ctx.service.cypher(id, "MERGE (n:Bad {name: 'x'}) RETURN n");
      expect(merge.error).toContain("Only read queries");
    } finally {
      await ctx.cleanup();
    }
  }, 60_000);
});