// Builds stores/base.rl from data/model/ (written by pipeline/build_model.py).
// Run: npm run build:store (repo root). All money values are USD.
import { Database } from "@relate/relate";
import type { ParamValue } from "@relate/relate";
import { existsSync, readFileSync, rmSync, statSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..", "..");
const modelDir = resolve(root, "data", "model");
const storePath = resolve(root, "stores", "base.rl");
const BATCH = 15000;

type Row = Record<string, string>;

/** Minimal CSV reader: header row, double-quote aware, no multi-line cells. */
function readCsv(name: string): Row[] {
  const text = readFileSync(resolve(modelDir, name), "utf8");
  const lines = text.split("\n").filter((l) => l.length > 0);
  const header = splitLine((lines[0] ?? "").replace(/\r$/, ""));
  const rows: Row[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = splitLine((lines[i] as string).replace(/\r$/, ""));
    const row: Row = {};
    header.forEach((h, k) => {
      row[h] = cells[k] ?? "";
    });
    rows.push(row);
  }
  return rows;
}

function splitLine(line: string): string[] {
  if (!line.includes('"')) return line.split(",");
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

const num = (s: string | undefined): number => Number(s ?? "0");

interface ProductFile {
  hs6: string;
  name: string;
  noun?: string;
  year: number;
  exporter: string;
  source_sector: string;
  user_sectors?: string[];
  end_use_source_sectors?: string[];
  codes?: string[];
  exporter_total_usd: number;
  world_exports_usd: number;
  to: { iso3: string; name: string; value_usd: number; importer_total_usd?: number | null; in_model?: boolean }[];
}

// Delete any old store first so the build is reproducible.
mkdirSync(dirname(storePath), { recursive: true });
for (const p of [storePath, `${storePath}.wal`]) if (existsSync(p)) rmSync(p, { recursive: true, force: true });
const db = Database.open(storePath);
const conn = db.connect();

function run(cypher: string, params?: Record<string, ParamValue>): void {
  conn.query(cypher, params);
}

/** Runs a parameterized UNWIND statement over rows in batches. */
function batched(label: string, cypher: string, rows: Record<string, ParamValue | undefined>[]): void {
  const t = Date.now();
  for (let i = 0; i < rows.length; i += BATCH) {
    // Missing CSV cells are null, never a made-up value.
    const chunk = rows.slice(i, i + BATCH).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v ?? null])));
    run(cypher, { rows: chunk });
  }
  console.log(`${label}: ${rows.length} rows, ${Date.now() - t} ms`);
}

