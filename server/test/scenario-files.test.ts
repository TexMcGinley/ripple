// Deleting and exporting scenario stores. The fixture base and invented ids
// only; no real country or preset data.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import type { Server } from "node:http";
import { createApp, type ServiceHolder } from "../src/app.js";
import { FIXTURE_ASSUMPTIONS, fixtureShock, makeService, scenarioFile, type TestContext } from "./helpers.js";

const PRESET = { id: "neutral-preset", name: "Neutral preset", file: "neutral-preset.rl", contents: "preset-bytes" };

let server: Server | null = null;

function start(ctx: TestContext): string {
  const holder: ServiceHolder = { current: ctx.service, error: null };
  server = createApp({ holder, appDist: "missing-dist" }).listen(0);
  const port = (server.address() as AddressInfo).port;
  return `http://127.0.0.1:${port}`;
}

function presetFile(ctx: TestContext): string {
  return join(ctx.dir, "stores", "presets", PRESET.file);
}

afterEach(() => {
  server?.close();
  server = null;
});

describe("delete a scenario", () => {
  it("removes the file, the registry entry and the scenario from the list", async () => {
    const ctx = makeService();
    try {
      const created = await ctx.service.create({
        name: "Delete me",
        shock: fixtureShock(),
        assumptions: FIXTURE_ASSUMPTIONS,
      });
      const file = scenarioFile(ctx, created.scenario.file);
      expect(existsSync(file)).toBe(true);

      const base = start(ctx);
      const res = await fetch(`${base}/api/scenarios/${created.scenario.id}`, { method: "DELETE" });
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ deleted: created.scenario.id, file: created.scenario.file });

      expect(existsSync(file)).toBe(false);
      const list = (await (await fetch(`${base}/api/scenarios`)).json()) as { id: string }[];
      expect(list.some((entry) => entry.id === created.scenario.id)).toBe(false);
    } finally {
      await ctx.cleanup();
    }
  }, 60_000);

  it("refuses to delete a preset and keeps its file", async () => {
    const ctx = makeService({ presets: [PRESET] });
    try {
      const base = start(ctx);
      const res = await fetch(`${base}/api/scenarios/${PRESET.id}`, { method: "DELETE" });
      expect(res.status).toBe(403);
      expect(existsSync(presetFile(ctx))).toBe(true);
    } finally {
      await ctx.cleanup();
    }
  }, 60_000);

  it("closes the open child before removing the file", async () => {
    const ctx = makeService();
    try {
      const created = await ctx.service.create({
        name: "Open while deleted",
        shock: fixtureShock(),
        assumptions: FIXTURE_ASSUMPTIONS,
      });
      const file = scenarioFile(ctx, created.scenario.file);
      expect(ctx.service.liveStoreFiles()).toContain(file);

      const base = start(ctx);
      const res = await fetch(`${base}/api/scenarios/${created.scenario.id}`, { method: "DELETE" });
      expect(res.status).toBe(200);
      expect(ctx.service.liveStoreFiles()).not.toContain(file);
      expect(existsSync(file)).toBe(false);
    } finally {
      await ctx.cleanup();
    }
  }, 60_000);
});

describe("export a scenario file", () => {
  it("streams the store bytes with a download name and its path", async () => {
    const ctx = makeService();
    try {
      const created = await ctx.service.create({
        name: "Export me",
        shock: fixtureShock(),
        assumptions: FIXTURE_ASSUMPTIONS,
      });
      const file = scenarioFile(ctx, created.scenario.file);

      const base = start(ctx);
      const res = await fetch(`${base}/api/scenarios/${created.scenario.id}/file`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-disposition")).toContain(created.scenario.file);
      expect(decodeURIComponent(res.headers.get("x-ripple-file-path") ?? "")).toBe(file);

      const bytes = Buffer.from(await res.arrayBuffer());
      // Read after the export, once the store child is closed (Windows lock).
      expect(bytes.equals(readFileSync(file))).toBe(true);
    } finally {
      await ctx.cleanup();
    }
  }, 60_000);

  it("exports a preset", async () => {
    const ctx = makeService({ presets: [PRESET] });
    try {
      const base = start(ctx);
      const res = await fetch(`${base}/api/scenarios/${PRESET.id}/file`);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-disposition")).toContain(PRESET.file);
      expect(await res.text()).toBe(PRESET.contents);
    } finally {
      await ctx.cleanup();
    }
  }, 60_000);
});