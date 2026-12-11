# Ripple and Relate: graph model, engine and example queries

The README section "How Ripple uses Relate" is the short version. This page has the detail: what is in a scenario file, the Cypher that computes the ripple, and queries to try.

## The graph in a scenario file

The graph model:

- `(:Industry {id, country, sector, name, output_usd, intermediate_inputs_usd})`, for example `CHN_F`
- `(:Country {iso3, name, output_usd})`, `(:Sector {code, name, short_name, export_noun})`, `(:Product {hs6, name, ...})`
- `(:Industry)-[:SUPPLIES {value_usd, input_share, alloc_share, display}]->(:Industry)`
- `(:Industry)-[:IN_COUNTRY]->(:Country)`, `(:Industry)-[:OF_SECTOR]->(:Sector)`
- `(:Industry)-[:BUYS_FROM_SECTOR {value_usd}]->(:Sector)`, `(:Industry)-[:EXPORTS_TO {value_usd}]->(:Country)`
- `(:Product)-[:MADE_IN]->(:Sector)`, `(:Country)-[:SHIPS {hs6, value_usd, importer_total_usd}]->(:Country)`

A scenario file adds:

- `(:Scenario {id, name, created, data_version, base_file, shock_json, assumptions_json, fix_json, parent_id, engine, duration_days, threshold_usd, direct_hit_usd, rounds_low, rounds_high, runaway_guard, untraced_low_usd, untraced_high_usd, ms})`
- `(:Scenario)-[:HAS_ROUND]->(:Round {n, added_low_usd, added_high_usd, frontier, frontier_low, frontier_high, untraced_low_usd, untraced_high_usd, industries_hit, low_so_far_usd, reached_count, ms})`, one per round of the run
- `(:Round)-[:REACHED {usd_low, usd_high, via}]->(:Industry)`: the 250 industries each round added most to (low end), with `via` the id of the supplier whose contribution to it was largest that round (the shocked industry in round 1). The app replays the ripple from these: an industry's ring is its main supplier's ring plus one (its main supplier is the `via` of the round that first listed it).
- on every `Industry` and `Country` node: `loss_low_usd`, `loss_high_usd`, `loss_low_pct`, `loss_high_pct` (USD lost during the shock, and the share of output during the shock); every industry also gets `stock_days` (its default days of stock as a buyer)
- on hit industries: `order1_usd`, `order2_usd`, `order3_usd`, `further_usd`, `main_order`, `low_rate` (USD per day), `high_frac`, `window_low_days`, `window_high_days`, `start_day` (most of the loss lands from this day), `first_short_day` (the first day it runs short), `high_reason`
- `(:Industry)-[:SHOCK_LINK {flow_usd, lost_usd, lost_rate, window_days, lost_low_usd, lost_high_frac, via}]->(:Industry)` from the shocked industry to each first-hop buyer
- on `SUPPLIES` links that carried at least USD 10k: `lost_low_usd`, `lost_high_usd`; `pass_share` is written only where a substitution share makes it differ from `alloc_share`

All money values are current USD. Flows in the base graph are annual; results are USD lost during the shock.

## How the ripple runs

When you run a scenario, the server copies `stores/base.rl` to a new scenario file, opens it in its own process and computes the ripple there with Cypher, round by round. The app's results list, countries, ring graph and totals are then read back from that file with Cypher. Nothing is computed in memory and written in afterwards.

**The time model in plain words.** A shock lasts D days (Taiwan preset 180). Each buyer holds some days of stock of each input, so it runs short only after its stock is used up. Every step of the ripple uses its own stock: a loss that travels far starts late and lasts short, and long chains die out on their own. Flows are turned into daily rates (annual value divided by 365). A loss is a daily rate times the days the buyer is short (its window). Where several losses with different windows reach one industry in the same round, their windows are averaged, weighted by rate. When the shock ends, supply comes back at once everywhere; real buyers also need time to restock, so this understates the loss slightly. Days of stock come from `data/model/stock_cover.json` (see "Data and credits"). Chip stocks are Normal (40 days) by default and can be set to Thin (5 days). You can edit every value in the Assumptions tab.

**One round is three Cypher queries** on the scenario file, with state kept as node properties:

1. *Update, low end:* every industry that received a shortfall this round caps it at its remaining daily output, adds the USD (rate times window) to its loss and to this round's order, and marks itself as a sender if the loss is above the cut-off and its window outlasts its buyers' stock.
2. *Update, high end:* the same for the high end, where the loss share is the larger of the proportional share and the largest critical-input share.
3. *Spread:* each sender passes its loss on along `SUPPLIES`, aggregated per buyer, both ends in one query:

