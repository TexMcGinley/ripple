// The ripple, computed inside the scenario's Relate file with Cypher, round by
// round. State lives in node properties; each step is one aggregate query.
// Semantics follow engine/src/run.ts (the reference); the order of operations
// is kept the same so both engines agree to rounding (tests and
// `npm run check:engine` compare them). Method: docs/engine-cypher-spec.md.
//
// Speed notes (measured on the real base store, Relate 1.5.0): a property
// write costs about 20 microseconds, so working state is written only on
// industries the shock reaches, read with coalesce(), and tagged with its
// round number instead of being cleared every round. A seller whose window
// is not longer than the smallest stock its buyers hold passes nothing on
// (exactly as run.ts drops flows whose window reaches 0), so it is skipped.
import { checkCode, linkStockExpr, stockParts, subExpr } from "./engine-queries.mjs";

const DAYS = 365.0;
/** Link losses below this are not written (requirements: trace upstream view). */
const LINK_MIN_USD = 1e4;
const ORDER_PROPS = ["order1_usd", "order2_usd", "order3_usd", "further_usd"];
/** Industries kept per round as REACHED relationships (engine/src/run.ts REACHED_TOP). */
const REACHED_TOP = 250;

function msSince(start) {
  return Math.round((performance.now() - start) * 10) / 10;
}

function num(value) {
  if (typeof value === "bigint") return Number(value);
  return typeof value === "number" ? value : Number(value ?? 0);
}

/** Wraps a connection; with RIPPLE_ENGINE_PROFILE=1 it prints time per query to stderr. */
function querier(conn) {
  const profile = process.env.RIPPLE_ENGINE_PROFILE === "1" ? new Map() : null;
  const q = (text, params = {}) => {
    if (!profile) return conn.query(text, params);
    const started = performance.now();
    const result = conn.query(text, params);
    const key = text.slice(0, 90);
    const entry = profile.get(key) ?? { n: 0, ms: 0 };
    entry.n += 1;
    entry.ms += performance.now() - started;
    profile.set(key, entry);
    return result;
  };
  const report = () => {
    if (!profile) return;
    for (const [key, e] of [...profile.entries()].sort((a, b) => b[1].ms - a[1].ms)) {
      process.stderr.write(`${Math.round(e.ms)} ms x${e.n}: ${key}\n`);
    }
  };
  return { q, report };
}

/**
 * Runs the engine on an open connection. `input` is built by the server
 * (server/src/scenario/run-input.ts). Calls `progress(info)` after each round.
 * Returns run statistics; results stay in the store.
 */
