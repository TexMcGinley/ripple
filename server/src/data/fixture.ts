// Neutral fixture data for tests and for running the server before the store
// track lands. Values are invented but internally consistent; no real country
// or industry appears. Schema follows requirements section 5.
import type { ModelInput, ProductData } from "@ripple/engine";
import type { Assumptions, CountryInfo, ProductInfo, SectorInfo } from "@ripple/shared";
import type { BaseData, IndustryInfo } from "./types.js";
import { Database } from "@relate/relate";
import { rmSync } from "node:fs";

interface FixtureIndustry {
  id: string;
  country: string;
  sector: string;
  name: string;
  countryName: string;
  outputUsd: number;
}

const SECTORS: SectorInfo[] = [
  { code: "X", name: "Parts manufacturing", shortName: "parts", exportNoun: "parts" },
  { code: "Y", name: "Vehicle manufacturing", shortName: "vehicles", exportNoun: "vehicles" },
  { code: "Z", name: "Services", shortName: "services", exportNoun: "services" },
];

const INDUSTRIES: FixtureIndustry[] = [
  { id: "AAA_X", country: "AAA", sector: "X", name: "parts", countryName: "Aland", outputUsd: 12e9 },
  { id: "AAA_Y", country: "AAA", sector: "Y", name: "vehicles", countryName: "Aland", outputUsd: 9e9 },
  { id: "AAA_Z", country: "AAA", sector: "Z", name: "services", countryName: "Aland", outputUsd: 7e9 },
  { id: "BBB_X", country: "BBB", sector: "X", name: "parts", countryName: "Borduria", outputUsd: 10e9 },
  { id: "BBB_Y", country: "BBB", sector: "Y", name: "vehicles", countryName: "Borduria", outputUsd: 8e9 },
  { id: "BBB_Z", country: "BBB", sector: "Z", name: "services", countryName: "Borduria", outputUsd: 6e9 },
];

const COUNTRIES: CountryInfo[] = [
  { iso3: "AAA", name: "Aland", outputUsd: 28e9, isEconomy: true },
  { iso3: "BBB", name: "Borduria", outputUsd: 24e9, isEconomy: true },
];

const PRODUCTS: ProductInfo[] = [
  {
    hs6: "111111",
    name: "widgets",
    noun: "widget",
    exporter: "AAA",
    sourceSector: "X",
    userSectors: ["Y"],
    exporterTotalUsd: 1e9,
    destinations: ["BBB"],
  },
];

interface FixtureLink {
  seller: string;
  buyer: string;
  valueUsd: number;
  display: boolean;
}

const LINKS: FixtureLink[] = [
  { seller: "AAA_X", buyer: "BBB_Y", valueUsd: 1.2e9, display: true },
  { seller: "AAA_X", buyer: "BBB_X", valueUsd: 0.9e9, display: true },
  { seller: "AAA_X", buyer: "AAA_Y", valueUsd: 0.4e9, display: true },
  { seller: "BBB_X", buyer: "BBB_Y", valueUsd: 0.6e9, display: false },
  { seller: "BBB_Y", buyer: "BBB_Z", valueUsd: 0.8e9, display: true },
  { seller: "BBB_Y", buyer: "AAA_Y", valueUsd: 0.3e9, display: true },
  { seller: "AAA_Y", buyer: "AAA_Z", valueUsd: 0.2e9, display: true },
  { seller: "BBB_X", buyer: "AAA_Z", valueUsd: 0.3e9, display: false },
];

const SECTOR_INPUTS: { buyer: string; sector: string; valueUsd: number }[] = [
  { buyer: "AAA_X", sector: "X", valueUsd: 0.1e9 },
  { buyer: "AAA_X", sector: "Y", valueUsd: 0.2e9 },
  { buyer: "AAA_X", sector: "Z", valueUsd: 0.05e9 },
  { buyer: "AAA_Y", sector: "X", valueUsd: 0.8e9 },
  { buyer: "AAA_Y", sector: "Y", valueUsd: 0.5e9 },
  { buyer: "AAA_Y", sector: "Z", valueUsd: 0.1e9 },
  { buyer: "AAA_Z", sector: "X", valueUsd: 0.7e9 },
  { buyer: "AAA_Z", sector: "Y", valueUsd: 0.3e9 },
  { buyer: "AAA_Z", sector: "Z", valueUsd: 0.2e9 },
  { buyer: "BBB_X", sector: "X", valueUsd: 1.5e9 },
  { buyer: "BBB_X", sector: "Y", valueUsd: 0.4e9 },
  { buyer: "BBB_X", sector: "Z", valueUsd: 0.1e9 },
  { buyer: "BBB_Y", sector: "X", valueUsd: 2.0e9 },
  { buyer: "BBB_Y", sector: "Y", valueUsd: 0.5e9 },
  { buyer: "BBB_Y", sector: "Z", valueUsd: 0.2e9 },
  { buyer: "BBB_Z", sector: "X", valueUsd: 1.0e9 },
  { buyer: "BBB_Z", sector: "Y", valueUsd: 0.6e9 },
  { buyer: "BBB_Z", sector: "Z", valueUsd: 0.3e9 },
];