```cypher
MATCH (src:Industry {id: $src})
MATCH (j:Industry) WHERE ($doLow AND j.tmp_dl_send = $r) OR ($doHigh AND j.tmp_dh_send = $r)
WITH src, j, CASE WHEN $doLow AND j.tmp_dl_send = $r THEN j.tmp_dl_rate / j.output_usd ELSE 0.0 END AS lf,
     CASE WHEN $doHigh AND j.tmp_dh_send = $r THEN j.tmp_dh_rate / j.output_usd ELSE 0.0 END AS hf,
     coalesce(j.tmp_dl_win, 0.0) AS lwin, coalesce(j.tmp_dh_win, 0.0) AS hwin,
     CASE WHEN j.sector = 'C26' THEN 5.0 ELSE null END AS so
MATCH (j)-[r:SUPPLIES]->(k:Industry) WHERE k <> src
WITH k, lf, hf, lwin, hwin, toFloat(r.value_usd) AS v, coalesce(so, k.stock_days) AS st
WITH k, lwin - st AS lw, hwin - st AS hw, v, lf, hf
WITH k, lw, hw, CASE WHEN lw > 0 THEN v * lf ELSE 0.0 END AS lr, CASE WHEN hw > 0 THEN v * hf ELSE 0.0 END AS hr
WITH k, sum(lr) AS inLR, sum(lr * lw) AS inLW, sum(hr) AS inHR, sum(hr * hw) AS inHW
WHERE inLR > 0 OR inHR > 0
SET k.tmp_in_round = $r + 1, k.tmp_in_low_rate = inLR, k.tmp_in_low_wusd = inLW,
    k.tmp_in_high_rate = inHR, k.tmp_in_high_wusd = inHW
```

(Shown for the default assumptions; the server adds critical-input sums and substitution shares when they apply. The full query text is built in `server/src/store/child/cypher-engine.mjs`.)

After each round the engine records a `Round` node and sends a progress message to the app. A run stops when a round adds less than a millionth of the total, or after 30 rounds. At the end it writes each industry's results, country totals, the start day and window, and the lost USD on links, then removes its working `tmp_` properties.


**Why there is still a TypeScript engine.** `engine/` holds the same method in TypeScript. It is the reference for the semantics and is used only in tests and in `npm run check:engine`, which runs both engines on both presets and prints the differences (largest relative difference 3e-15, same rounds, same high-end causes). The app uses it at run time only for scenario files made before the Cypher engine, which keep their old one-year numbers.

## Example queries

These run on a scenario file for the Taiwan preset (`taiwan-chips-40.rl`). Paste them into the app's Cypher tab, or run them in Neo4j Browser (see the README, "Open any scenario in Neo4j Browser"). Each was run against a real scenario store with `@relate/relate`, opened read-only.

**1. Top hits, low and high end**

```cypher
MATCH (i:Industry) WHERE i.loss_low_usd > 0
RETURN i.id AS industry, i.loss_low_usd AS low_usd, i.loss_high_usd AS high_usd
ORDER BY low_usd DESC LIMIT 10
```

**2. Country totals**

```cypher
MATCH (c:Country) WHERE c.loss_low_usd > 0
RETURN c.name AS country, c.loss_low_usd AS low_usd, c.loss_low_pct AS low_pct
ORDER BY low_usd DESC LIMIT 10
```

**3. The first hop: who buys directly from the shocked industry**

```cypher
MATCH (:Industry {id: 'TWN_C26'})-[f:SHOCK_LINK]->(b:Industry)
RETURN b.id AS buyer, f.lost_low_usd AS lost_low_usd, f.via AS via
ORDER BY lost_low_usd DESC LIMIT 10
```

**4. A hit's suppliers and the loss on each link (China construction)**

```cypher
MATCH (s:Industry)-[r:SUPPLIES]->(t:Industry {id: 'CHN_F'})
WHERE r.lost_low_usd IS NOT NULL
RETURN s.id AS supplier, r.value_usd AS value_usd, r.input_share AS input_share,
       r.lost_low_usd AS lost_low_usd
ORDER BY lost_low_usd DESC LIMIT 10
```

Link losses are written on links that carried at least USD 10k.

**5. Paths to a hit, two links after the first hop (fast)**

```cypher
MATCH (s:Industry {id: 'TWN_C26'})-[f:SHOCK_LINK]->(a:Industry)
WITH a, f
MATCH (a)-[r1:SUPPLIES]->(b:Industry)-[r2:SUPPLIES]->(t:Industry {id: 'CHN_F'})
WHERE startNode(r1) <> endNode(r1) AND startNode(r2) <> endNode(r2)
RETURN a.id AS first_hop, b.id AS middle,
       f.lost_rate * coalesce(r1.pass_share, r1.alloc_share) * coalesce(r2.pass_share, r2.alloc_share)
         * (f.window_days - b.stock_days - t.stock_days) AS usd
ORDER BY usd DESC LIMIT 5
```