export function runEngine(conn, input, progress = () => {}) {
  const t0 = performance.now();
  const timings = {};
  const { q, report } = querier(conn);
  const one = (text, params = {}) => q(text, params).rows[0] ?? {};

  const src = input.source;
  const days = input.durationDays;
  const crit = input.critical.map((c) => ({ ...c, code: checkCode(c.supplier) }));
  const critProps = crit.map((c) => ({ rate: `tmp_crit_${c.code}_rate`, den: `tmp_den_${c.code}` }));
  const criticalKeys = [...crit.map((c) => c.code), input.supplierKey];
  const sub = subExpr(input.substitution, "j.sector", "k.sector");
  // Integer-looking numbers arrive as integers; every query floats them where it divides.
  const base = { src, days, T: input.thresholdUsd, minStock: input.minStockBySeller, eps: input.windowEps ?? 0 };

  // 1. Results that every industry carries, and each buyer's default days of stock.
  let start = performance.now();
  q(
    "MATCH (j:Industry) SET j.stock_days = toFloat(coalesce($stockBuyer[j.sector], 0.0)), " +
      "j.loss_low_usd = 0.0, j.loss_high_usd = 0.0, j.loss_low_pct = 0.0, j.loss_high_pct = 0.0",
    { stockBuyer: input.stockBuyer },
  );
  crit.forEach((c, k) => {
    q(
      "MATCH (j:Industry)-[b:BUYS_FROM_SECTOR]->(:Sector {code: $code}) WHERE j.sector IN $buyers " +
        `SET j.${critProps[k].den} = toFloat(b.value_usd) / 365.0`,
      { code: c.code, buyers: c.buyers },
    );
  });
  timings.initMs = msSince(start);

  // 2. First hop: SHOCK_LINKs with the annual flow and the raw lost flow.
  start = performance.now();
  const destParams = {
    allDest: input.destinations === "all",
    dest: input.destinations === "all" ? [] : input.destinations,
  };
  let directAnnual;
  if (input.kind === "industry") {
    q(
      "MATCH (s:Industry {id: $src})-[r:SUPPLIES]->(b:Industry) " +
        "WHERE b <> s AND ($outputMode OR (b.country <> s.country AND ($allDest OR b.country IN $dest))) " +
        "CREATE (s)-[:SHOCK_LINK {flow_usd: toFloat(r.value_usd), lost_usd: toFloat($cut) * r.value_usd, den_usd: 0.0, via: $via}]->(b)",
      { src, outputMode: input.outputMode, cut: input.cut, via: input.via, ...destParams },
    );
    const direct = input.outputMode
      ? one("MATCH (s:Industry {id: $src}) RETURN toFloat($cut) * s.output_usd AS usd", { src, cut: input.cut })
      : one(
          "MATCH (s:Industry {id: $src})-[e:EXPORTS_TO]->(c:Country) " +
            "WHERE c.iso3 <> s.country AND ($allDest OR c.iso3 IN $dest) RETURN toFloat($cut) * sum(e.value_usd) AS usd",
          { src, cut: input.cut, ...destParams },
        );
    directAnnual = num(direct.usd);
  } else {
    q(
      "MATCH (s:Industry {id: $src}) UNWIND $rows AS row MATCH (b:Industry {id: row.buyer}) " +
        "CREATE (s)-[:SHOCK_LINK {flow_usd: toFloat(row.flow_usd), lost_usd: toFloat(row.lost_usd), den_usd: toFloat(row.den_usd), via: $via}]->(b)",
      { src, rows: input.productHops, via: input.via },
    );
    directAnnual = input.productDirectAnnualUsd;
  }

  // 3. A "move supply" fix changes two first-hop shortfalls (caps as in run.ts).
  const fixApplied = input.fix ? applyFix(q, one, src, input.fix, days) : null;

  // 4. First-hop state: effective daily rate, window, high-end fractions.
  const firstCrit =
    input.firstSlot >= 0
      ? `, b.${critProps[input.firstSlot].rate} = coalesce(b.${critProps[input.firstSlot].rate}, 0.0) + rate`
      : "";
  q(
    "MATCH (s:Industry {id: $src})-[f:SHOCK_LINK]->(b:Industry) " +
      "OPTIONAL MATCH (b)-[bs:BUYS_FROM_SECTOR]->(:Sector {code: $srcSector}) " +
      "WITH f, b, CASE WHEN $isProduct THEN f.den_usd ELSE toFloat(coalesce(bs.value_usd, 0.0)) END AS den, " +
      "f.lost_usd * (1.0 - toFloat(coalesce($subFirst[b.sector], 0.0))) AS eff, " +
      "toFloat($days) - toFloat(coalesce($firstStock[b.sector], 0.0)) AS w0 " +
      "WITH f, b, den, eff, CASE WHEN w0 > 0 THEN w0 ELSE 0.0 END AS w " +
      "WITH f, b, den, eff, w, eff / 365.0 AS rate " +
      "SET f.lost_rate = rate, f.window_days = w, f.lost_low_usd = rate * w, " +
      "f.lost_high_frac = CASE WHEN den > 0 THEN (CASE WHEN eff / den < 1.0 THEN eff / den ELSE 1.0 END) ELSE 0.0 END " +
      "WITH b, f, eff, w, rate WHERE rate > 0 AND w > 0 " +
      "SET b.tmp_in_round = 1, b.tmp_in_low_rate = rate, b.tmp_in_low_wusd = rate * w, " +
      "b.tmp_in_high_rate = rate, b.tmp_in_high_wusd = rate * w" +
      firstCrit +
      ", b.tmp_prod_frac = CASE WHEN $productCrit AND b.sector IN $productBuyers AND f.den_usd > 0 AND f.lost_usd > 0 " +
      "THEN (CASE WHEN f.lost_usd * (eff / f.lost_usd) / f.den_usd < 1.0 THEN f.lost_usd * (eff / f.lost_usd) / f.den_usd ELSE 1.0 END) ELSE 0.0 END",
    {
      ...base,
      srcSector: input.sourceSector,
      isProduct: input.kind === "product",
      subFirst: input.subFirst,
      firstStock: input.firstStock,
      productCrit: input.productBuyers.length > 0,
      productBuyers: input.productBuyers,
    },
  );
  timings.firstHopMs = msSince(start);

  // 5. Rounds.
  start = performance.now();
  const queries = buildRoundQueries(crit, critProps, input.stockOverrides, input.substitution);
  const rounds = [];
  // Time spent finding each round's REACHED industries and main links (run report).
  const reachedClock = { ms: 0 };
  const state = runRounds(q, queries, base, input, { low: true, high: true }, rounds, progress, t0, reachedClock);
  let roundsHigh = state.roundsHigh;
  let runawayGuard = false;
  const ceiling = one(
    "MATCH (j:Industry) WHERE j.output_usd > 0 " +
      "RETURN count(j) AS n, sum(CASE WHEN coalesce(j.high_frac, 0.0) >= toFloat($f) THEN 1 ELSE 0 END) AS at",
    { f: input.runawayF },
  );
  if (num(ceiling.at) > input.runawayShare * num(ceiling.n)) {
    // Runaway guard: rerun the high end alone with critical inputs in rounds 1 to 3 only.
    runawayGuard = true;
    resetHigh(q, critProps, base, input);
    for (const r of rounds) {
      r.addedHighUsd = 0;
      r.frontierHigh = 0;
      r.untracedHighUsd = 0;
      for (const x of r.reached) x.usdHigh = 0;
    }
    const again = runRounds(q, queries, base, { ...input, critRounds: 3 }, { low: false, high: true }, rounds, progress, t0, reachedClock);
    roundsHigh = again.roundsHigh;
  }
  timings.roundsMs = msSince(start);
  timings.reachedFindMs = Math.round(reachedClock.ms * 10) / 10;

  // 6. Final results on industries and countries.
  start = performance.now();
  q(
    "MATCH (j:Industry) WHERE j.loss_low_usd > 0 OR j.loss_high_usd > 0 " +
      "WITH j, j.output_usd * toFloat($days) / 365.0 AS xs, " +
      "CASE WHEN j.low_rate > 0 THEN j.loss_low_usd / j.low_rate ELSE 0.0 END AS wl, " +
      "CASE WHEN j.tmp_win_high_rate > 0 THEN j.loss_high_usd / j.tmp_win_high_rate ELSE 0.0 END AS wh, " +
      "coalesce(j.order1_usd, 0.0) AS o1, coalesce(j.order2_usd, 0.0) AS o2, " +
      "coalesce(j.order3_usd, 0.0) AS o3, coalesce(j.further_usd, 0.0) AS o4 " +
      "SET j.loss_low_pct = CASE WHEN xs > 0 THEN j.loss_low_usd / xs ELSE 0.0 END, " +
      "j.loss_high_pct = CASE WHEN xs > 0 THEN j.loss_high_usd / xs ELSE 0.0 END, " +
      "j.order1_usd = o1, j.order2_usd = o2, j.order3_usd = o3, j.further_usd = o4, " +
      "j.window_low_days = wl, j.window_high_days = wh, " +
      "j.start_day = CASE WHEN wl > 0 AND toFloat($days) - wl > 0 THEN toFloat($days) - wl ELSE 0.0 END, " +
      "j.first_short_day = CASE WHEN coalesce(j.tmp_win_max, 0.0) > 0 AND toFloat($days) - j.tmp_win_max > 0 " +
      "THEN toFloat($days) - j.tmp_win_max ELSE 0.0 END, " +
      "j.main_order = CASE WHEN o4 > o1 AND o4 > o2 AND o4 > o3 THEN 4 " +
      "WHEN o3 > o1 AND o3 > o2 THEN 3 WHEN o2 > o1 THEN 2 ELSE 1 END, " +
      "j.high_reason = CASE WHEN j.output_usd > 0 AND coalesce(j.tmp_crit_arg, -1) >= 0 AND " +
      "j.tmp_crit_max > coalesce(j.tmp_cum_high_rate, 0.0) / (j.output_usd / 365.0) " +
      "THEN $keys[toInteger(j.tmp_crit_arg)] ELSE null END",
    { ...base, keys: criticalKeys },
  );
  q(
    "MATCH (j:Industry) WITH j.country AS c, sum(j.output_usd) AS out, " +
      "sum(CASE WHEN j.id <> $src THEN j.loss_low_usd ELSE 0.0 END) AS low, " +
      "sum(CASE WHEN j.id <> $src THEN j.loss_high_usd ELSE 0.0 END) AS high " +
      "MATCH (n:Country {iso3: c}) WITH n, low, high, toFloat(out) * toFloat($days) / 365.0 AS xs " +
      "SET n.loss_low_usd = low, n.loss_high_usd = high, " +
      "n.loss_low_pct = CASE WHEN xs > 0 THEN low / xs ELSE 0.0 END, " +
      "n.loss_high_pct = CASE WHEN xs > 0 THEN high / xs ELSE 0.0 END",
    base,
  );
  timings.resultsMs = msSince(start);

  // 7. Lost USD on links, from each seller's totals and windows: exact for one
  // path, approximate where paths with different windows met.
  start = performance.now();
  const lp = stockParts(input.stockOverrides, "j.sector", "k");
  const linkStock = linkStockExpr(lp, "k");
  const linkValue = input.substitution.length ? `toFloat(r.value_usd) * (1.0 - ${sub})` : "toFloat(r.value_usd)";
  // A link carries at most its seller's loss, so sellers under the cut-off are skipped.
  const links = one(
    "MATCH (src:Industry {id: $src}) " +
      `MATCH (j:Industry) WHERE (j.loss_low_usd >= ${LINK_MIN_USD}.0 AND j.window_low_days > coalesce($minStock[j.sector], 0.0)) ` +
      `OR (j.loss_high_usd >= ${LINK_MIN_USD}.0 AND j.window_high_days > coalesce($minStock[j.sector], 0.0)) ` +
      "WITH src, j, coalesce(j.low_rate, 0.0) / j.output_usd AS lf, coalesce(j.tmp_win_high_rate, 0.0) / j.output_usd AS hf, " +
      `coalesce(j.window_low_days, 0.0) AS lwin, coalesce(j.window_high_days, 0.0) AS hwin, ${lp.seller} AS so ` +
      "MATCH (j)-[r:SUPPLIES]->(k:Industry) WHERE k <> src " +
      `WITH r, ${linkValue} AS v, lf, hf, lwin, hwin, ${linkStock} AS st ` +
      "WITH r, CASE WHEN lwin > st THEN v * lf * (lwin - st) ELSE 0.0 END AS lo, " +
      "CASE WHEN hwin > st THEN v * hf * (hwin - st) ELSE 0.0 END AS hi " +
      `WHERE lo >= ${LINK_MIN_USD}.0 OR hi >= ${LINK_MIN_USD}.0 ` +
      "SET r.lost_low_usd = lo, r.lost_high_usd = hi RETURN count(r) AS n",
    base,
  );
  for (const p of input.substitution) {
    q(
      "MATCH (j:Industry {sector: $s})-[r:SUPPLIES]->(k:Industry {sector: $b}) SET r.pass_share = r.alloc_share * (1.0 - toFloat($share))",
      { s: checkCode(p.supplier), b: checkCode(p.buyer), share: p.share },
    );
  }
  timings.linksMs = msSince(start);
  timings.linkRows = num(links.n);

  // 8. Scenario statistics and Round nodes; working properties removed.
  start = performance.now();
  const untracedLow = rounds.reduce((a, r) => a + r.untracedLowUsd, 0);
  const untracedHigh = rounds.reduce((a, r) => a + r.untracedHighUsd, 0);
  const directHitUsd = directAnnual * (days / DAYS);
  q(
    "MATCH (s:Scenario {id: $id}) SET s.engine = 'cypher-v2', s.duration_days = toFloat($days), s.threshold_usd = toFloat($T), " +
      "s.source_id = $src, s.supplier_key = $key, s.direct_hit_usd = toFloat($direct), " +
      "s.rounds_low = $rl, s.rounds_high = $rh, s.runaway_guard = $guard, " +
      "s.untraced_low_usd = toFloat($ul), s.untraced_high_usd = toFloat($uh), " +
      "s.fix_applied_usd = toFloat($fa), s.fix_cap_usd = toFloat($fc), s.ms = toFloat($ms), s.max_rounds = $maxRounds",
    {
      ...base,
      id: input.scenarioId,
      key: input.supplierKey,
      direct: directHitUsd,
      rl: state.roundsLow,
      rh: roundsHigh,
      guard: runawayGuard,
      ul: untracedLow,
      uh: untracedHigh,
      fa: fixApplied ? fixApplied.appliedUsd : 0,
      fc: fixApplied ? fixApplied.capUsd : 0,
      ms: msSince(t0),
      maxRounds: input.maxRounds,
    },
  );
  q(
    "MATCH (s:Scenario {id: $id}) UNWIND $rows AS row " +
      "CREATE (s)-[:HAS_ROUND]->(:Round {n: row.n, added_low_usd: toFloat(row.addedLowUsd), added_high_usd: toFloat(row.addedHighUsd), " +
      "frontier: row.frontier, frontier_low: row.frontierLow, frontier_high: row.frontierHigh, " +
      "untraced_low_usd: toFloat(row.untracedLowUsd), untraced_high_usd: toFloat(row.untracedHighUsd), " +
      "industries_hit: row.industriesHit, low_so_far_usd: toFloat(row.lowSoFarUsd), ms: toFloat(row.ms), " +
      "reached_count: row.reachedCount})",
    { id: input.scenarioId, rows: rounds.map(({ reached: _r, ...row }) => row) },
  );
  // The ripple's history, queryable in Cypher: which industries each round reached, and through whom.
  start = performance.now();
  const reachedRows = rounds.flatMap((r) => r.reached.map((x) => ({ n: r.n, ...x })));
  if (reachedRows.length > 0) {
    q(
      "MATCH (s:Scenario {id: $id})-[:HAS_ROUND]->(r:Round) WITH r UNWIND $rows AS row WITH r, row WHERE row.n = r.n " +
        "MATCH (k:Industry {id: row.id}) " +
        "CREATE (r)-[:REACHED {usd_low: toFloat(row.usdLow), usd_high: toFloat(row.usdHigh), via: row.via}]->(k)",
      { id: input.scenarioId, rows: reachedRows },
    );
  }
  timings.reachedWriteMs = msSince(start);
  start = performance.now();
  const tmp = [
    "tmp_in_round", "tmp_in_low_rate", "tmp_in_low_wusd", "tmp_in_high_rate", "tmp_in_high_wusd",
    "tmp_dl_send", "tmp_dl_rate", "tmp_dl_win", "tmp_dh_send", "tmp_dh_rate", "tmp_dh_win",
    "tmp_cum_high_rate", "tmp_crit_max", "tmp_crit_arg", "tmp_prod_frac", "tmp_win_high_rate", "tmp_win_max",
    ...critProps.flatMap((p) => [p.rate, p.den]),
  ];
  const touched = ["j.tmp_in_round IS NOT NULL", ...critProps.map((p) => `j.${p.den} IS NOT NULL`)].join(" OR ");
  q(`MATCH (j:Industry) WHERE ${touched} REMOVE ${tmp.map((p) => `j.${p}`).join(", ")}`);
  timings.writeMs = msSince(start);
  report();

  return {
    ms: msSince(t0),
    timings,
    roundsLow: state.roundsLow,
    roundsHigh,
    runawayGuard,
    rounds,
    directHitUsd,
    untracedLowUsd: untracedLow,
    untracedHighUsd: untracedHigh,
    fix: fixApplied,
  };
}