const EXPORTS: { industry: string; country: string; valueUsd: number }[] = [
  { industry: "AAA_X", country: "BBB", valueUsd: 6e9 },
  { industry: "AAA_Y", country: "BBB", valueUsd: 1e9 },
  { industry: "AAA_Z", country: "BBB", valueUsd: 0.5e9 },
  { industry: "BBB_X", country: "AAA", valueUsd: 2e9 },
  { industry: "BBB_Y", country: "AAA", valueUsd: 0.8e9 },
  { industry: "BBB_Z", country: "AAA", valueUsd: 0.4e9 },
];

const PRODUCT_DATA: ProductData[] = [
  {
    hs6: "111111",
    name: "widgets",
    exporter: "AAA",
    sourceSector: "X",
    endUseSourceSectors: ["X"],
    userSectors: ["Y"],
    flows: [{ country: "BBB", valueUsd: 1e9, importerTotalUsd: 4e9 }],
  },
];

export function fixtureInput(): ModelInput {
  return {
    industries: INDUSTRIES.map((d) => ({
      id: d.id,
      country: d.country,
      sector: d.sector,
      outputUsd: d.outputUsd,
    })),
    links: LINKS.map((l) => ({ seller: l.seller, buyer: l.buyer, valueUsd: l.valueUsd, display: l.display })),
    sectorInputs: SECTOR_INPUTS.map((s) => ({ buyer: s.buyer, sector: s.sector, valueUsd: s.valueUsd })),
    exports: EXPORTS.map((e) => ({ industry: e.industry, country: e.country, valueUsd: e.valueUsd })),
    products: PRODUCT_DATA,
  };
}

export function fixtureIndustries(): IndustryInfo[] {
  return INDUSTRIES.map((d) => ({ ...d }));
}

export function fixtureBaseData(): BaseData {
  return {
    input: fixtureInput(),
    industries: fixtureIndustries(),
    countries: COUNTRIES.map((c) => ({ ...c })),
    sectors: SECTORS.map((s) => ({ ...s })),
    products: PRODUCTS.map((p) => ({ ...p })),
    baseFile: "stores/fixture.rl",
    loadMs: 0,
  };
}

/** Default assumptions for the fixture sectors. */
export function fixtureAssumptions(): Assumptions {
  return {
    critical: [
      { supplier: "X", buyer: "Y", on: true, setBy: "default" },
      { supplier: "X", buyer: "Z", on: true, setBy: "default" },
      { supplier: "HS:111111", buyer: "Y", on: true, setBy: "default" },
    ],
    substitution: [{ supplier: "Y", buyer: "Z", share: 0.5 }],
    endUse: [{ product: "111111", shares: null }],
  };
}

export interface FixtureStorePayload {
  industries: {
    id: string;
    country: string;
    sector: string;
    name: string;
    output_usd: number;
    intermediate_inputs_usd: number;
  }[];
  countries: { iso3: string; name: string; output_usd: number }[];
  sectors: { code: string; name: string }[];
  products: { hs6: string; name: string }[];
  supplies: {
    seller: string;
    buyer: string;
    value_usd: number;
    input_share: number;
    alloc_share: number;
    display: boolean;
  }[];
  inCountry: { industry: string; country: string }[];
  ofSector: { industry: string; sector: string }[];
  buysFromSector: { industry: string; sector: string; value_usd: number }[];
  exportsTo: { industry: string; country: string; value_usd: number }[];
  madeIn: { product: string; sector: string }[];
}

