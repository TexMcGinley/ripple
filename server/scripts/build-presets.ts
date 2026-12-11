// Builds stores/presets/<file> for every entry in stores/presets/presets.json
// with the Cypher engine at threshold 0 (exact), then checks each file with a
// fresh read-only child and prints its headline numbers and top 10 hits.
// Run: npm run build:presets (repo root). To build only some presets, list
// their ids in RIPPLE_PRESET_IDS (comma separated), for example
// RIPPLE_PRESET_IDS=taiwan-chips-40-thin npm run build:presets, so committed
// stores of the others stay byte for byte as they are.
import { mkdirSync, rmSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { buildModel } from "@ripple/engine";
import { moveFixOf } from "@ripple/shared";
import { pathsFor } from "../src/config.js";
import { loadBaseData } from "../src/data/load-base.js";
import { loadStaticData } from "../src/data/static.js";
import { gzipPreset } from "../src/scenario/preset-files.js";
import { loadPresets } from "../src/scenario/presets.js";
import { scenarioNodeFor } from "../src/scenario/results.js";
import { buildRunInput, stockOverrides } from "../src/scenario/run-input.js";
import { readStoreOutcome } from "../src/scenario/store-results.js";
import { assembleResults } from "../src/scenario/assemble.js";
import { ScenarioStoreRegistry } from "../src/store/registry.js";

const B = (usd: number): string => `USD ${(usd / 1e9).toFixed(2)}B`;
const pct = (frac: number): string => `${(frac * 100).toFixed(2)}%`;

async function main(): Promise<void> {
  const paths = pathsFor();
  mkdirSync(paths.presets, { recursive: true });
  const base = loadBaseData(paths.baseStore);
  const model = buildModel(base.input);
  const staticData = loadStaticData(paths);
  const dataVersion = staticData.modelMeta?.run_date ?? "v1";
  const only = (process.env.RIPPLE_PRESET_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  const all = loadPresets(paths.presetsJson, base).metas;
  const metas = only.length > 0 ? all.filter((meta) => only.includes(meta.id)) : all;
  const unknown = only.filter((id) => !all.some((meta) => meta.id === id));
  if (unknown.length > 0) throw new Error(`Unknown preset ids: ${unknown.join(", ")}`);
  if (metas.length === 0) throw new Error(`No presets found in ${paths.presetsJson}`);

  const stores = new ScenarioStoreRegistry({
    childScript: join(paths.root, "server", "src", "store", "child", "scenario-child.mjs"),
    baseSource: paths.baseStore,
    maxChildren: 1,
  });

  try {
    for (const meta of metas) {
      const file = join(paths.presets, meta.file);
      rmSync(file, { force: true });
      const started = performance.now();
      const stats = await stores.run(file, {
        scenario: scenarioNodeFor(meta, base, dataVersion),
        input: buildRunInput(model, meta.id, meta.shock, meta.assumptions, moveFixOf(meta.fix), 0),
      });
      await stores.closeAll();
      const writeMs = performance.now() - started;

      const read = (query: string, params: Record<string, unknown> = {}) => stores.query(file, "read", query, params, 60_000);
      const outcome = await readStoreOutcome(read, stockOverrides(meta.assumptions.stock, model.sectorCodes));
      if (!outcome) throw new Error(`Read-only check for ${meta.file} found no Cypher engine results`);
      const results = assembleResults(meta, outcome, base);
      await stores.closeAll();
      const sizeMb = statSync(file).size / 1e6;
      // The .gz is what git tracks (the .rl is over GitHub's 100 MB limit).
      const zipStarted = performance.now();
      const gzFile = await gzipPreset(file);
      const gzLine = `${basename(gzFile)}: ${(statSync(gzFile).size / 1e6).toFixed(1)} MB, gzipped in ${((performance.now() - zipStarted) / 1000).toFixed(1)} s`;
      const t = results.totals;
      const top = (key: "lossLowUsd" | "lossHighUsd"): string =>
        [...results.hits]
          .sort((a, b) => b[key] - a[key])
          .slice(0, 10)
          .map((h, k) => `  ${k + 1}. ${h.industryId} ${h.countryName} ${h.name}: ${B(h[key])} (${pct(key === "lossLowUsd" ? h.lossLowPct : h.lossHighPct)} of output during the shock), starts day ${Math.round(h.startDay)}`)
          .join("\n");
      console.log(
        [
          `${meta.file}: ${sizeMb.toFixed(1)} MB, built in ${(writeMs / 1000).toFixed(1)} s (engine ${(stats.ms / 1000).toFixed(1)} s, rounds ${stats.roundsLow}/${stats.roundsHigh}), read-only check ok`,
          `  ${gzLine}`,
          `  ${t.durationDays} days: direct hit ${B(t.directHitUsd)}, knock-on ${B(t.knockOnLowUsd)} to ${B(t.knockOnHighUsd)}, ` +
            `world ${pct(t.worldPctLow)} to ${pct(t.worldPctHigh)} of output during the shock, ${t.hitIndustries} industries in ${t.hitCountries} countries`,
          `  Top 10, low end:\n${top("lossLowUsd")}`,
          `  Top 10, high end:\n${top("lossHighUsd")}`,
        ].join("\n"),
      );
    }
  } finally {
    await stores.closeAll();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
