// Compares Taiwan results across shock durations and chip stocks with the
// TypeScript engine (exact, threshold 0). Prints a Markdown table for the run
// report. Run after a build (repo root):
//   node server/dist/scripts/compare-stock.js [--old <old stock_cover.json>]
// --old adds the same shock at 90 days with an older stock file (the placeholders).
import { readFileSync } from "node:fs";
import { buildModel, runScenario, totals, type Model } from "@ripple/engine";
import { defaultAssumptions, parseStockCover, setStockOption, type Assumptions, type Shock, type StockRule } from "@ripple/shared";
import { pathsFor } from "../src/config.js";
import { loadBaseData } from "../src/data/load-base.js";
import { loadStockCover } from "../src/data/stock-cover.js";

const DURATIONS = [30, 90, 180, 365];
const WATCH = "DEU_C29";
const HIT_USD = 1e6;

const B = (usd: number): string => (usd >= 1e9 ? `${(usd / 1e9).toFixed(2)}B` : `${(usd / 1e6).toFixed(0)}M`);

function row(model: Model, label: string, days: number, chips: string, assumptions: Assumptions): string {
  const shock: Shock = { kind: "industry", source: "TWN_C26", cut: 0.4, destinations: "all", durationDays: days };
  const res = runScenario(model, shock, assumptions);
  const t = totals(model, res);
  let hitLow = 0;
  let hitHigh = 0;
  for (let j = 0; j < model.n; j++) {
    if (j === res.source) continue;
    if ((res.lossLow[j] ?? 0) > HIT_USD) hitLow++;
    if ((res.lossHigh[j] ?? 0) > HIT_USD) hitHigh++;
  }
  const w = model.ids.indexOf(WATCH);
  const wLow = w >= 0 ? (res.lossLow[w] ?? 0) : 0;
  const wHigh = w >= 0 ? (res.lossHigh[w] ?? 0) : 0;
  const wDay = w >= 0 && wLow > 0 ? Math.round(res.firstShortDay[w] ?? 0) : null;
  return `| ${label} | ${days} | ${chips} | ${B(res.directHitUsd)} | ${B(t.knockOnLowUsd)} | ${B(t.knockOnHighUsd)} | ${hitLow} / ${hitHigh} | ${res.roundsLow} / ${res.roundsHigh} | ${B(wLow)} | ${B(wHigh)} | ${wDay ?? "not hit"} |`;
}

function main(): void {
  const argv = process.argv.slice(2);
  const oldAt = argv.indexOf("--old");
  const oldPath = oldAt >= 0 ? argv[oldAt + 1] : undefined;
  const paths = pathsFor();
  const model = buildModel(loadBaseData(paths.baseStore).input);
  const stock = loadStockCover(paths.stockCover);
  const base: Assumptions = { ...defaultAssumptions(), stock };
  console.log(
    "| Stock | Days | Chips | Direct hit | Knock-on low | Knock-on high | Industries > USD 1M (low / high) | Steps (low / high) | Germany motor vehicles low | high | first short day |",
  );
  console.log("| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  if (oldPath) {
    const old: StockRule[] = parseStockCover(JSON.parse(readFileSync(oldPath, "utf8")));
    console.log(row(model, "old placeholders", 90, "5 days", { ...defaultAssumptions(), stock: old }));
  }
  for (const days of DURATIONS) {
    for (const chips of ["normal", "thin"]) {
      const label = chips === "normal" ? "Normal (40)" : "Thin (5)";
      console.log(row(model, "new", days, label, setStockOption(base, chips)));
    }
  }
}

main();