export function fixtureStorePayload(): FixtureStorePayload {
  const output = new Map(INDUSTRIES.map((d) => [d.id, d.outputUsd]));
  const buyerOutput = (id: string): number => output.get(id) ?? 0;
  const sellerOutput = (id: string): number => output.get(id) ?? 0;
  return {
    industries: INDUSTRIES.map((d) => ({
      id: d.id,
      country: d.country,
      sector: d.sector,
      name: d.name,
      output_usd: d.outputUsd,
      intermediate_inputs_usd: d.outputUsd * 0.5,
    })),
    countries: COUNTRIES.map((c) => ({ iso3: c.iso3, name: c.name, output_usd: c.outputUsd })),
    sectors: SECTORS.map((s) => ({ code: s.code, name: s.shortName })),
    products: PRODUCTS.map((p) => ({ hs6: p.hs6, name: p.name })),
    supplies: LINKS.map((l) => ({
      seller: l.seller,
      buyer: l.buyer,
      value_usd: l.valueUsd,
      input_share: l.valueUsd / buyerOutput(l.buyer),
      alloc_share: l.valueUsd / sellerOutput(l.seller),
      display: l.display,
    })),
    inCountry: INDUSTRIES.map((d) => ({ industry: d.id, country: d.country })),
    ofSector: INDUSTRIES.map((d) => ({ industry: d.id, sector: d.sector })),
    buysFromSector: SECTOR_INPUTS.map((s) => ({ industry: s.buyer, sector: s.sector, value_usd: s.valueUsd })),
    exportsTo: EXPORTS.map((e) => ({ industry: e.industry, country: e.country, value_usd: e.valueUsd })),
    madeIn: PRODUCTS.map((p) => ({ product: p.hs6, sector: p.sourceSector })),
  };
}

/** Write a small Relate base store for tests. Leaves the writer open on purpose:
 * Node cannot close a store, and tests use a unique file per run. */
export function writeFixtureStore(file: string): void {
  rmSync(file, { force: true });
  const db = Database.open(file);
  const conn = db.connect();
  conn.query("CREATE INDEX industry_id IF NOT EXISTS FOR (n:Industry) ON (n.id)");
  conn.query("CREATE INDEX country_iso3 IF NOT EXISTS FOR (n:Country) ON (n.iso3)");
  conn.query("CREATE INDEX sector_code IF NOT EXISTS FOR (n:Sector) ON (n.code)");

  const b = fixtureStorePayload();
  conn.query(
    "UNWIND $rows AS row CREATE (:Industry {id: row.id, country: row.country, sector: row.sector, " +
      "name: row.name, output_usd: row.output_usd, intermediate_inputs_usd: row.intermediate_inputs_usd})",
    { rows: b.industries },
  );
  conn.query("UNWIND $rows AS row CREATE (:Country {iso3: row.iso3, name: row.name, output_usd: row.output_usd})", {
    rows: b.countries,
  });
  conn.query("UNWIND $rows AS row CREATE (:Sector {code: row.code, name: row.name})", { rows: b.sectors });
  conn.query("UNWIND $rows AS row CREATE (:Product {hs6: row.hs6, name: row.name})", { rows: b.products });
  conn.query(
    "UNWIND $rows AS row MATCH (a:Industry {id: row.seller}) MATCH (b:Industry {id: row.buyer}) " +
      "CREATE (a)-[:SUPPLIES {value_usd: row.value_usd, input_share: row.input_share, " +
      "alloc_share: row.alloc_share, display: row.display}]->(b)",
    { rows: b.supplies },
  );
  conn.query(
    "UNWIND $rows AS row MATCH (i:Industry {id: row.industry}) MATCH (c:Country {iso3: row.country}) " +
      "CREATE (i)-[:IN_COUNTRY]->(c)",
    { rows: b.inCountry },
  );
  conn.query(
    "UNWIND $rows AS row MATCH (i:Industry {id: row.industry}) MATCH (s:Sector {code: row.sector}) " +
      "CREATE (i)-[:OF_SECTOR]->(s)",
    { rows: b.ofSector },
  );
  conn.query(
    "UNWIND $rows AS row MATCH (i:Industry {id: row.industry}) MATCH (s:Sector {code: row.sector}) " +
      "CREATE (i)-[:BUYS_FROM_SECTOR {value_usd: row.value_usd}]->(s)",
    { rows: b.buysFromSector },
  );
  conn.query(
    "UNWIND $rows AS row MATCH (i:Industry {id: row.industry}) MATCH (c:Country {iso3: row.country}) " +
      "CREATE (i)-[:EXPORTS_TO {value_usd: row.value_usd}]->(c)",
    { rows: b.exportsTo },
  );
  conn.query(
    "UNWIND $rows AS row MATCH (p:Product {hs6: row.product}) MATCH (s:Sector {code: row.sector}) " +
      "CREATE (p)-[:MADE_IN]->(s)",
    { rows: b.madeIn },
  );
  db.checkpoint();
}
