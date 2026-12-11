// Cypher text for the ripple engine. Plain JavaScript so the scenario child
// can import it without a build step; the server imports it too (types in
// engine-queries.d.mts), so the path query shown in "View Cypher" is built by
// the same code that builds the engine's queries.
//
// Stock and substitution are generated CASE expressions instead of big map
// params: the queries stay readable and the common case (no substitution,
// one supplier override) costs one comparison per link.

const CODE = /^[A-Za-z0-9_]+$/;

/** Sector codes go into query text and property names, so only plain codes pass. */
export function checkCode(code) {
  if (typeof code !== "string" || !CODE.test(code)) throw new Error(`Unexpected sector code: ${String(code)}`);
  return code;
}

function num(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`Unexpected number in query text: ${String(value)}`);
  // Always a float literal: Relate divides integers as integers.
  return Number.isInteger(n) ? `${n}.0` : String(n);
}

/**
 * Days of stock the buyer holds of the seller's goods, as a Cypher expression.
 * overrides: [{ supplier, buyer: code | "*", days }] for supplier sectors,
 * most specific first; a group override has `suppliersIn` and `buyersIn`
 * (code lists) instead of one supplier and buyer and comes after the others.
 * The default per buyer sector is the buyer's
 * `stock_days` property, written for each scenario.
 */
export function stockExpr(overrides, sellerSector, buyer) {
  if (!overrides || overrides.length === 0) return `${buyer}.stock_days`;
  const whens = overrides.map((o) => {
    if (o.suppliersIn) return `WHEN ${groupCond(o, sellerSector, buyer)} THEN ${num(o.days)}`;
    const supplier = `${sellerSector} = '${checkCode(o.supplier)}'`;
    const cond = o.buyer === "*" ? supplier : `${supplier} AND ${buyer}.sector = '${checkCode(o.buyer)}'`;
    return `WHEN ${cond} THEN ${num(o.days)}`;
  });
  return `CASE ${whens.join(" ")} ELSE ${buyer}.stock_days END`;
}

/** Condition of a group override: the seller sector and the buyer sector are both members. */
function groupCond(o, sellerSector, buyer) {
  const list = (codes) => `[${codes.map((c) => `'${checkCode(c)}'`).join(", ")}]`;
  return `${sellerSector} IN ${list(o.suppliersIn)} AND ${buyer}.sector IN ${list(o.buyersIn)}`;
}

/**
 * The same lookup split for speed: `seller` depends on the seller only and is
 * computed once per seller; `pair` is per link and only exists when a rule
 * names both sectors; `group` is the group override (goods suppliers into
 * service buyers), after both. Stock days = coalesce(pair, seller, group,
 * buyer.stock_days); use `linkStockExpr`.
 */
export function stockParts(overrides, sellerSector, buyer) {
  const list = overrides ?? [];
  const groups = list.filter((o) => o.suppliersIn);
  const wide = list.filter((o) => !o.suppliersIn && o.buyer === "*");
  const pairs = list.filter((o) => !o.suppliersIn && o.buyer !== "*");
  const seller = wide.length
    ? `CASE ${wide.map((o) => `WHEN ${sellerSector} = '${checkCode(o.supplier)}' THEN ${num(o.days)}`).join(" ")} ELSE null END`
    : "null";
  const pair = pairs.length
    ? `CASE ${pairs
        .map((o) => `WHEN ${sellerSector} = '${checkCode(o.supplier)}' AND ${buyer}.sector = '${checkCode(o.buyer)}' THEN ${num(o.days)}`)
        .join(" ")} ELSE null END`
    : null;
  const group = groups.length
    ? `CASE ${groups.map((o) => `WHEN ${groupCond(o, sellerSector, buyer)} THEN ${num(o.days)}`).join(" ")} ELSE null END`
    : null;
  return { seller, pair, group };
}

/** Days of stock of one link from the split parts; `so` is the seller part computed once per seller. */
export function linkStockExpr(parts, buyer) {
  const terms = [parts.pair, "so", parts.group, `${buyer}.stock_days`].filter((t) => t);
  return `coalesce(${terms.join(", ")})`;
}

/** Substitution share for a seller-sector to buyer-sector pair; literal 0.0 when none. */
export function subExpr(pairs, sellerSector, buyerSector) {
  if (!pairs || pairs.length === 0) return "0.0";
  const whens = pairs.map(
    (p) => `WHEN ${sellerSector} = '${checkCode(p.supplier)}' AND ${buyerSector} = '${checkCode(p.buyer)}' THEN ${num(p.share)}`,
  );
  return `CASE ${whens.join(" ")} ELSE 0.0 END`;
}

