import { buildModel, MAX_LINKS_AFTER_FIRST_HOP, pathsTo, runScenario } from "@ripple/engine";
import { describe, expect, it } from "vitest";
import { fixtureBaseData, fixtureInput } from "../src/data/fixture.js";
import { pathQuery } from "../src/store/child/engine-queries.mjs";
import { buildWritePayload } from "../src/scenario/results.js";
import { FIXTURE_ASSUMPTIONS, fixtureShock, makeService } from "./helpers.js";

describe("hit detail paths", () => {
  it("returns the same paths as the engine path search", async () => {
    const ctx = makeService();
    try {
      const results = await ctx.service.create({
        name: "Aland paths",
        shock: fixtureShock(),
        assumptions: FIXTURE_ASSUMPTIONS,
      });
      const detail = await ctx.service.hit(results.scenario.id, "BBB_Z");

      // Stores from the Cypher engine get the time-aware path query (no stock rules here).
      expect(detail.cypher.query).toBe(pathQuery([]));
      expect(detail.cypher.params).toEqual({ source: "AAA_X", target: "BBB_Z" });
      expect(detail.cypher.file).toBe(results.scenario.file);
      expect(detail.paths.length).toBeGreaterThan(0);
      expect(detail.paths[0]?.chain[0]?.id).toBe("AAA_X");
      expect(detail.paths[0]?.chain[detail.paths[0].chain.length - 1]?.id).toBe("BBB_Z");
      expect(detail.paths[0]?.linkInputShares).toHaveLength((detail.paths[0]?.chain.length ?? 0) - 1);
      expect(detail.otherShare).toBeGreaterThanOrEqual(0);
      expect(detail.sentence).toContain("loses");

      const model = buildModel(fixtureInput());
      const engine = runScenario(model, fixtureShock(), FIXTURE_ASSUMPTIONS);
      const target = model.indexOf.get("BBB_Z");
      expect(target).toBeDefined();
      if (target === undefined) return;
      const expected = pathsTo(model, engine, target, 5, MAX_LINKS_AFTER_FIRST_HOP).paths;
      expect(detail.paths).toHaveLength(expected.length);
      for (let at = 0; at < expected.length; at++) {
        const enginePath = expected[at];
        const apiPath = detail.paths[at];
        if (!enginePath || !apiPath) throw new Error("path missing");
        expect(apiPath.chain.map((node) => node.id)).toEqual(
          enginePath.chain.map((index) => model.ids[index] ?? ""),
        );
        expect(apiPath.usd).toBeCloseTo(enginePath.usd, 6);
      }

      // The non-display BBB_X to BBB_Y link is on the second path and the
      // substitution share halves the BBB_Y to BBB_Z pass share.
      const chains = detail.paths.map((path) => path.chain.map((node) => node.id).join(">"));
      expect(chains).toContain("AAA_X>BBB_X>BBB_Y>BBB_Z");

      const payload = buildWritePayload(results.scenario, engine, model, fixtureBaseData(), "test");
      expect(payload.supplies.some((row) => row.seller === "BBB_X" && row.buyer === "BBB_Y")).toBe(false);
      const substituted = payload.passShares.find((row) => row.seller === "BBB_Y" && row.buyer === "BBB_Z");
      expect(substituted).toBeDefined();
      expect(substituted?.pass_share).toBeCloseTo(0.05, 12);
      expect(payload.passShares.every((row) => row.pass_share !== undefined)).toBe(true);
    } finally {
      await ctx.cleanup();
    }
  }, 60_000);
});