function applyFix(q, one, src, fix, days) {
  const toShock = days / DAYS;
  const row = one(
    "OPTIONAL MATCH (:Industry {id: $src})-[t:SHOCK_LINK]->(:Industry {id: $to}) " +
      "OPTIONAL MATCH (:Industry {id: $src})-[f:SHOCK_LINK]->(:Industry {id: $from}) " +
      "RETURN t.lost_usd AS toLost, f.flow_usd AS fromFlow, f.lost_usd AS fromLost",
    { src, to: fix.to, from: fix.from },
  );
  const has = row.toLost !== null && row.toLost !== undefined && row.fromFlow !== null && row.fromFlow !== undefined;
  const cap = has ? Math.max(0, Math.min(num(row.toLost), num(row.fromFlow) - num(row.fromLost))) : 0;
  const applied = Math.max(0, Math.min(fix.amountUsd / toShock, cap));
  if (applied > 0) {
    q("MATCH (:Industry {id: $src})-[t:SHOCK_LINK]->(:Industry {id: $to}) SET t.lost_usd = t.lost_usd - toFloat($a)", {
      src,
      to: fix.to,
      a: applied,
    });
    q("MATCH (:Industry {id: $src})-[f:SHOCK_LINK]->(:Industry {id: $from}) SET f.lost_usd = f.lost_usd + toFloat($a)", {
      src,
      from: fix.from,
      a: applied,
    });
  }
  return { appliedUsd: applied * toShock, capUsd: cap * toShock };
}

