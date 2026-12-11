// One live Relate store for one scenario file. Node cannot close a store
// (Relate issue #1135), so the server forks this file and lets process exit be
// the close. Plain JavaScript on purpose: neither vitest nor the compiled
// server needs a build step to run it.
import { Database } from "@relate/relate";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { runEngine } from "./cypher-engine.mjs";

let db = null;
let conn = null;

function send(message) {
  if (process.send) process.send(message);
}

function plain(value) {
  if (typeof value === "bigint") {
    const asNumber = Number(value);
    return Number.isSafeInteger(asNumber) ? asNumber : value.toString();
  }
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(plain);
  const out = {};
  for (const key of Object.keys(value)) out[key] = plain(value[key]);
  return out;
}

function batches(rows, size) {
  const out = [];
  for (let at = 0; at < rows.length; at += size) out.push(rows.slice(at, at + size));
  return out;
}

function runBatched(query, rows, size) {
  for (const batch of batches(rows, size)) conn.query(query, { rows: batch });
}

function msSince(start) {
  return Math.round((performance.now() - start) * 10) / 10;
}

function groupSupplies(rows) {
  const groups = new Map();
  for (const row of rows) {
    let group = groups.get(row.seller);
    if (!group) {
      group = { seller: row.seller, loss: {} };
      groups.set(row.seller, group);
    }
    group.loss[row.buyer] = {
      lost_low_usd: row.lost_low_usd,
      lost_high_usd: row.lost_high_usd,
    };
  }
  return [...groups.values()];
}

function groupPassShares(rows) {
  const groups = new Map();
  for (const row of rows) {
    let group = groups.get(row.seller);
    if (!group) {
      group = { seller: row.seller, pass: {} };
      groups.set(row.seller, group);
    }
    group.pass[row.buyer] = row.pass_share;
  }
  return [...groups.values()];
}

function createScenarioNode(s) {
  conn.query(
    "CREATE (:Scenario {id: $id, name: $name, created: $created, data_version: $dataVersion, " +
      "base_file: $baseFile, shock_json: $shockJson, assumptions_json: $assumptionsJson, " +
      "fix_json: $fixJson, parent_id: $parentId})",
    {
      id: s.id,
      name: s.name,
      created: s.created,
      dataVersion: s.dataVersion,
      baseFile: s.baseFile,
      shockJson: s.shockJson,
      assumptionsJson: s.assumptionsJson,
      fixJson: s.fixJson,
      parentId: s.parentId,
    },
  );
}

function copyAndOpen(message, timings) {
  let start = performance.now();
  mkdirSync(dirname(message.scenarioFile), { recursive: true });
  // Byte copy, not copyFileSync: Windows can refuse CopyFileEx while the
  // base store's read handle is open, but a plain read/write copy works.
  writeFileSync(message.scenarioFile, readFileSync(message.baseSource));
  timings.copyMs = msSince(start);

  start = performance.now();
  db = Database.open(message.scenarioFile);
  conn = db.connect();
  // Internal writes are trusted and larger than the user-query timeout.
  conn.setStatementTimeout(0);
  timings.openMs = msSince(start);
}

/** Copy the base, then compute the ripple in this store with the Cypher engine. */
function handleRun(message) {
  const timings = {};
  const progress = (info, stage = "rounds") => send({ type: "progress", progress: { stage, ...info } });
  const empty = { round: 0, industriesHit: 0, lowSoFarUsd: 0, untracedLowUsd: 0, frontier: 0, elapsedMs: 0 };
  progress(empty, "copy");
  copyAndOpen(message, timings);
  createScenarioNode(message.scenario);
  progress(empty, "first-hop");
  const run = runEngine(conn, message.run, (info) => progress(info));
  progress({ ...empty, round: run.rounds.length }, "results");
  const start = performance.now();
  db.checkpoint();
  timings.checkpointMs = msSince(start);
  conn.setStatementTimeout(5000);
  return { timings, run };
}

