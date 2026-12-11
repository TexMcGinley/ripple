# Spec: the ripple runs in Relate (Cypher engine) with shock duration and stock cover

Written 7 Dec 2026 as the design of the Cypher engine. Kept as the design record that the code comments cite; the README and `docs/relate.md` describe the engine as built.

Read first: `engine/src/run.ts` (current engine, the reference semantics), `server/src/store/child/scenario-child.mjs`, `server/src/scenario/service.ts`.

## 1. Why

Today the server reads the base store into arrays, a TypeScript engine computes everything, and results are written back. The screen is drawn from memory; Relate is used as a file format. Judges are Neo4j staff and 30% of the score is "how well the project uses Relate's graph relationships for its main use case". Goal of this run: the ripple is computed inside the scenario's Relate file with Cypher, round by round, and the app reads its results from that file. Second goal: results gain a time dimension (shock duration, days of stock), so numbers stop meaning "a full year with zero stock".

## 2. Measured facts this spec relies on (7 Dec, Relate 1.5.0, real base store)

- Full low-end propagation in pure Cypher, state kept as node properties, one aggregate query per round, reproduced the TypeScript engine exactly: world knock-on USD 111.46B, `DEU_C29` USD 73,268,457. 25 rounds, about 2 s per round, 55 to 60 s in total.
- With pruning (only per-industry losses above a threshold travel on): USD 1M threshold 9 to 11 s (98.5% of the world total, 94% of `DEU_C29`); USD 10M 4.7 s (95.0%); USD 100k 22 s (99.7%).
- Slower alternatives measured: state in JS with `UNWIND $rows ... WHERE id(j) = row.k` (137 s exact); frontier as a label (55 s, no gain).
- Path listing does not scale beyond the current query: backward `*0..3` takes 4 to 5 s even pruned, `*0..4` ran out of memory.
- Today's timings: base store load 7 to 10 s; first hit click per preset 2.4 to 3.4 s (child opens the store); New scenario 10.8 s (engine 0.15 s, the rest is copy and writes).

The query shape that worked (low end, threshold `$T`, source excluded):

```cypher
// update: take this round's inflow, cap it, record the delta
MATCH (j:Industry) WHERE j.inflow > 0 AND j.id <> $src AND j.output_usd > 0
WITH j, CASE WHEN j.inflow < j.output_usd - j.loss THEN j.inflow ELSE j.output_usd - j.loss END AS d
SET j.loss = j.loss + d, j.delta = d, j.inflow = 0.0
RETURN sum(d) AS added
// spread: pass deltas on along SUPPLIES, aggregated per buyer
MATCH (j:Industry) WHERE j.delta > $T
MATCH (j)-[r:SUPPLIES]->(k:Industry) WHERE k.id <> $src
WITH k, sum(r.value_usd * j.delta / j.output_usd) AS inc
SET k.inflow = inc
// clear
MATCH (j:Industry) WHERE j.delta > 0 SET j.delta = 0.0
```

## 3. The time model (agreed: stock subtracts per hop)

Plain idea: a shock lasts D days. Each buyer holds S days of stock of its inputs, so it only runs short S days after its supplier does. Every hop eats its own stock, so a loss that travels far starts late and lasts short; long chains die out on their own. Results are output lost during the shock, not per year.

Definitions:
- Annual flows from ICIO are turned into daily rates: rate = annual value / 365.
- `D` = shock duration in days (scenario input). Presets: Taiwan 90, magnets 60.
- `S(supplierSector, buyerSector)` = days of stock the buyer holds of that input. Default table by buyer sector, with per-supplier overrides (see section 5). Editable as an assumption.
- Each loss carries a window `w` = number of days the receiver is short. The shocked industry's cut has window `D`. Passing a loss over a link from j to k: `w_k = max(0, w_j - S(sector_j, sector_k))`. A first-hop buyer b of the shock gets `w = max(0, D - S(sourceKey, sector_b))`, where `sourceKey` is the source sector or `HS:<code>` for product shocks.
- Loss in USD = daily loss rate times window.
- Recovery assumption: when the shock ends at day D, supply returns at once everywhere (no restocking delay). This understates the loss slightly; say so in Learn and the README.