function main(): void {
  const industries = readCsv("industries.csv");
  const countries = readCsv("countries.csv");
  const sectors = readCsv("sectors.csv");
  const links = readCsv("links.csv");
  const sectorInputs = readCsv("sector_inputs.csv");
  const exportsRows = readCsv("exports.csv");
  const products = JSON.parse(readFileSync(resolve(modelDir, "products.json"), "utf8")) as Record<string, ProductFile>;

  for (const q of [
    "CREATE INDEX industry_id IF NOT EXISTS FOR (n:Industry) ON (n.id)",
    "CREATE INDEX country_iso3 IF NOT EXISTS FOR (n:Country) ON (n.iso3)",
    "CREATE INDEX sector_code IF NOT EXISTS FOR (n:Sector) ON (n.code)",
    "CREATE INDEX product_hs6 IF NOT EXISTS FOR (n:Product) ON (n.hs6)",
  ]) run(q);

  const modelCountries = new Set(countries.map((c) => c.iso3 as string));

  // Countries: the 96 model areas, plus importers of the products that have no
  // ICIO area (in_model = false) so SHIPS flows keep their destination.
  const countryRows: Record<string, ParamValue | undefined>[] = countries.map((c) => ({
    iso3: c.iso3,
    name: c.name,
    output_usd: num(c.output_usd),
    is_economy: c.is_economy === "1",
    in_model: true,
  }));
  const extra = new Map<string, string>();
  for (const p of Object.values(products)) {
    for (const f of p.to) if (!modelCountries.has(f.iso3)) extra.set(f.iso3, f.name);
  }
  for (const [iso3, name] of extra) {
    countryRows.push({ iso3, name, output_usd: 0, is_economy: false, in_model: false });
  }
  batched(
    "Country",
    "UNWIND $rows AS r CREATE (:Country {iso3: r.iso3, name: r.name, output_usd: r.output_usd, is_economy: r.is_economy, in_model: r.in_model})",
    countryRows,
  );

  batched(
    "Sector",
    "UNWIND $rows AS r CREATE (:Sector {code: r.code, name: r.name, short_name: r.short_name, export_noun: r.export_noun})",
    sectors.map((s) => ({ code: s.code, name: s.name, short_name: s.short_name, export_noun: s.export_noun })),
  );

  batched(
    "Industry",
    "UNWIND $rows AS r CREATE (:Industry {id: r.id, country: r.country, sector: r.sector, name: r.name, output_usd: r.output_usd, intermediate_inputs_usd: r.inputs})",
    industries.map((d) => ({
      id: d.id,
      country: d.country,
      sector: d.sector,
      name: d.sector_name,
      output_usd: num(d.output_usd),
      inputs: num(d.intermediate_inputs_usd),
    })),
  );

  batched(
    "IN_COUNTRY",
    "UNWIND $rows AS r MATCH (a:Industry {id: r.id}) MATCH (c:Country {iso3: r.c}) CREATE (a)-[:IN_COUNTRY]->(c)",
    industries.map((d) => ({ id: d.id, c: d.country })),
  );
  batched(
    "OF_SECTOR",
    "UNWIND $rows AS r MATCH (a:Industry {id: r.id}) MATCH (s:Sector {code: r.s}) CREATE (a)-[:OF_SECTOR]->(s)",
    industries.map((d) => ({ id: d.id, s: d.sector })),
  );

  batched(
    "SUPPLIES",
    "UNWIND $rows AS r MATCH (a:Industry {id: r.a}) MATCH (b:Industry {id: r.b}) CREATE (a)-[:SUPPLIES {value_usd: r.v, input_share: r.i, alloc_share: r.s, display: r.d}]->(b)",
    links.map((l) => ({
      a: l.seller,
      b: l.buyer,
      v: num(l.value_usd),
      i: num(l.input_share),
      s: num(l.alloc_share),
      d: l.display === "1",
    })),
  );

  batched(
    "BUYS_FROM_SECTOR",
    "UNWIND $rows AS r MATCH (a:Industry {id: r.b}) MATCH (s:Sector {code: r.s}) CREATE (a)-[:BUYS_FROM_SECTOR {value_usd: r.v}]->(s)",
    sectorInputs.map((x) => ({ b: x.buyer, s: x.sector, v: num(x.value_usd) })),
  );

  batched(
    "EXPORTS_TO",
    "UNWIND $rows AS r MATCH (a:Industry {id: r.i}) MATCH (c:Country {iso3: r.c}) CREATE (a)-[:EXPORTS_TO {value_usd: r.v}]->(c)",
    exportsRows.map((x) => ({ i: x.industry, c: x.country, v: num(x.value_usd) })),
  );

  // Products. ProductInfo fields that the data does not carry stay absent
  // (8541_8542 has no noun, user sectors or end-use sectors).
  const productRows = Object.values(products).map((p) => ({
    hs6: p.hs6,
    name: p.name,
    noun: p.noun ?? p.name,
    year: p.year,
    exporter: p.exporter,
    source_sector: p.source_sector,
    user_sectors: p.user_sectors ?? [],
    end_use_source_sectors: p.end_use_source_sectors ?? [],
    codes: p.codes ?? [p.hs6],
    exporter_total_usd: p.exporter_total_usd,
    world_exports_usd: p.world_exports_usd,
  }));
  batched(
    "Product",
    "UNWIND $rows AS r CREATE (:Product {hs6: r.hs6, name: r.name, noun: r.noun, year: r.year, exporter: r.exporter, source_sector: r.source_sector, user_sectors: r.user_sectors, end_use_source_sectors: r.end_use_source_sectors, codes: r.codes, exporter_total_usd: r.exporter_total_usd, world_exports_usd: r.world_exports_usd})",
    productRows,
  );
  batched(
    "MADE_IN",
    "UNWIND $rows AS r MATCH (p:Product {hs6: r.hs6}) MATCH (s:Sector {code: r.s}) CREATE (p)-[:MADE_IN]->(s)",
    productRows.map((p) => ({ hs6: p.hs6, s: p.source_sector })),
  );

  const ships: Record<string, ParamValue | undefined>[] = [];
  for (const p of Object.values(products)) {
    for (const f of p.to) {
      ships.push({
        from: p.exporter,
        to: f.iso3,
        hs6: p.hs6,
        v: f.value_usd,
        t: f.importer_total_usd ?? null,
      });
    }
  }
  batched(
    "SHIPS",
    "UNWIND $rows AS r MATCH (a:Country {iso3: r.from}) MATCH (b:Country {iso3: r.to}) CREATE (a)-[:SHIPS {hs6: r.hs6, value_usd: r.v, importer_total_usd: r.t}]->(b)",
    ships,
  );

  db.checkpoint();
}

const t0 = Date.now();
main();
const sizeMb = statSync(storePath).size / 1e6;
console.log(`Built ${storePath}: ${sizeMb.toFixed(1)} MB in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