function writeScenario(payload) {
  const timings = {};
  const s = payload.scenario;

  let start = performance.now();
  conn.query(
    "CREATE (:Scenario {id: $id, name: $name, created: $created, data_version: $dataVersion, " +
      "base_file: $baseFile, shock_json: $shockJson, assumptions_json: $assumptionsJson, " +
      "fix_json: $fixJson, parent_id: $parentId})",
    {
      id: s.id,
      name: s.name,
      created: s.created,
      dataVersion: s.dataVersion,
      baseFile: s.baseFile,
      shockJson: s.shockJson,
      assumptionsJson: s.assumptionsJson,
      fixJson: s.fixJson,
      parentId: s.parentId,
    },
  );
  timings.scenarioMs = msSince(start);

  start = performance.now();
  runBatched(
    "UNWIND $rows AS row MATCH (n:Industry {id: row.id}) SET n.loss_low_usd = row.loss_low_usd, " +
      "n.loss_high_usd = row.loss_high_usd, n.loss_low_pct = row.loss_low_pct, " +
      "n.loss_high_pct = row.loss_high_pct, n.order1_usd = row.order1_usd, " +
      "n.order2_usd = row.order2_usd, n.order3_usd = row.order3_usd, " +
      "n.further_usd = row.further_usd, n.main_order = row.main_order",
    payload.industries,
    20000,
  );
  timings.industriesMs = msSince(start);

  start = performance.now();
  runBatched(
    "UNWIND $rows AS row MATCH (c:Country {iso3: row.iso3}) SET c.loss_low_usd = row.loss_low_usd, " +
      "c.loss_high_usd = row.loss_high_usd, c.loss_low_pct = row.loss_low_pct, " +
      "c.loss_high_pct = row.loss_high_pct",
    payload.countries,
    5000,
  );
  timings.countriesMs = msSince(start);

  start = performance.now();
  for (let at = 0; at < payload.shockLinks.length; at += 5000) {
    conn.query(
      "UNWIND $rows AS row MATCH (s:Industry {id: $source}) MATCH (b:Industry {id: row.buyer}) " +
        "CREATE (s)-[:SHOCK_LINK {lost_low_usd: row.lost_low_usd, " +
        "lost_high_frac: row.lost_high_frac, via: row.via}]->(b)",
      { rows: payload.shockLinks.slice(at, at + 5000), source: payload.source },
    );
  }
  timings.shockLinksMs = msSince(start);

  start = performance.now();
  // Link losses only on display links, as requirements section 5 asks. Grouping
  // by seller means one id lookup and one adjacency scan per seller instead of
  // one buyer-index lookup per display link.
  runBatched(
    "UNWIND $rows AS g MATCH (s:Industry {id: g.seller})-[r:SUPPLIES]->(b) " +
      "WITH g, r, b, g.loss[b.id] AS loss WHERE loss IS NOT NULL " +
      "SET r.lost_low_usd = loss.lost_low_usd, r.lost_high_usd = loss.lost_high_usd",
    groupSupplies(payload.supplies),
    20000,
  );
  timings.suppliesMs = msSince(start);

  start = performance.now();
  // pass_share is only needed where a substitution share changes it; default
  // assumptions write none and the query falls back to alloc_share.
  if (payload.passShares.length > 0) {
    runBatched(
      "UNWIND $rows AS g MATCH (s:Industry {id: g.seller})-[r:SUPPLIES]->(b) " +
        "WITH g, r, b, g.pass[b.id] AS pass WHERE pass IS NOT NULL " +
        "SET r.pass_share = pass",
      groupPassShares(payload.passShares),
      20000,
    );
  }
  timings.passSharesMs = msSince(start);
  timings.rows = {
    industries: payload.industries.length,
    countries: payload.countries.length,
    shockLinks: payload.shockLinks.length,
    supplies: payload.supplies.length,
    passShares: payload.passShares.length,
  };
  return timings;
}

function handleInit(message) {
  try {
    const timings = {};
    let start = performance.now();
    if (message.mode === "run") {
      const { timings: runTimings, run } = handleRun(message);
      send({ type: "ready", timings: runTimings, run });
      return;
    }
    if (message.mode === "create") {
      mkdirSync(dirname(message.scenarioFile), { recursive: true });
      // Byte copy, not copyFileSync: Windows can refuse CopyFileEx while the
      // base store's read handle is open, but a plain read/write copy works.
      writeFileSync(message.scenarioFile, readFileSync(message.baseSource));
      timings.copyMs = msSince(start);

      start = performance.now();
      db = Database.open(message.scenarioFile);
      conn = db.connect();
      // Internal writes are trusted and larger than the user-query timeout.
      conn.setStatementTimeout(0);
      timings.openMs = msSince(start);

      Object.assign(timings, writeScenario(message.payload));

      start = performance.now();
      db.checkpoint();
      timings.checkpointMs = msSince(start);
      conn.setStatementTimeout(5000);
    } else {
      db = Database.open(message.scenarioFile, { readOnly: message.readOnly });
      conn = db.connect();
      conn.setStatementTimeout(5000);
    }
    send({ type: "ready", timings });
  } catch (error) {
    send({ type: "init-error", message: error instanceof Error ? error.message : String(error) });
  }
}

function handleQuery(message) {
  const started = performance.now();
  try {
    let queryType = "r";
    if (message.type === "cypher") {
      const plan = conn.query("EXPLAIN " + message.query, message.params ?? {});
      queryType = plan.queryType;
      if (queryType !== "r") {
        send({ type: "error", id: message.id, message: "Only read queries are allowed." });
        return;
      }
    }
    if (typeof message.timeoutMs === "number" && message.timeoutMs > 0) {
      conn.setStatementTimeout(message.timeoutMs);
    }
    const result = conn.query(message.query, message.params ?? {});
    const rows = result.rows.map((row) => plain(row));
    send({
      type: "result",
      id: message.id,
      columns: result.columns,
      rows,
      ms: performance.now() - started,
      queryType,
    });
  } catch (error) {
    send({ type: "error", id: message.id, message: error instanceof Error ? error.message : String(error) });
  }
}

process.on("message", (message) => {
  if (!message || typeof message !== "object") return;
  if (message.type === "init") handleInit(message);
  else if (message.type === "query" || message.type === "cypher") handleQuery(message);
  else if (message.type === "shutdown") process.exit(0);
});