Rounds carry (rate, USD) pairs. Within one round a node can receive several deltas with different windows; aggregate them as rate-weighted: `rate_in = sum(rate)`, `usd_in = sum(rate * w)`, window of this delta = `usd_in / rate_in`. The node passes `rate` on with that window minus the next stock. This is exact for a single path and an approximation where paths with different windows meet (because of `max(0, ...)`); document it.

Low end, per node j per round:
- Daily output rate `x_j / 365`. Cap: cumulative loss rate cannot exceed the output rate (same role as today's cap at output).
- New delta rate = min(incoming rate, remaining output rate). USD = delta rate times the delta's window. Order buckets as today (1st, 2nd, 3rd, further) but in USD over the shock.

High end: same rule as `engine/src/run.ts` (fraction lost = max(proportional fraction, largest critical-input fraction), critical rounds, runaway guard, product as its own critical input), computed on rates instead of annual values, so fractions are unchanged when every window is equal. Output loss USD for a delta = (new fraction minus old fraction) times `x_j / 365` times the window of the inflow that raised it. Use the rate-weighted window of the high-bound inflows that round.

Invariant used as the main correctness test: with `D = 365` and every `S = 0`, every number must equal today's engine (relative tolerance 1e-9 in TypeScript, 1e-6 for Cypher).

Percentages shown in the app: loss as a share of output during the shock (USD divided by `x * D / 365`). Keep the share of annual output in the detail panel.

## 4. Engine architecture

### 4.1 TypeScript engine becomes the oracle
Extend `engine/src/run.ts` with the time model first (fast to test), behind new inputs `durationDays` and stock cover. All existing tests must pass with `D = 365`, `S = 0`. Add tests for the time model on the fixture: a 3-node chain with known stock gives hand-computed windows and USD; long chains die out once windows reach 0; a node fed by two paths with different windows gets the rate-weighted window. After this run the TypeScript engine is not used at run time for results. It stays in tests and in a check script (`npm run check:engine`) that compares both engines on both presets and prints the differences.

### 4.2 Cypher engine (the run-time engine)
- Lives in the scenario child process (`server/src/store/child/`, plain JavaScript like `scenario-child.mjs`), working on the scenario store after the base file is copied. It never touches `stores/base.rl`.
- Order of work: copy base to the scenario file (as today), write the `Scenario` node, write `SHOCK_LINK`s (first hop, including a "move supply" fix if any), run rounds, write final results, checkpoint.
- First hop. Industry shocks: computed in Cypher from `SUPPLIES` out of the source (and `EXPORTS_TO` for the direct hit). Product shocks: may stay computed in TypeScript and be passed in as rows if Cypher is too complex in the time available (end-use weights). Note which one was done.
- State as node properties, one aggregate query per round per step, both bounds in the same spread query if it is faster (measure). Keep property names readable (`low_rate`, `low_usd`, `high_frac`, `high_usd`, `win_low`, `win_high`, `in_low_rate`, `in_low_wusd`, ...). Critical-input inflows per critical supplier sector as properties (for example `crit_C26_rate`); denominators come from `BUYS_FROM_SECTOR`. Remove working properties at the end or prefix them with `tmp_` and delete them.
- A `(:Round {n, added_low_usd, added_high_usd, frontier, untraced_low_usd, ms})` node per round, linked from the `Scenario` node (`(:Scenario)-[:HAS_ROUND]->(:Round)`). It makes the run inspectable with Cypher and feeds the progress view.
- Pruning: a delta travels on only if its USD over its window is above `T`. Default `T` = USD 1M for scenarios made in the app; `T = 0` (exact) for presets built by `npm run build:presets`. Record untraced USD per round (it is known exactly) and show it ("USD 1.7B below the USD 1M cut-off was not traced further").
- With finite D and stock, windows hit 0 and the frontier shrinks on its own; measure the real speed with the time model on.
- Final writes: per-industry and per-country results (same property names as today plus `window_low_days`, `window_high_days`, `start_day` = D minus window), `SHOCK_LINK`s, and lost USD on every `SUPPLIES` link that carried at least USD 10k (low and high). This last part is needed for the "trace upstream" view in the next run; compute it in one final pass from each seller's totals and windows (approximation documented) unless per-round accumulation is affordable.
- Performance budget: a custom scenario under 15 s from click to results on a Windows laptop with default settings. If over budget, report options (higher T, fewer rounds) instead of silently cutting.

### 4.3 Server
- `POST /api/scenarios` and fix creation run the Cypher engine in the child and return results read from the scenario store with Cypher (results list, countries, ring inputs, totals). The UI is then drawn from Relate. Cache the read results in memory after the first read.
- Progress: the child sends one message per round; expose it to the app (server-sent events, or a polling endpoint `GET /api/scenarios/:id/progress`).
- Presets: rebuilt by `npm run build:presets` with the Cypher engine at `T = 0`. Their results are read from the preset file at start.
- Speed fixes: open both preset stores in their child processes at server start (in the background), so the first hit click is fast. Keep the base load at start but show a loading state in the app.

### 4.4 App
- Edit scenario: a "How long does it last?" input in days (presets: Taiwan 90, magnets 60).
- Assumptions tab: a "Days of stock" section (default per buyer sector, overrides, source shown, editable, marked "placeholder" where the value is a placeholder).
- Every headline and list label says the period: "Lost output during the 90-day shock". Relabel the two ends in plain words: low end "lost inputs cost the same in output", high end "missing critical parts stop production" (kept in one place in `shared/src/text.ts`).
- Detail panel: "starts around day N" and "short for M days".
- Progress view while the Cypher engine runs: round number, industries hit, USD so far, untraced USD; the ring fills ring by ring as rounds come in if time allows.
- Do not touch the path flow (next run).

## 5. Days of stock: data
- One file `data/model/stock_cover.json`: default days by buyer sector, overrides by (supplier key, buyer sector), and for each value a source, year and a `placeholder` flag.
- Placeholders for this run: every buyer sector 30 days (placeholder); supplier `C26` (electronics) into every buyer: 5 days, source US Department of Commerce, "Results from Semiconductor Supply Chain Request for Information", 25 Jan 2022: median chip inventory at buyers fell from 40 days in 2019 to less than 5 days in 2021 (not a placeholder, but note the 2019 value of 40). Product `HS:850511`: 30 days (placeholder).
- Real per-sector values come from a separate research task (US Census M3 inventory-to-shipments ratios, Pichler et al. 2022 replication data on Zenodo, which includes inventory data). Do not research them in this run.

## 6. Presets
- Taiwan: 90 days. Magnets: 60 days. Same cuts as now. Rebuild both files exactly.

## 7. Done means
- `npm test` and `npm run typecheck` pass. New tests: time model unit tests (TypeScript), Cypher engine equals TypeScript engine at `T = 0` on the fixture and on the real base store for both presets (Cypher test may be slow; mark it), invariant `D = 365, S = 0` equals the old numbers.
- `npm start` on a fresh clone works; both presets open with the new numbers; a new scenario shows the progress view and finishes within budget or the overrun is reported.
- README: a section "How the ripple runs in Relate" (round by round in Cypher, the `Round` nodes, the queries, why the TypeScript engine is only a test oracle), the time model in plain words, and new example queries (rounds of a run, an industry's start day).

## 8. Out of scope for this run
Path flow redesign and trace upstream view; new fixes (find another supplier, hold stock, who gets supply first); product-level Taiwan chip shock; Pichler critical-input survey; agent layer; README hard-requirement fixes outside the sections named above.