export function buildRoundQueries(crit, critProps, stockOverrides, substitution) {
  // A delta travels on if its USD is above the threshold and its window
  // outlasts the smallest stock any buyer holds of this seller's goods. Only
  // senders write their delta, tagged with the round (FOREACH = conditional
  // write); older tags never equal the current round, so nothing is cleared.
  const sends = (rate, win) => `${rate} * ${win} > $T AND ${win} > coalesce($minStock[j.sector], 0.0)`;
  const when = (cond, sets) => `FOREACH (_ IN CASE WHEN ${cond} THEN [1] ELSE [] END | SET ${sets}) `;
  // This round's low-end delta d (rate) and window w per receiver. Shared by
  // the read-only ranking below and the update, so both see the same numbers.
  const lowDelta =
    "MATCH (j:Industry) WHERE j.tmp_in_round = $r AND j.tmp_in_low_rate > 0 AND j.id <> $src AND j.output_usd > 0 " +
    "WITH j, j.tmp_in_low_wusd / j.tmp_in_low_rate AS w, " +
    "CASE WHEN j.tmp_in_low_rate < j.output_usd / 365.0 - coalesce(j.low_rate, 0.0) " +
    "THEN j.tmp_in_low_rate ELSE j.output_usd / 365.0 - coalesce(j.low_rate, 0.0) END AS d0 " +
    "WITH j, w, CASE WHEN d0 > 0 THEN d0 ELSE 0.0 END AS d ";
  // The industries this round adds most to (REACHED), read before the update
  // so last round's senders are still tagged for the main-link query.
  const rankLow =
    lowDelta +
    "WITH j.id AS id, d * w AS usd WHERE usd > 0 RETURN id, usd ORDER BY usd DESC, id ASC LIMIT $top";
  const updateLow = (orderProp) =>
    lowDelta +
    `SET j.low_rate = coalesce(j.low_rate, 0.0) + d, j.loss_low_usd = j.loss_low_usd + d * w, j.${orderProp} = coalesce(j.${orderProp}, 0.0) + d * w ` +
    when(sends("d", "w"), "j.tmp_dl_rate = d, j.tmp_dl_win = w, j.tmp_dl_send = $r") +
    // Longest window so far, for the first day short. Windows shrink hop by hop, so this is mostly written once.
    when("d > 0 AND w > coalesce(j.tmp_win_max, 0.0)", "j.tmp_win_max = w") +
    "RETURN sum(d * w) AS added, sum(CASE WHEN d * w > $T THEN 1 ELSE 0 END) AS frontier, " +
    "sum(CASE WHEN d * w > 0 AND d * w <= $T THEN d * w ELSE 0.0 END) AS untraced, " +
    "sum(CASE WHEN d * w > 0 THEN 1 ELSE 0 END) AS reached";

  // Critical-input maximum: one step per slot, in slot order, strict ">" as in run.ts.
  const steps = [];
  let cm = "cm0";
  let ca = "ca0";
  crit.forEach((c, k) => {
    const v = `coalesce(j.${critProps[k].rate}, 0.0) / j.${critProps[k].den}`;
    const cond = `$useCrit AND j.${critProps[k].den} > 0 AND ${v} > ${cm}`;
    steps.push(
      `WITH j, xr, w, cum, cm0, ca0, CASE WHEN ${cond} THEN ${v} ELSE ${cm} END AS cm${k + 1}, ` +
        `CASE WHEN ${cond} THEN ${k} ELSE ${ca} END AS ca${k + 1} `,
    );
    cm = `cm${k + 1}`;
    ca = `ca${k + 1}`;
  });
  const productSlot = crit.length;
  const prodCond = `$useCrit AND coalesce(j.tmp_prod_frac, 0.0) > ${cm}`;
  steps.push(
    `WITH j, xr, w, cum, cm0, ca0, CASE WHEN ${prodCond} THEN j.tmp_prod_frac ELSE ${cm} END AS cm, ` +
      `CASE WHEN ${prodCond} THEN ${productSlot} ELSE ${ca} END AS ca `,
  );
  const updateHigh =
    "MATCH (j:Industry) WHERE j.tmp_in_round = $r AND (j.tmp_in_high_rate > 0 OR ($r = 1 AND j.tmp_prod_frac > 0)) " +
    "AND j.id <> $src AND j.output_usd > 0 " +
    "WITH j, j.output_usd / 365.0 AS xr, " +
    "CASE WHEN j.tmp_in_high_rate > 0 THEN j.tmp_in_high_wusd / j.tmp_in_high_rate ELSE 0.0 END AS w, " +
    "coalesce(j.tmp_cum_high_rate, 0.0) + j.tmp_in_high_rate AS cum, " +
    "coalesce(j.tmp_crit_max, 0.0) AS cm0, coalesce(j.tmp_crit_arg, -1) AS ca0 " +
    steps.join("") +
    "WITH j, xr, w, cum, cm, ca, cm0, ca0, CASE WHEN cum / xr > cm THEN cum / xr ELSE cm END AS fm, coalesce(j.high_frac, 0.0) AS f0 " +
    "WITH j, xr, w, cum, cm, ca, cm0, ca0, f0, CASE WHEN fm < 1.0 THEN fm ELSE 1.0 END AS fr " +
    "WITH j, xr, w, cum, cm, ca, cm0, ca0, f0, fr, CASE WHEN fr > f0 THEN (fr - f0) * xr ELSE 0.0 END AS d " +
    "SET j.tmp_cum_high_rate = cum " +
    when("cm <> cm0 OR ca <> ca0", "j.tmp_crit_max = cm, j.tmp_crit_arg = ca") +
    when("d > 0", "j.high_frac = fr, j.loss_high_usd = j.loss_high_usd + d * w") +
    when("d > 0 AND w > 0", "j.tmp_win_high_rate = coalesce(j.tmp_win_high_rate, 0.0) + d") +
    when(sends("d", "w"), "j.tmp_dh_rate = d, j.tmp_dh_win = w, j.tmp_dh_send = $r") +
    "RETURN sum(d * w) AS added, sum(CASE WHEN d * w > $T THEN 1 ELSE 0 END) AS frontier, " +
    "sum(CASE WHEN d * w > 0 AND d * w <= $T THEN d * w ELSE 0.0 END) AS untraced, " +
    // High-end USD of this round's REACHED industries.
    "collect(CASE WHEN j.id IN $top THEN {id: j.id, usd: d * w} ELSE null END) AS topHigh";

  // Per seller once: rate factors (rate / output), windows, the seller's stock
  // override and critical slot. Per link only multiplications remain.
  const parts = stockParts(stockOverrides, "j.sector", "k");
  const linkStock = linkStockExpr(parts, "k");
  const linkValue = substitution.length
    ? `toFloat(r.value_usd) * (1.0 - ${subExpr(substitution, "j.sector", "k.sector")})`
    : "toFloat(r.value_usd)";
  const slotExpr = crit.length
    ? `CASE ${crit.map((c, k) => `WHEN j.sector = '${c.code}' THEN ${k}`).join(" ")} ELSE -1 END`
    : "-1";
  const critSums = crit.map((c, k) => `, sum(CASE WHEN slot = ${k} THEN hr ELSE 0.0 END) AS c${k}`).join("");
  const critSets = critProps.map((p, k) => `, k.${p.rate} = coalesce(k.${p.rate}, 0.0) + c${k}`).join("");
  const spread =
    "MATCH (src:Industry {id: $src}) " +
    "MATCH (j:Industry) WHERE ($doLow AND j.tmp_dl_send = $r) OR ($doHigh AND j.tmp_dh_send = $r) " +
    "WITH src, j, CASE WHEN $doLow AND j.tmp_dl_send = $r THEN j.tmp_dl_rate / j.output_usd ELSE 0.0 END AS lf, " +
    "CASE WHEN $doHigh AND j.tmp_dh_send = $r THEN j.tmp_dh_rate / j.output_usd ELSE 0.0 END AS hf, " +
    "coalesce(j.tmp_dl_win, 0.0) AS lwin, coalesce(j.tmp_dh_win, 0.0) AS hwin, " +
    `${parts.seller} AS so, ${slotExpr} AS slot ` +
    "MATCH (j)-[r:SUPPLIES]->(k:Industry) WHERE k <> src " +
    `WITH k, slot, lf, hf, lwin, hwin, ${linkValue} AS v, ${linkStock} AS st ` +
    "WITH k, slot, lwin - st AS lw, hwin - st AS hw, v, lf, hf " +
    "WITH k, slot, lw, hw, CASE WHEN lw > $eps THEN v * lf ELSE 0.0 END AS lr, CASE WHEN hw > $eps THEN v * hf ELSE 0.0 END AS hr " +
    "WITH k, sum(lr) AS inLR, sum(lr * lw) AS inLW, sum(hr) AS inHR, sum(hr * hw) AS inHW" +
    critSums +
    " WHERE inLR > 0 OR inHR > 0 " +
    "SET k.tmp_in_round = $r + 1, k.tmp_in_low_rate = inLR, k.tmp_in_low_wusd = inLW, " +
    "k.tmp_in_high_rate = inHR, k.tmp_in_high_wusd = inHW" +
    critSets +
    " RETURN count(k) AS n";

  const counts =
    "MATCH (j:Industry) WHERE j.id <> $src AND j.loss_low_usd > 0 RETURN count(j) AS hit, sum(j.loss_low_usd) AS low";

  // Main incoming link of each REACHED industry: among last round's senders,
  // the other industry whose contribution (USD, as in the spread) was largest,
  // ties to the smaller id; the industry itself only when it was its only
  // sender. Bounded: at most REACHED_TOP receivers and their suppliers.
  const viaLow =
    "UNWIND $ids AS kid MATCH (k:Industry {id: kid}) " +
    "MATCH (j:Industry)-[r:SUPPLIES]->(k) WHERE j.tmp_dl_send = $prev " +
    `WITH k, j, j.tmp_dl_rate / j.output_usd AS lf, j.tmp_dl_win AS lwin, ${parts.seller} AS so, r ` +
    `WITH k, j, lf, lwin, ${linkValue} AS v, ${linkStock} AS st ` +
    "WITH k, j.id AS jid, CASE WHEN lwin - st > $eps THEN v * lf * (lwin - st) ELSE 0.0 END AS c WHERE c > 0 " +
    "WITH k, jid, c, CASE WHEN jid = k.id THEN 1 ELSE 0 END AS self ORDER BY self ASC, c DESC, jid ASC " +
    "WITH k, collect(jid) AS senders RETURN k.id AS id, senders[0] AS via";

  return { updateLow, updateHigh, spread, counts, rankLow, viaLow };
}

