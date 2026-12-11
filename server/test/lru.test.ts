import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FIXTURE_ASSUMPTIONS, fixtureShock, makeService } from "./helpers.js";

describe("scenario store LRU", () => {
  it("keeps at most the configured children and reopens an evicted store", async () => {
    const ctx = makeService({ maxChildren: 2 });
    try {
      const first = await ctx.service.create({
        name: "First shock",
        shock: fixtureShock(),
        assumptions: FIXTURE_ASSUMPTIONS,
      });
      const second = await ctx.service.create({
        name: "Second shock",
        shock: fixtureShock(),
        assumptions: FIXTURE_ASSUMPTIONS,
      });
      const third = await ctx.service.create({
        name: "Third shock",
        shock: fixtureShock(),
        assumptions: FIXTURE_ASSUMPTIONS,
      });

      expect(ctx.service.liveStoreCount()).toBe(2);
      const firstFile = join(ctx.dir, "scenarios", first.scenario.file);
      const secondFile = join(ctx.dir, "scenarios", second.scenario.file);
      const thirdFile = join(ctx.dir, "scenarios", third.scenario.file);
      expect(ctx.service.liveStoreFiles()).toEqual(expect.arrayContaining([secondFile, thirdFile]));
      expect(ctx.service.liveStoreFiles()).not.toContain(firstFile);

      await ctx.service.hit(first.scenario.id, "BBB_Y");
      expect(ctx.service.liveStoreCount()).toBe(2);
      expect(ctx.service.liveStoreFiles()).toContain(firstFile);
    } finally {
      await ctx.cleanup();
    }
  }, 90_000);
});