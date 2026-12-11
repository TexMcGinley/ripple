import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ensurePresetUnzipped, ensurePresetsUnzipped, gzipPreset, needsUnzip } from "../src/scenario/preset-files.js";

let dir: string;
let rl: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ripple-preset-"));
  rl = join(dir, "sample.rl");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("preset files", () => {
  it("gzips a preset and leaves it up to date", async () => {
    writeFileSync(rl, "store bytes ".repeat(1000));
    const gz = await gzipPreset(rl);
    expect(existsSync(gz)).toBe(true);
    expect(needsUnzip(rl)).toBe(false);
    const result = await ensurePresetUnzipped(rl);
    expect(result.unzipped).toBe(false);
  });

  it("unzips when the .rl is missing", async () => {
    writeFileSync(rl, "abc".repeat(500));
    await gzipPreset(rl);
    rmSync(rl);
    const [result] = await ensurePresetsUnzipped(dir);
    expect(result?.unzipped).toBe(true);
    expect(readFileSync(rl, "utf8")).toBe("abc".repeat(500));
    expect(existsSync(`${rl}.tmp`)).toBe(false);
  });

  it("unzips when the .rl is older than the .gz", async () => {
    writeFileSync(rl, "new");
    const gz = await gzipPreset(rl);
    writeFileSync(rl, "old");
    const old = new Date(Date.now() - 60_000);
    utimesSync(rl, old, old);
    const now = new Date();
    utimesSync(gz, now, now);
    expect(needsUnzip(rl)).toBe(true);
    await ensurePresetUnzipped(rl);
    expect(readFileSync(rl, "utf8")).toBe("new");
  });

  it("does nothing without a .gz", async () => {
    writeFileSync(rl, "plain");
    expect(needsUnzip(rl)).toBe(false);
    expect(await ensurePresetsUnzipped(dir)).toEqual([]);
  });
});
