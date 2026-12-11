import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Assumptions, Shock, StockRule } from "@ripple/shared";
import { findRepoRoot } from "../src/config.js";
import { EMPTY_STATIC_DATA, type StaticData } from "../src/data/static.js";
import { fixtureAssumptions, fixtureBaseData, fixtureStorePayload } from "../src/data/fixture.js";
import { ScenarioService, type EngineKind } from "../src/scenario/service.js";

export const CHILD_SCRIPT = fileURLToPath(new URL("../src/store/child/scenario-child.mjs", import.meta.url));
const BUILD_STORE_SCRIPT = fileURLToPath(new URL("../src/store/child/build-store.mjs", import.meta.url));
export const REPO_ROOT = findRepoRoot(fileURLToPath(new URL("..", import.meta.url)));

/** Build the base store in a short-lived process: a writer left open in this
 * process would block the scenario children from copying the file on Windows. */
export function buildBaseStore(dir: string): string {
  const payloadPath = join(dir, "fixture-store.json");
  const basePath = join(dir, "fixture-base.rl");
  writeFileSync(payloadPath, JSON.stringify(fixtureStorePayload()), "utf8");
  execFileSync(process.execPath, [BUILD_STORE_SCRIPT, payloadPath, basePath], {
    cwd: REPO_ROOT,
    stdio: "pipe",
  });
  return basePath;
}

export interface TestContext {
  dir: string;
  basePath: string;
  service: ScenarioService;
  staticData: StaticData;
  cleanup: () => Promise<void>;
}

export interface TestPreset {
  id: string;
  name: string;
  file: string;
  /** Bytes written to the preset store; a small placeholder is enough for export tests. */
  contents?: string;
  shock?: Shock;
}

/** Writes a presets.json and its store files so export and refuse-delete can be tested. */
function writePresets(dir: string, presets: TestPreset[]): void {
  const storesDir = join(dir, "stores", "presets");
  mkdirSync(storesDir, { recursive: true });
  const entries = presets.map((preset) => {
    writeFileSync(join(storesDir, preset.file), preset.contents ?? `preset bytes: ${preset.id}`, "utf8");
    return {
      id: preset.id,
      name: preset.name,
      file: preset.file,
      path: `stores/presets/${preset.file}`,
      shock: preset.shock ?? fixtureShock(),
      assumptions: fixtureAssumptions(),
    };
  });
  writeFileSync(join(dir, "presets.json"), JSON.stringify(entries), "utf8");
}

export function makeService(
  options: {
    maxChildren?: number;
    staticData?: StaticData;
    engine?: EngineKind;
    presets?: TestPreset[];
    defaults?: { industry: Assumptions; product: Assumptions };
    stockRules?: StockRule[];
  } = {},
): TestContext {
  const dir = mkdtempSync(join(tmpdir(), "ripple-server-test-"));
  const basePath = buildBaseStore(dir);
  if (options.presets) writePresets(dir, options.presets);
  const staticData = options.staticData ?? EMPTY_STATIC_DATA;
  const service = new ScenarioService({
    root: dir,
    base: fixtureBaseData(),
    baseStorePath: basePath,
    scenariosDir: join(dir, "scenarios"),
    registryPath: join(dir, "scenarios", "registry.json"),
    presetsPath: join(dir, "presets.json"),
    childScript: CHILD_SCRIPT,
    staticData,
    maxChildren: options.maxChildren,
    engine: options.engine,
    defaults: options.defaults,
    stockRules: options.stockRules,
  });
  return {
    dir,
    basePath,
    service,
    staticData,
    cleanup: async () => {
      await service.closeAll();
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      } catch {
        // Windows may still hold a native handle; the temp dir is disposable.
      }
    },
  };
}

export function fixtureShock(source = "AAA_X", cut = 0.4): Shock {
  return { kind: "industry", source, cut, destinations: "all" };
}

export const FIXTURE_ASSUMPTIONS = fixtureAssumptions();

export function scenarioFile(ctx: TestContext, file: string): string {
  return join(ctx.dir, "scenarios", file);
}