# Plan: Cypher engine with shock duration and stock cover

Written 7 Dec 2026 by Claude for the `engine-cypher` branch. It says how spec sections 3 and 4 (`docs/engine-cypher-spec.md`) land in this codebase. Facts from a probe on a copy of the base store (Relate 1.5.0) are marked "probed".

## 1. Shared types (`shared/src/types.ts`)

- `IndustryShock` and `ProductShock` gain `durationDays?: number`. Missing means 365. Old scenarios in `scenarios/registry.json` have no duration, so they keep their old meaning.
- `Assumptions` gains `stock?: StockRule[]`. Missing or empty means no stock (0 days). Old scenarios keep their old numbers.
- `StockRule = { supplier: SupplierKey | "*"; buyer: SectorCode | "*"; days: number; source: string; year: number | null; placeholder: boolean; setBy: "default" | "user" }`.
  - Lookup order for a supplier key s into buyer sector b: (s, b), then (s, \*), then (\*, b), then (\*, \*), else 0.
  - Data file `data/model/stock_cover.json` holds the defaults (spec 5). The server loads it and puts the rules into `meta.defaults` and into the preset assumptions.
- `HitRow` gains `windowLowDays`, `windowHighDays`, `startDay` (low end) and `lossLowAnnualPct` (share of annual output, for the detail panel). `lossLowPct` and `lossHighPct` become the share of output during the shock (USD / (x * D / 365)).
- `Totals` gains `durationDays`, `untracedLowUsd`, `untracedHighUsd`, `thresholdUsd`.
- `ScenarioResults.engine` gains `kind: "cypher" | "typescript"`, `threshold` and `rounds: RoundInfo[]` (the `Round` nodes).
- `CreateScenarioBody` and `FixBody` gain an optional `runId` used for progress (section 6).
- One place for the labels of the two ends and the period: new helpers in `shared/src/text.ts` (`periodLabel(D)`, `lowEndLabel`, `highEndLabel`, `startDaySentence`).

## 2. TypeScript engine (`engine/src/`), the oracle

New file `engine/src/stock.ts`: compiles stock rules into `stockSector[s * S + b]` (days) and `stockFirst(supplierKey)` (per buyer sector), with the lookup order above.

`runScenario(model, shock, assumptions, fix, options?)` with `options.thresholdUsd` (default 0). `durationDays` comes from the shock.

Time model in `propagate` (spec 3):
- Daily rate of output `r_j = x_j / 365`.
- Inflow per node per round is a pair: `inRate` (USD per day) and `inWusd` (sum of rate times window, USD over the shock). The window of a round's delta is `inWusd / inRate`.
- A flow whose window is 0 is dropped entirely: it adds neither rate nor USD and does not count toward critical inputs. A shortage that never happens should not dilute the window of the ones that do.
- Low end: cumulative loss rate is capped at `r_j`. `deltaRate = min(inRate, r_j - lossRate_j)`, `deltaUsd = deltaRate * window`. Orders get USD.
- High end: same fractions as today, on rates (`cumInRate / r_j`, `critInRate / (den / 365)`). `deltaUsd = (fNew - fOld) * r_j * window`, window = rate-weighted window of that round's inflow.
- Spread: rate on link j to k = `Z_jk * deltaRate_j / x_j * (1 - sub)`; window = `max(0, w_j - S(sector_j, sector_k))`.
- First hop: rate = effective first-hop loss / 365; window = `max(0, D - S(supplierKey, sector_b))`. The product's own critical fraction is set to 0 when the first-hop window is 0.
- Direct hit = cut times flows times `D / 365`.
- Pruning: a delta spreads only if its USD is above `thresholdUsd` (0 = every positive delta). Untraced USD per round is recorded.
- Per-round log in the result (`rounds: { n, addedLowUsd, addedHighUsd, frontierLow, untracedLowUsd, ... }[]`).
- Fix: `amountUsd` is USD during the shock. The engine converts it to an annual flow (`* 365 / D`) before applying the caps; caps and the applied amount are reported in USD during the shock. First-hop rows for the fix form are reported in USD during the shock. With D = 365 nothing changes.
- New result fields: `durationDays`, `firstRate`, `firstWindow`, `windowLow`, `windowHigh`, `stockSector` (for paths), `untracedLowUsd`, `untracedHighUsd`.

Paths (`paths.ts`): a path's USD becomes `firstRate * product(pass) * max(0, firstWindow - sum of stock days along the path)`. With D = 365 and S = 0 this equals today's value.