/**
 * Top supply paths into one industry, time aware: the first hop's daily rate,
 * times the pass share of each link, times the days left at the end (the
 * first hop's window minus the stock of every following link).
 */
export function pathQuery(overrides) {
  const stock = stockExpr(overrides, "startNode(x).sector", "endNode(x)");
  return (
    "MATCH p = (t:Industry {id: $target})<-[r:SUPPLIES*0..2]-(a:Industry)<-[f:SHOCK_LINK]-(s:Industry {id: $source}) " +
    "WHERE all(x IN r WHERE startNode(x) <> endNode(x)) " +
    "WITH p, f.lost_rate * reduce(v = 1.0, x IN r | v * coalesce(x.pass_share, x.alloc_share)) AS rate, " +
    `f.window_days - reduce(d = 0.0, x IN r | d + ${stock}) AS days ` +
    "WHERE days > 0 " +
    "RETURN [n IN reverse(nodes(p)) | n.id] AS chain, rate * days AS usd, days ORDER BY usd DESC LIMIT 5"
  );
}

/** Link losses below this are not written on SUPPLIES (cypher-engine.mjs LINK_MIN_USD). */
export const UPSTREAM_MIN_USD = 1e4;

/**
 * Trace upstream: one industry's three largest suppliers by USD lost into it
 * during this scenario. SUPPLIES carries lost_low_usd where at least USD 10k
 * was lost; the shocked industry's own loss travels on SHOCK_LINK.
 */
export const UPSTREAM_QUERY =
  "MATCH (s:Industry)-[r:SUPPLIES|SHOCK_LINK]->(k:Industry {id: $target}) WHERE s <> k " +
  "WITH s, r, coalesce(r.lost_low_usd, 0.0) AS usd WHERE usd >= 10000.0 " +
  "RETURN s.id AS id, usd, type(r) = 'SHOCK_LINK' AS shock, coalesce(s.first_short_day, 0.0) AS firstShortDay " +
  "ORDER BY usd DESC LIMIT 3";

/** The ring graph's candidate paths with 0, 1 or 2 links after the first hop, pruned by an upper bound. */
export function ringQueries(overrides) {
  const s1 = stockExpr(overrides, "a.sector", "b");
  const s2 = stockExpr(overrides, "b.sector", "c");
  const pass1 = "coalesce(r1.pass_share, r1.alloc_share)";
  const pass2 = "coalesce(r2.pass_share, r2.alloc_share)";
  return {
    first:
      "MATCH (s:Industry {id: $source})-[f:SHOCK_LINK]->(a:Industry) WHERE f.lost_low_usd > 0 " +
      "RETURN [s.id, a.id] AS chain, f.lost_low_usd AS usd ORDER BY usd DESC LIMIT $k",
    one:
      "MATCH (s:Industry {id: $source})-[f:SHOCK_LINK]->(a:Industry) WHERE f.lost_low_usd > $floor " +
      "MATCH (a)-[r1:SUPPLIES]->(b:Industry) WHERE b <> a AND b <> s " +
      `AND f.lost_low_usd * ${pass1} > $floor ` +
      `WITH s, a, b, f.lost_rate * ${pass1} AS rate, f.window_days - ${s1} AS days ` +
      "WHERE days > 0 AND rate * days > $floor " +
      "RETURN [s.id, a.id, b.id] AS chain, rate * days AS usd ORDER BY usd DESC LIMIT $k",
    two:
      "MATCH (s:Industry {id: $source})-[f:SHOCK_LINK]->(a:Industry) WHERE f.lost_low_usd > $floor " +
      "MATCH (a)-[r1:SUPPLIES]->(b:Industry) WHERE b <> a AND b <> s " +
      `AND f.lost_low_usd * ${pass1} > $floor ` +
      "MATCH (b)-[r2:SUPPLIES]->(c:Industry) WHERE c <> b AND c <> s " +
      `AND f.lost_low_usd * ${pass1} * ${pass2} > $floor ` +
      `WITH s, a, b, c, f.lost_rate * ${pass1} * ${pass2} AS rate, f.window_days - ${s1} - ${s2} AS days ` +
      "WHERE days > 0 AND rate * days > $floor " +
      "RETURN [s.id, a.id, b.id, c.id] AS chain, rate * days AS usd ORDER BY usd DESC LIMIT $k",
  };
}