/**
 * Both bounds in one loop. A bound stops when its round total falls below
 * TOLERANCE of its running total (or at the last round), exactly where
 * run.ts stops it; a stopped bound neither updates nor spreads.
 */
function runRounds(q, queries, base, input, active, rounds, progress, t0, reachedClock) {
  const totals = { low: 0, high: 0 };
  let roundsLow = 0;
  let roundsHigh = 0;
  const maxRounds = input.maxRounds;
  const critRounds = input.critRounds ?? maxRounds;
  for (let r = 1; r <= maxRounds; r++) {
    const started = performance.now();
    const slot = ORDER_PROPS[Math.min(r, 4) - 1];
    const row = rounds[r - 1] ?? {
      n: r, addedLowUsd: 0, addedHighUsd: 0, frontier: 0, frontierLow: 0, frontierHigh: 0,
      untracedLowUsd: 0, untracedHighUsd: 0, industriesHit: 0, lowSoFarUsd: 0, ms: 0,
      reachedCount: 0, reached: [],
    };
    rounds[r - 1] = row;
    let spreadLow = false;
    let spreadHigh = false;
    if (active.low) {
      const found = performance.now();
      row.reached = reachedThisRound(q, queries, base, r);
      reachedClock.ms += performance.now() - found;
      const res = q(queries.updateLow(slot), { ...base, r }).rows[0] ?? {};
      const added = num(res.added);
      totals.low += added;
      row.addedLowUsd = added;
      row.frontierLow = num(res.frontier);
      row.untracedLowUsd = num(res.untraced);
      row.reachedCount = num(res.reached);
      roundsLow = r;
      if (added === 0 || added < input.tolerance * totals.low || r === maxRounds) active.low = false;
      else spreadLow = true;
    }
    if (active.high) {
      const top = row.reached.map((x) => x.id);
      const res = q(queries.updateHigh, { ...base, r, useCrit: r <= critRounds, top }).rows[0] ?? {};
      const added = num(res.added);
      totals.high += added;
      row.addedHighUsd = added;
      row.frontierHigh = num(res.frontier);
      row.untracedHighUsd = num(res.untraced);
      const highById = new Map((Array.isArray(res.topHigh) ? res.topHigh : []).map((x) => [x.id, num(x.usd)]));
      for (const x of row.reached) x.usdHigh = highById.get(x.id) ?? 0;
      roundsHigh = r;
      if (added === 0 || added < input.tolerance * totals.high || r === maxRounds) active.high = false;
      else spreadHigh = true;
    }
    row.frontier = row.frontierLow;
    if (spreadLow || spreadHigh) q(queries.spread, { ...base, r, doLow: spreadLow, doHigh: spreadHigh });
    const c = q(queries.counts, base).rows[0] ?? {};
    row.industriesHit = num(c.hit);
    row.lowSoFarUsd = num(c.low);
    row.ms += msSince(started);
    progress({
      round: r,
      industriesHit: row.industriesHit,
      lowSoFarUsd: row.lowSoFarUsd,
      untracedLowUsd: row.untracedLowUsd,
      frontier: row.frontier,
      elapsedMs: msSince(t0),
      addedLowUsd: row.addedLowUsd,
      reachedCount: row.reachedCount,
      reached: row.reached.map((x) => ({ ...x })),
    });
    if (!spreadLow && !spreadHigh) break;
  }
  return { roundsLow, roundsHigh };
}

