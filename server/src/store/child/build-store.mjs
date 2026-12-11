// Builds a Relate store from a neutral JSON fixture payload and exits, so the
// store file is no longer held open before tests copy it.
import { Database } from "@relate/relate";
import { readFileSync, rmSync } from "node:fs";

const payloadPath = process.argv[2];
const storePath = process.argv[3];
if (!payloadPath || !storePath) {
  console.error("usage: build-store.mjs <payload.json> <store.rl>");
  process.exit(2);
}

const payload = JSON.parse(readFileSync(payloadPath, "utf8"));
rmSync(storePath, { force: true });
const db = Database.open(storePath);
const conn = db.connect();

function batched(query, rows) {
  for (let at = 0; at < rows.length; at += 500) conn.query(query, { rows: rows.slice(at, at + 500) });
}

conn.query("CREATE INDEX industry_id IF NOT EXISTS FOR (n:Industry) ON (n.id)");
conn.query("CREATE INDEX country_iso3 IF NOT EXISTS FOR (n:Country) ON (n.iso3)");
conn.query("CREATE INDEX sector_code IF NOT EXISTS FOR (n:Sector) ON (n.code)");
batched(
  "UNWIND $rows AS row CREATE (:Industry {id: row.id, country: row.country, sector: row.sector, " +
    "name: row.name, output_usd: row.output_usd, intermediate_inputs_usd: row.intermediate_inputs_usd})",
  payload.industries,
);
batched(
  "UNWIND $rows AS row CREATE (:Country {iso3: row.iso3, name: row.name, output_usd: row.output_usd})",
  payload.countries,
);
batched("UNWIND $rows AS row CREATE (:Sector {code: row.code, name: row.name})", payload.sectors);
batched("UNWIND $rows AS row CREATE (:Product {hs6: row.hs6, name: row.name})", payload.products);
batched(
  "UNWIND $rows AS row MATCH (a:Industry {id: row.seller}) MATCH (b:Industry {id: row.buyer}) " +
    "CREATE (a)-[:SUPPLIES {value_usd: row.value_usd, input_share: row.input_share, " +
    "alloc_share: row.alloc_share, display: row.display}]->(b)",
  payload.supplies,
);
batched(
  "UNWIND $rows AS row MATCH (i:Industry {id: row.industry}) MATCH (c:Country {iso3: row.country}) " +
    "CREATE (i)-[:IN_COUNTRY]->(c)",
  payload.inCountry,
);
batched(
  "UNWIND $rows AS row MATCH (i:Industry {id: row.industry}) MATCH (s:Sector {code: row.sector}) " +
    "CREATE (i)-[:OF_SECTOR]->(s)",
  payload.ofSector,
);
batched(
  "UNWIND $rows AS row MATCH (i:Industry {id: row.industry}) MATCH (s:Sector {code: row.sector}) " +
    "CREATE (i)-[:BUYS_FROM_SECTOR {value_usd: row.value_usd}]->(s)",
  payload.buysFromSector,
);
batched(
  "UNWIND $rows AS row MATCH (i:Industry {id: row.industry}) MATCH (c:Country {iso3: row.country}) " +
    "CREATE (i)-[:EXPORTS_TO {value_usd: row.value_usd}]->(c)",
  payload.exportsTo,
);
batched(
  "UNWIND $rows AS row MATCH (p:Product {hs6: row.product}) MATCH (s:Sector {code: row.sector}) " +
    "CREATE (p)-[:MADE_IN]->(s)",
  payload.madeIn,
);
db.checkpoint();