It finds chains of the form shock, first hop, middle, hit, over every kept link. The dollars are the first hop's daily rate, times the pass shares, times the days left after each buyer's stock. (This simple version ignores the supplier overrides: chips, and electricity, water and transport; the View Cypher query below includes them.)

**6. Paths to a hit, the backward query the app shows in View Cypher**

```cypher
MATCH p = (t:Industry {id: $target})<-[r:SUPPLIES*0..2]-(a:Industry)<-[f:SHOCK_LINK]-(s:Industry {id: $source}) WHERE all(x IN r WHERE startNode(x) <> endNode(x)) WITH p, f.lost_rate * reduce(v = 1.0, x IN r | v * coalesce(x.pass_share, x.alloc_share)) AS rate, f.window_days - reduce(d = 0.0, x IN r | d + CASE WHEN startNode(x).sector = 'C26' THEN 5.0 ELSE endNode(x).stock_days END) AS days WHERE days > 0 RETURN [n IN reverse(nodes(p)) | n.id] AS chain, rate * days AS usd ORDER BY usd DESC LIMIT 5
```

Parameters: `{source: 'TWN_C26', target: 'CHN_F'}`. A path's dollars are the first-hop shortfall per day, times the pass share of each link (`pass_share` where a substitution share changed it, `alloc_share` otherwise), times the days the end of the path is short: the first hop's window minus the stock of every following link. It took about 40 ms on the Taiwan preset. The query covers every kept link, with self-loops excluded. It starts at the hit and walks back to the shock, which keeps it fast (about 45 to 50 ms on the Taiwan preset); started from the shock, the same variable-length match takes over 10 seconds. It covers paths up to the third order, the same depth as the ring graph.

**7. Order split for one country**

```cypher
MATCH (i:Industry {country: 'DEU'}) WHERE i.loss_low_usd > 0
RETURN i.sector AS sector, i.loss_low_usd AS low_usd, i.order1_usd AS first_order,
       i.order2_usd AS second_order, i.order3_usd AS third_order, i.further_usd AS further
ORDER BY low_usd DESC LIMIT 5
```

**8. The Scenario node**

```cypher
MATCH (s:Scenario)
RETURN s.id AS id, s.engine AS engine, s.duration_days AS days, s.threshold_usd AS cut_off_usd,
       s.rounds_low AS rounds_low, s.direct_hit_usd AS direct_usd, s.shock_json AS shock
```

**9. The rounds of the run**

```cypher
MATCH (:Scenario)-[:HAS_ROUND]->(r:Round)
RETURN r.n AS round, r.added_low_usd AS added_low_usd, r.added_high_usd AS added_high_usd,
       r.industries_hit AS industries_hit, r.frontier AS travelled_on, r.ms AS ms
ORDER BY round
```

On the Taiwan preset: round 1 adds USD 18.6B at the low end (78.8B at the high end), round 2 USD 7.87B (31.8B), round 3 USD 2.79B (11.2B); 13 rounds in all, the last adding USD 30k.

**10. When each industry runs short**

```cypher
MATCH (i:Industry) WHERE i.loss_low_usd > 1e8
RETURN i.id AS industry, i.start_day AS starts_day, i.window_low_days AS short_days, i.loss_low_usd AS low_usd
ORDER BY starts_day DESC LIMIT 10
```

Chinese construction (`CHN_F`) starts around day 110 of the 180-day Taiwan shock: it is several steps from the chips. First-hop buyers of chips start on day 40 (Normal chip stocks).

**11. Which industries did round 3 reach, and through whom?**

```cypher
MATCH (:Scenario)-[:HAS_ROUND]->(r:Round {n: 3})-[x:REACHED]->(i:Industry)
RETURN i.id AS industry, x.via AS through, x.usd_low AS low_usd, x.usd_high AS high_usd
ORDER BY low_usd DESC LIMIT 10
```

On the Taiwan preset, round 3 reaches China electronics (`CHN_C26`, USD 595M) through Viet Nam electronics, then China construction (`CHN_F`, USD 162M) through China professional services, and China motor vehicles (USD 126M) through China electronics. The app plays these rounds as the ripple animation.

## MCP over stdio with the Relate CLI

`relate serve --database <copy of a scenario file> --mcp stdio --read-only` offers a `read_cypher` tool and a schema tool to an MCP client. Ripple's own MCP server (`npm run mcp`, see `docs/agent.md`) does more: it explains hits, creates scenarios and tests fixes.