/**
 * The REACHED_TOP industries this round adds most to (low end), each with its
 * main incoming link: the source in round 1, else last round's largest sender.
 */
function reachedThisRound(q, queries, base, r) {
  const top = q(queries.rankLow, { ...base, r, top: REACHED_TOP }).rows.map((row) => ({
    id: String(row.id),
    usdLow: num(row.usd),
    usdHigh: 0,
    via: base.src,
  }));
  if (r > 1 && top.length > 0) {
    const via = new Map(q(queries.viaLow, { ...base, ids: top.map((x) => x.id), prev: r - 1 }).rows.map((row) => [String(row.id), row.via]));
    for (const x of top) x.via = typeof via.get(x.id) === "string" ? via.get(x.id) : base.src;
  }
  return top;
}

/** Puts the high end back to its first-hop state for the runaway-guard rerun. */
function resetHigh(q, critProps, base, input) {
  const critReset = critProps.map((p) => `, j.${p.rate} = 0.0`).join("");
  q(
    "MATCH (j:Industry) WHERE j.tmp_in_round IS NOT NULL OR j.loss_high_usd > 0 " +
      "SET j.loss_high_usd = 0.0, j.high_frac = 0.0, j.tmp_in_round = 0, j.tmp_in_high_rate = 0.0, j.tmp_in_high_wusd = 0.0, " +
      "j.tmp_dh_send = 0, j.tmp_dh_rate = 0.0, j.tmp_dh_win = 0.0, j.tmp_cum_high_rate = 0.0, " +
      "j.tmp_crit_max = 0.0, j.tmp_crit_arg = -1, j.tmp_win_high_rate = 0.0" +
      critReset,
  );
  const firstCrit = input.firstSlot >= 0 ? `, b.${critProps[input.firstSlot].rate} = f.lost_rate` : "";
  q(
    "MATCH (s:Industry {id: $src})-[f:SHOCK_LINK]->(b:Industry) WHERE f.lost_rate > 0 AND f.window_days > 0 " +
      "SET b.tmp_in_round = 1, b.tmp_in_high_rate = f.lost_rate, b.tmp_in_high_wusd = f.lost_rate * f.window_days" +
      firstCrit,
    base,
  );
}
