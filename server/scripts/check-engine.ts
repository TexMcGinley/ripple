// Compares the Cypher engine with the TypeScript engine (the reference) on the
// real base store, for both presets, exact and pruned, and prints differences
// and timings. Run: npm run check:engine (repo root).
// Options: --threshold <usd> (repeatable; default 0 and 1e6), --preset <id>,
// --days <n> (override the preset duration), --no-stock.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildModel, runScenario } from "@ripple/engine";
import { durationOf, moveFixOf, type Shock } from "@ripple/shared";
import { pathsFor } from "../src/config.js";
import { loadBaseData } from "../src/data/load-base.js";
import { loadStockCover } from "../src/data/stock-cover.js";
import { loadPresets } from "../src/scenario/presets.js";
import { buildRunInput } from "../src/scenario/run-input.js";
import { compareEngines, INDUSTRY_RESULT_QUERY, parseIndustryRows } from "../src/scenario/engine-compare.js";
import { ScenarioStoreRegistry } from "../src/store/registry.js";

/** Spec section 6 durations, used when presets.json does not carry one yet. */
const SPEC_DAYS: Record<string, number> = { "taiwan-chips-40": 90 };

interface Args {
  thresholds: number[];
  preset: string | null;
  days: number | null;
  stock: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { thresholds: [], preset: null, days: null, stock: true };
  for (let k = 0; k < argv.length; k++) {
    const a = argv[k];
    if (a === "--threshold") args.thresholds.push(Number(argv[++k]));
    else if (a === "--preset") args.preset = argv[++k] ?? null;
    else if (a === "--days") args.days = Number(argv[++k]);
    else if (a === "--no-stock") args.stock = false;
  }
  if (args.thresholds.length === 0) args.thresholds = [0, 1e6];
  return args;
}

const B = (usd: number): string => `USD ${(usd / 1e9).toFixed(3)}B`;
const s = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const paths = pathsFor();
  const base = loadBaseData(paths.baseStore);
  const model = buildModel(base.input);
  const stockRules = loadStockCover(paths.stockCover);
  const { metas } = loadPresets(paths.presetsJson, base);
  const dir = mkdtempSync(join(tmpdir(), "ripple-check-engine-"));
  const stores = new ScenarioStoreRegistry({
    childScript: join(paths.root, "server", "src", "store", "child", "scenario-child.mjs"),
    baseSource: paths.baseStore,
    maxChildren: 1,
  });
  let failed = false;
  try {
    for (const meta of metas) {
      if (args.preset && meta.id !== args.preset) continue;
      const days = args.days ?? meta.shock.durationDays ?? SPEC_DAYS[meta.id] ?? durationOf(meta.shock);
      const shock: Shock = { ...meta.shock, durationDays: days };
      const assumptions = { ...meta.assumptions, stock: args.stock ? (meta.assumptions.stock ?? stockRules) : [] };
      for (const threshold of args.thresholds) {
        const id = `${meta.id}-t${threshold}`;
        const file = join(dir, `${id}.rl`);
        const wall = performance.now();
        const stats = await stores.run(file, {
          scenario: {
            id, name: id, created: new Date().toISOString(), dataVersion: "check", baseFile: base.baseFile,
            shockJson: JSON.stringify(shock), assumptionsJson: "{}", fixJson: "null", parentId: null,
          },
          input: buildRunInput(model, id, shock, assumptions, moveFixOf(meta.fix), threshold),
        });
        const wallMs = performance.now() - wall;
        const rows = parseIndustryRows((await stores.query(file, "write", INDUSTRY_RESULT_QUERY, {}, 30_000)).rows);
        await stores.closeAll();
        const res = runScenario(model, shock, assumptions, moveFixOf(meta.fix), { thresholdUsd: threshold });
        const diff = compareEngines(model, res, rows, stats);
        const rd = diff.reached;
        const reachedOk = rd.countMismatches === 0 && rd.setMismatches === 0 && rd.viaMismatches === 0 && rd.worstRel < 1e-6;
        const ok = diff.worstRel < 1e-6 && diff.knockOnLowRel < 1e-6 && diff.knockOnHighRel < 1e-6 && diff.directRel < 1e-6 &&
          diff.reasonMismatches === 0 && diff.roundsMatch && diff.runawayMatch && reachedOk;
        if (!ok) failed = true;
        console.log(
          [
            `--- ${meta.id}, ${days} days, threshold USD ${threshold.toLocaleString("en-US")}, stock ${args.stock ? "on" : "off"} ---`,
            `TypeScript: direct ${B(res.directHitUsd)}, knock-on low ${B(diff.tsKnockOnLowUsd)}, high ${B(diff.tsKnockOnHighUsd)}, ` +
              `rounds ${res.roundsLow}/${res.roundsHigh}, untraced low ${B(res.untracedLowUsd)}, ${res.ms.toFixed(0)} ms`,
            `Cypher:     direct ${B(stats.directHitUsd)}, knock-on low ${B(diff.cypherKnockOnLowUsd)}, high ${B(diff.cypherKnockOnHighUsd)}, ` +
              `rounds ${stats.roundsLow}/${stats.roundsHigh}, untraced low ${B(stats.untracedLowUsd)}`,
            `Difference: worst ${diff.worstRel.toExponential(2)} (${diff.worstId} ${diff.worstField}), knock-on low ${diff.knockOnLowRel.toExponential(2)}, ` +
              `high ${diff.knockOnHighRel.toExponential(2)}, high-end reasons differing ${diff.reasonMismatches}, ` +
              `rounds ${diff.roundsMatch ? "same" : "DIFFERENT"}, runaway ${diff.runawayMatch ? "same" : "DIFFERENT"} -> ${ok ? "OK" : "MISMATCH"}`,
            `REACHED: ${rd.rows} rows over ${rd.rounds} rounds; counts differing ${rd.countMismatches}, industries differing ${rd.setMismatches}, ` +
              `main links differing ${rd.viaMismatches}, worst USD ${rd.worstRel.toExponential(2)}`,
            `Timing: click to ready ${s(wallMs)}; engine ${s(stats.ms)} (${Object.entries(stats.timings).map(([k, v]) => `${k} ${v}`).join(", ")}); ` +
              `round ms ${stats.rounds.map((r) => Math.round(r.ms)).join(" ")}`,
          ].join("\n"),
        );
      }
    }
  } finally {
    await stores.closeAll();
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // A store handle may linger on Windows; the temp folder is disposable.
    }
  }
  if (failed) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