Invariant test (spec 3): D = 365 and every S = 0 must equal today's engine (relative 1e-9). The old engine is kept as a frozen copy in `engine/test/legacy-run.ts` so the test compares against real old numbers, not against itself.

## 3. Cypher engine (`server/src/store/child/`)

New plain JavaScript module `cypher-engine.mjs`, used by `scenario-child.mjs`. Query text builders live in `engine-queries.mjs` (with `engine-queries.d.mts` for TypeScript), so the server builds the exact same path query that it shows in "View Cypher".

Order of work in the child (`init` with `mode: "run"`): copy base, open, write `Scenario`, write first hop (`SHOCK_LINK`), apply the fix on `SHOCK_LINK`, set initial state, run rounds, write final results, checkpoint.

### 3.1 Properties
Per scenario on `Industry` (kept): `stock_days` (this industry's default days of stock as a buyer), results `loss_low_usd`, `loss_high_usd`, `loss_low_pct`, `loss_high_pct` (share of output during the shock), `order1_usd`, `order2_usd`, `order3_usd`, `further_usd`, `main_order`, `low_rate` (cumulative loss rate), `high_frac`, `window_low_days`, `window_high_days`, `start_day`, `high_reason` (critical key or null).

Working properties, all named `tmp_*` and removed at the end: `tmp_in_low_rate`, `tmp_in_low_wusd`, `tmp_d_low_rate`, `tmp_d_low_win`, `tmp_d_low_usd`, `tmp_in_high_rate`, `tmp_in_high_wusd`, `tmp_cum_high_rate`, `tmp_d_high_rate`, `tmp_d_high_win`, `tmp_d_high_usd`, `tmp_crit_max`, `tmp_crit_arg`, `tmp_prod_frac`, and per critical supplier sector k: `tmp_crit_<code>_rate` (cumulative critical inflow rate) and `tmp_den_<code>` (daily input from that sector, from `BUYS_FROM_SECTOR`, set only for critical buyers). Sector codes are checked against `^[A-Za-z0-9_]+$` before they go into property names.

`SHOCK_LINK {flow_usd, lost_usd, den_usd, lost_rate, window_days, lost_low_usd, lost_high_frac, via}`. `flow_usd` and `lost_usd` are annual and raw (for the fix caps); `lost_rate` is the effective daily rate after substitution; `lost_low_usd = lost_rate * window_days`.

`Scenario` gains `engine: "cypher-v2"`, `duration_days`, `threshold_usd`, `direct_hit_usd`, `rounds_low`, `rounds_high`, `runaway_guard`, `untraced_low_usd`, `untraced_high_usd`, `fix_applied_usd`, `fix_cap_usd`, `ms`.

`(:Scenario)-[:HAS_ROUND]->(:Round {n, added_low_usd, added_high_usd, frontier, untraced_low_usd, untraced_high_usd, industries_hit, low_so_far_usd, ms})`.

`SUPPLIES` gains `lost_low_usd` and `lost_high_usd` where either is at least USD 10k, and `pass_share` where a substitution share applies (as today).

### 3.2 Stock and substitution inside queries
The stock lookup is a generated `CASE` expression: supplier overrides become `WHEN j.sector = 'C26' THEN 5.0` (and `AND k.sector = ...` for pair overrides); the per-buyer default is the node property `k.stock_days`. Substitution is a generated `CASE` that is the literal `0.0` when there are no substitution shares. This keeps the queries readable and fast (no large map params). Probed: `CASE`, `IN` lists and dynamic map access all work.

All numeric params go through `toFloat()`. Probed: `$x / 365` with `x = 30` gives `0` (integer division).

### 3.3 Rounds
Both bounds in one loop. Each round:
1. Update low (if active): one aggregate query over `tmp_in_low_rate > 0` nodes, capped, writes the delta, adds USD to the order property for this round, resets inflow. Returns added USD, untraced USD, frontier count.
2. Update high (if active): same for the high end, including the critical-input maximum (a generated chain of `CASE` steps per critical slot, in slot order, strict `>` like the TypeScript loop).
3. A bound becomes inactive when its round total is below 1e-6 of its running total (same rule and order as the TypeScript engine), or at round 30.
4. Spread (active bounds only): one query from nodes whose delta USD is above `T`, along `SUPPLIES`, aggregated per buyer, writing inflow rate and rate-weighted USD for both bounds and adding critical inflows.
5. Clear deltas. Write the `Round` node. Send a progress message.

Runaway guard: after the high end stops, count industries at f >= 0.99. If more than 25% of industries with output are there, reset the high state and rerun the high end alone with critical rounds 1 to 3.

### 3.4 First hop
Industry shocks: in Cypher, from `SUPPLIES` out of the source (buyers in the destination countries, or every buyer in output mode), and the direct hit from `EXPORTS_TO` (countries with `in_model = true`, probed: every `EXPORTS_TO` goes to such a country). Product shocks: first-hop rows (end-use weights) come from the TypeScript `firstHops` and are passed in as rows, as the spec allows.

### 3.5 Final writes
Per-industry and per-country results, `start_day`, windows, `main_order`, `high_reason`. Link losses in one final pass from each seller's cumulative rate and rate-weighted window (`pass * rate * max(0, window - S)`), written where at least USD 10k. This is an approximation where paths with different windows meet; it is exact when S = 0, except that the TypeScript engine does not spread the deltas of its last round (they are below 1e-6 of the total).

## 4. Server (`server/src/`)

- `ScenarioService.create` and `fix`: build the run message (shock, compiled stock and substitution, critical slots, product rows if any, fix, threshold) and open the child with `mode: "run"`. Then read the results from the store with Cypher: industries, countries, `Scenario`, `Round` nodes, `SHOCK_LINK`s, and the top ring paths (section 5). Cache in memory.
- `results(id)` becomes async: cached, else read from the store. Stores without `Scenario.engine = "cypher-v2"` (scenarios made before this run) fall back to the TypeScript engine, which with no duration and no stock gives their old numbers.
- `compare` becomes async for the same reason.
- `hit`: the path query becomes time aware: `f.lost_rate * product(pass) * (f.window_days - sum of stock days along the path)`, with the same generated stock `CASE`. The query and params shown in "View Cypher" are the ones run.
- Presets: rebuilt by `npm run build:presets` with the Cypher engine at T = 0 (root script also builds first). At server start both preset stores open in their children in the background and their results are read.
- Base load: the server starts listening first and answers API calls with 503 and `{loading: true}` until the base store is loaded; the app shows a loading state.

## 5. Ring paths from the store

Top 18 paths (up to 2 links after the first hop) in three explicit queries: first hops, then one link, then two links. Pruning uses an upper bound that is always valid: a path's USD is at most its first hop's USD times the pass shares along it, so branches below the 18th best first hop are cut. The USD of each candidate uses the time model (rate, window, stock).

## 6. Progress protocol

The child sends `{type: "progress", round, industriesHit, addedLowUsd, lowSoFarUsd, untracedLowUsd, frontier}` after every round. The server keeps the latest progress per `runId` (sent by the client in the create or fix body) and exposes `GET /api/runs/:runId/progress`. The app polls it every 300 ms while the POST is open.

## 7. App

- Edit scenario: "How long does it last?" in days (default 90 for a new scenario; presets: Taiwan 90, magnets 60).
- Assumptions tab: "Days of stock" section with the rules, their source, a "placeholder" tag, editable days.
- Labels from `shared/src/text.ts`: "Lost output during the 90-day shock"; low end "lost inputs cost the same in output", high end "missing critical parts stop production".
- Detail panel: "Starts around day N. Short for M days." and the share of annual output.
- Progress view in the center while the run is open: round, industries hit, USD so far, untraced USD.

## Deviations

1. Progress endpoint: `GET /api/runs/:runId/progress` with a client-chosen `runId` instead of `GET /api/scenarios/:id/progress`. The scenario id is made by the server from the name, so the app cannot know it while the create request is still open. This keeps the create call a single request.
2. Zero-window flows are dropped rather than carried with window 0. The spec's rate-weighted rule would otherwise let a shortage that never happens shorten the window of real ones. With every window positive (the invariant case) both readings agree.
3. Fix amounts are read as USD during the shock and converted to an annual flow inside the engine, so the fix form, its caps and the results all use one unit. With D = 365 nothing changes.
4. Old scenario stores (made before this run) are read through the TypeScript engine, because they have no `Round` nodes or windows. They keep their old numbers (no duration means 365 days, no stock means 0 days).
5. The ring and the "View Cypher" path query now use the time-aware path value. The spec says not to touch the path flow; this changes only the number each path carries, not the path flow view, because the old value would overstate paths once stock is on.
