// The Scenario settings routes, on the neutral fixture base. The schema, the
// effective values, the preview and running from a patch are all served from
// shared/src/settings.ts, so the app and an agent see the same settings.
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import type { Assumptions, StockRule } from "@ripple/shared";
import { createApp, type ServiceHolder } from "../src/app.js";
import { fixtureAssumptions } from "../src/data/fixture.js";
import { fixtureShock, makeService, type TestContext } from "./helpers.js";

function stockRule(partial: Partial<StockRule> & Pick<StockRule, "supplier" | "buyer" | "days">): StockRule {
  return {
    source: "Survey",
    year: 2019,
    placeholder: false,
    setBy: "default",
    basis: "measured",
    method: `${partial.days} days in 2019.`,
    ...partial,
  };
}

function stockRules(): StockRule[] {
  return [
    stockRule({
      supplier: "X",
      buyer: "*",
      days: 40,
      active: "normal",
      options: [
        { name: "normal", label: "Normal", days: 40, year: 2019, basis: "measured", source: "Survey", method: "40 days in 2019." },
        { name: "thin", label: "Thin", days: 5, year: 2021, basis: "measured", source: "Survey", method: "5 days in 2021." },
      ],
    }),
    stockRule({ supplier: "*", buyer: "Y", days: 30 }),
    stockRule({ supplier: "*", buyer: "Z", days: 3 }),
  ];
}

function assumptions(): Assumptions {
  return { ...fixtureAssumptions(), stock: stockRules() };
}

async function withServer(ctx: TestContext, work: (base: string) => Promise<void>): Promise<void> {
  const holder: ServiceHolder = { current: ctx.service, error: null };
  const server = createApp({ holder, appDist: "missing-dist" }).listen(0);
  try {
    const port = (server.address() as AddressInfo).port;
    await work(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("settings routes", () => {
  it("serves the schema, the effective settings, a preview and a run from a patch", async () => {
    const defaults = { industry: assumptions(), product: assumptions() };
    const ctx = makeService({ defaults });
    try {
      const created = await ctx.service.create({
        name: "Aland parts settings",
        shock: { ...fixtureShock(), durationDays: 180 },
        assumptions: assumptions(),
      });
      const id = created.scenario.id;

      await withServer(ctx, async (base) => {
        const schemaResponse = await fetch(`${base}/api/settings/schema`);
        expect(schemaResponse.status).toBe(200);
        const schema = (await schemaResponse.json()) as { schema: { id: string }[] };
        expect(schema.schema.map((entry) => entry.id)).toContain("shock.cut");

        const settingsResponse = await fetch(`${base}/api/scenarios/${id}/settings`);
        expect(settingsResponse.status).toBe(200);
        const settings = (await settingsResponse.json()) as {
          scenarioId: string;
          effective: { id: string; value: unknown; setBy: string }[];
        };
        expect(settings.scenarioId).toBe(id);
        const stock = settings.effective.find((entry) => entry.id === "stock.supplier.X");
        expect(stock).toMatchObject({ value: 40, setBy: "default" });
        expect(settings.effective.find((entry) => entry.id === "shock.durationDays")).toMatchObject({ value: 180 });

        const previewResponse = await fetch(`${base}/api/scenarios/${id}/settings/preview`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ patch: { "shock.cut": 0.6, "stock.supplier.X": "thin" } }),
        });
        expect(previewResponse.status).toBe(200);
        const preview = (await previewResponse.json()) as {
          changes: string[];
          shock: { cut: number };
          assumptions: Assumptions;
        };
        expect(preview.shock.cut).toBe(0.6);
        expect(preview.changes.join(" ")).toContain("How much is cut changed from 40% to 60%.");
        expect(preview.assumptions.stock?.find((rule) => rule.supplier === "X")?.days).toBe(5);

        const badResponse = await fetch(`${base}/api/scenarios/${id}/settings/preview`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ patch: { "shock.cut": 5, "nope.setting": 1 } }),
        });
        expect(badResponse.status).toBe(400);
        const bad = (await badResponse.json()) as { error: string };
        expect(bad.error).toContain("Unknown setting: nope.setting");

        const runResponse = await fetch(`${base}/api/scenarios/${id}/settings/run`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ patch: { "shock.cut": 0.6, "stock.supplier.X": "thin" }, name: "Aland parts settings 60" }),
        });
        expect(runResponse.status).toBe(201);
        const run = (await runResponse.json()) as {
          scenario: { id: string; name: string; shock: { cut: number }; assumptions: Assumptions };
          totals: { directHitUsd: number };
        };
        expect(run.scenario.name).toBe("Aland parts settings 60");
        expect(run.scenario.shock.cut).toBe(0.6);
        expect(run.scenario.assumptions.stock?.find((rule) => rule.supplier === "X")?.days).toBe(5);
        expect(run.totals.directHitUsd).toBeCloseTo(0.6 * 6e9 * (180 / 365), -6);
      });
    } finally {
      await ctx.cleanup();
    }
  }, 120_000);

  it("rejects a patch that does not apply to the shock and unknown industries", async () => {
    const defaults = { industry: assumptions(), product: assumptions() };
    const ctx = makeService({ defaults });
    try {
      const created = await ctx.service.create({
        name: "Aland parts settings guard",
        shock: fixtureShock(),
        assumptions: assumptions(),
      });
      expect(() => ctx.service.previewSettings(created.scenario.id, { "endUse.111111.Y": 0.5 })).toThrow(
        /Unknown setting/,
      );
      await expect(
        ctx.service.runSettings(created.scenario.id, { patch: { "shock.source": "NOPE_X" } }),
      ).rejects.toThrow(/known country|Unknown industry/);
    } finally {
      await ctx.cleanup();
    }
  }, 120_000);
});