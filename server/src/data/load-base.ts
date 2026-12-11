// Reads the base store (read-only) into engine arrays plus the catalog.
import { Database } from "@relate/relate";
import type { Row } from "@relate/relate";
import type { ModelInput, ProductData } from "@ripple/engine";
import type { CountryInfo, ProductInfo, SectorInfo } from "@ripple/shared";
import { regionDisplayName } from "@ripple/shared";
import { isAbsolute, relative, resolve } from "node:path";
import type { BaseData, IndustryInfo, LoadBaseData } from "./types.js";

const num = (v: unknown): number => Number(v ?? 0);
const str = (v: unknown): string => String(v ?? "");
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

function nameOf(map: Map<number, string>, key: unknown): string {
  const v = map.get(num(key));
  if (v === undefined) throw new Error(`Base store: unknown node id ${String(key)}`);
  return v;
}

export const loadBaseData: LoadBaseData = (storePath: string): BaseData => {
  const t0 = Date.now();
  const abs = isAbsolute(storePath) ? storePath : resolve(storePath);
  const db = Database.open(abs, { readOnly: true });
  const conn = db.connect();
  const q = (cypher: string): Row[] => conn.query(cypher).rows;

  // Relationships are read by node id(): joining on string properties is about
  // 4x slower in Relate 1.5.0 (measured).
  const sectorRows = q(
    "MATCH (s:Sector) RETURN id(s) AS k, s.code AS code ORDER BY code",
  );
  const sectorByKey = new Map(sectorRows.map((r) => [num(r.k), str(r.code)]));
  const sectors: SectorInfo[] = q(
    "MATCH (s:Sector) RETURN id(s) AS k, s.code AS code, s.name AS name, s.short_name AS short_name, s.export_noun AS noun ORDER BY code",
  ).map((r) => ({ code: str(r.code), name: str(r.name), shortName: str(r.short_name), exportNoun: str(r.noun) }));

  // ICIO regions that group smaller countries get a plain display name
  // ("Eastern Asia unspecified" becomes "Rest of Eastern Asia").
  const displayName = (r: Record<string, unknown>): string =>
    r.eco === true || r.in_model !== true ? str(r.name) : regionDisplayName(str(r.iso3), str(r.name));
  const countryRows = q(
    "MATCH (c:Country) RETURN id(c) AS k, c.iso3 AS iso3, c.name AS name, c.output_usd AS out, c.is_economy AS eco, c.in_model AS in_model ORDER BY iso3",
  );
  // Importers without an ICIO area exist only as flow destinations.
  const countries: CountryInfo[] = countryRows
    .filter((r) => r.in_model === true)
    .map((r) => ({ iso3: str(r.iso3), name: displayName(r), outputUsd: num(r.out), isEconomy: r.eco === true }));
  const countryName = new Map(countryRows.map((r) => [str(r.iso3), displayName(r)]));
  const inModel = new Set(countries.map((c) => c.iso3));

  const industryRows = q(
    "MATCH (i:Industry) RETURN id(i) AS k, i.id AS id, i.country AS country, i.sector AS sector, i.name AS name, i.output_usd AS out ORDER BY id",
  );
  const industryByKey = new Map(industryRows.map((r) => [num(r.k), str(r.id)]));
  const countryByKey = new Map(countryRows.map((r) => [num(r.k), str(r.iso3)]));
  const industries: IndustryInfo[] = industryRows.map((r) => ({
    id: str(r.id),
    country: str(r.country),
    sector: str(r.sector),
    name: str(r.name),
    countryName: countryName.get(str(r.country)) ?? str(r.country),
    outputUsd: num(r.out),
  }));
  const shortName = new Map(sectors.map((s) => [s.code, s.shortName]));
  for (const d of industries) d.name = shortName.get(d.sector) ?? d.name;

  const links = q(
    "MATCH (a:Industry)-[r:SUPPLIES]->(b:Industry) RETURN id(a) AS s, id(b) AS b, r.value_usd AS v, r.display AS d",
  ).map((r) => ({ seller: nameOf(industryByKey, r.s), buyer: nameOf(industryByKey, r.b), valueUsd: num(r.v), display: r.d === true }));

  const sectorInputs = q(
    "MATCH (b:Industry)-[r:BUYS_FROM_SECTOR]->(s:Sector) RETURN id(b) AS b, id(s) AS s, r.value_usd AS v",
  ).map((r) => ({ buyer: nameOf(industryByKey, r.b), sector: nameOf(sectorByKey, r.s), valueUsd: num(r.v) }));

  const exportsList = q(
    "MATCH (i:Industry)-[r:EXPORTS_TO]->(c:Country) RETURN id(i) AS i, id(c) AS c, r.value_usd AS v",
  ).map((r) => ({ industry: nameOf(industryByKey, r.i), country: nameOf(countryByKey, r.c), valueUsd: num(r.v) }));

  const productRows = q(
    "MATCH (p:Product) RETURN p.hs6 AS hs6, p.name AS name, p.noun AS noun, p.exporter AS exporter, p.source_sector AS sector, p.user_sectors AS users, p.end_use_source_sectors AS endsrc, p.exporter_total_usd AS total ORDER BY hs6",
  );
  const shipRows = q(
    "MATCH (a:Country)-[r:SHIPS]->(b:Country) RETURN r.hs6 AS hs6, a.iso3 AS from, b.iso3 AS to, r.value_usd AS v, r.importer_total_usd AS t",
  );

  const products: ProductInfo[] = [];
  const productData: ProductData[] = [];
  for (const p of productRows) {
    const hs6 = str(p.hs6);
    const flows = shipRows.filter((s) => str(s.hs6) === hs6);
    products.push({
      hs6,
      name: str(p.name),
      // 8541_8542 has no noun in products.json; "semiconductors" reads in "cuts ... exports".
      noun: str(p.noun) === str(p.name) ? str(p.name).replace(/\s*\(.*\)$/, "") : str(p.noun),
      exporter: str(p.exporter),
      sourceSector: str(p.sector),
      userSectors: strList(p.users),
      exporterTotalUsd: num(p.total),
      destinations: flows.map((s) => str(s.to)).filter((c) => inModel.has(c)),
    });
    // A product shock needs each importer's total imports for the high end.
    // Products without them (8541_8542) are in the catalog only.
    if (flows.length > 0 && flows.every((s) => s.t !== null && s.t !== undefined)) {
      productData.push({
        hs6,
        name: str(p.name),
        exporter: str(p.exporter),
        sourceSector: str(p.sector),
        endUseSourceSectors: strList(p.endsrc),
        userSectors: strList(p.users),
        flows: flows.map((s) => ({ country: str(s.to), valueUsd: num(s.v), importerTotalUsd: num(s.t) })),
      });
    }
  }

  const input: ModelInput = {
    industries: industryRows.map((r) => ({
      id: str(r.id),
      country: str(r.country),
      sector: str(r.sector),
      outputUsd: num(r.out),
    })),
    links,
    sectorInputs,
    exports: exportsList,
    products: productData,
  };

  const baseFile = relative(resolve(import.meta.dirname, "..", "..", "..", ".."), abs).replaceAll("\\", "/");
  return { input, industries, countries, sectors, products, baseFile, loadMs: Date.now() - t0 };
};
