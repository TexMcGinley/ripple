// Reproduces the Taiwan headline rows and top 10 lists in the run reports:
// Taiwan cuts chips 40% to all countries for 180 days, chips Normal and Thin,
// TypeScript engine, exact (threshold 0). Run after a build (repo root):
//   node server/dist/scripts/top10.js [--days 180]
import { buildModel, runScenario, totals, type Model } from "@ripple/engine";
import { defaultAssumptions, setStockOption, type Assumptions, type Shock } from "@ripple/shared";
import { pathsFor } from "../src/config.js";
import { loadBaseData } from "../src/data/load-base.js";
import { loadStockCover } from "../src/data/stock-cover.js";

const WATCH = "DEU_C29";
const HIT_USD = 1e6;
const TOP = 10;

const B = (usd: number): string => (usd >= 1e9 ? `${(usd / 1e9).toFixed(2)}B` : `${(usd / 1e6).toFixed(0)}M`);

function topList(model: Model, loss: Float64Array, source: number, label: (id: string) => string): string {
  const order: number[] = [];
  for (let j = 0; j < model.n; j++) if (j !== source && (loss[j] ?? 0) > 0) order.push(j);
  order.sort((a, b) => (loss[b] ?? 0) - (loss[a] ?? 0) || (model.ids[a]! < model.ids[b]! ? -1 : 1));
  return order
    .slice(0, TOP)
    .map((j) => `${label(model.ids[j]!)} ${((loss[j] ?? 0) / 1e9).toFixed(2)}B`)
    .join(", ");
}

function main(): void {
  const argv = process.argv.slice(2);
  const daysAt = argv.indexOf("--days");
  const days = daysAt >= 0 ? Number(argv[daysAt + 1]) : 180;
  const paths = pathsFor();
  const base = loadBaseData(paths.baseStore);
  const model = buildModel(base.input);
  const countryName = new Map(base.countries.map((c) => [c.iso3, c.name]));
  const sectorName = new Map(base.sectors.map((s) => [s.code, s.shortName]));
  const info = new Map(base.industries.map((i) => [i.id, i]));
  const label = (id: string): string => {
    const i = info.get(id);
    return i ? `${countryName.get(i.country) ?? i.country} ${sectorName.get(i.sector) ?? i.sector}` : id;
  };
  const stock = loadStockCover(paths.stockCover);
  const assumptions: Assumptions = { ...defaultAssumptions(), stock };
  const shock: Shock = { kind: "industry", source: "TWN_C26", cut: 0.4, destinations: "all", durationDays: days };

  console.log(
    "| Chips | Direct hit | Knock-on low | Knock-on high | Industries over USD 1M (low / high) | Steps (low / high) | Germany motor vehicles low | high | first short day |",
  );
  console.log("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  const lists: string[] = [];
  for (const chips of ["normal", "thin"]) {
    const res = runScenario(model, shock, setStockOption(assumptions, chips));
    const t = totals(model, res);
    let hitLow = 0;
    let hitHigh = 0;
    for (let j = 0; j < model.n; j++) {
      if (j === res.source) continue;
      if ((res.lossLow[j] ?? 0) > HIT_USD) hitLow++;
      if ((res.lossHigh[j] ?? 0) > HIT_USD) hitHigh++;
    }
    const w = model.indexOf.get(WATCH) ?? -1;
    const wLow = w >= 0 ? (res.lossLow[w] ?? 0) : 0;
    const wHigh = w >= 0 ? (res.lossHigh[w] ?? 0) : 0;
    const wDay = w >= 0 && wLow > 0 ? Math.round(res.firstShortDay[w] ?? 0) : null;
    const name = chips === "normal" ? "Normal (40 days)" : "Thin (5 days)";
    console.log(
      `| ${name} | USD ${B(res.directHitUsd)} | USD ${B(t.knockOnLowUsd)} | USD ${B(t.knockOnHighUsd)} | ${hitLow} / ${hitHigh} | ${res.roundsLow} / ${res.roundsHigh} | USD ${B(wLow)} | USD ${B(wHigh)} | ${wDay ?? "not hit"} |`,
    );
    lists.push(`${name}, low end: ${topList(model, res.lossLow, res.source, label)} (USD).`);
    lists.push(`${name}, high end: ${topList(model, res.lossHigh, res.source, label)} (USD).`);
  }
  console.log("");
  for (const line of lists) console.log(line);
}

main();
