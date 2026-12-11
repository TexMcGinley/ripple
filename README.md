# Ripple

Ripple is a free, local stress-test tool for supply chain shocks at country and industry level. It is built on Relate, Neo4j's embedded graph database, for the Relate by Neo4j Hackathon.

If Taiwan's chip exports drop 40% for six months, what breaks, where, when, and why? Screening that only sees direct imports misses most of the effect, and full economic models take weeks. Ripple shows in minutes which industries in which countries are hit, through which supply paths, and from which day, as a range from "lost inputs cost the same in output" to "missing critical parts stop production". Then it tests a fix, such as moving the remaining supply, and compares it with doing nothing. The ripple itself is computed inside each scenario's Relate file, round by round, with Cypher.

Three things to look for:

1. **A range per hit industry, over the length of the shock.** The low end: lost inputs cost the same in output. The high end: missing critical parts stop production. Buyers use their stock first, so each industry shows the day its shortage starts. You can edit the shock length, the days of stock and which inputs are critical.
2. **Named, ranked supply paths** with their share of the effect, shown as a graph and answerable by Cypher in Relate.
3. **Fixes compared with the baseline**: more stock, other suppliers, or who gets supply first, up to three per baseline, with a graph that colors every industry by how much better or worse it gets.

No API keys, no account, no data download. After `npm install` it works offline.

## Use case

**Who it is for:** a policy or economic security analyst, for example in a ministry, a central bank or a trade body.

**The question they ask:** if a country cuts the supply of an industry or a product, which countries and industries are exposed, through which routes, from which day, and what helps: more stock, other suppliers, or moving the remaining supply?

**Why direct trade data is not enough:** trade data shows who buys from the shocked supplier, not the buyers' buyers. In the Taiwan preset, industries that buy nothing at all from Taiwan electronics carry 10% to 16% of the knock-on loss, and China construction, which buys no chips, has the sixth-largest high-end loss of the 1,116 industries hit.

## Judge walkthrough

You need Node 20 or newer. Python is not needed.

```sh
git clone https://github.com/Neo4j-Hackaton/ripple.git
cd ripple
npm install
npm start
```

`npm start` builds everything and serves the app. Open http://localhost:4400. Set `PORT` to use another port.

The first visit opens a short intro. "Guided tour: Taiwan" walks through the Taiwan preset in 8 steps, hands on: you click the highlighted control each time ("Show me" does it for you after a few seconds). "Build my own shock" opens a 3-step wizard. "Replay intro" in the left rail opens the intro again.

1. **Taiwan preset.** The first screen shows "Taiwan cuts chip exports by 40% to all countries". The ring graph shows the shocked industry in the center and the most affected industries by order of effect. The list on the right is ranked by low-end loss, with a range bar for each industry.
2. **Click China construction** in the list (or in the graph). It buys no chips from Taiwan, yet ranks 6th of 1,116 industries at the high end. The detail panel shows the range, the split by order, the supply paths with their shares and the link input shares.
3. **View Cypher.** Open the Cypher tab in the bottom drawer. It shows the exact query that was run against the scenario file for this hit, with timing.
4. **Edit and run a read query.** Change the query in the drawer and run it. Only read queries are allowed. Try one from "Example queries" below.
5. **Run your own scenario.** Open "Scenario settings" in the top bar. It has the shock (what, how much, where to, how long), the key questions for it (days of stock, substitution, which industries stop) and an Advanced section with every value. Try "Thin" chip stocks (5 days, 2021) and press Run. A progress view shows each round as the Cypher engine computes it in the new file (USD 1M cut-off, see below).
6. **Test a fix.** Choose "Test a fix" and one of three kinds: "More stock" (buyers hold more days of the lost input), "Other suppliers" (buyers replace part of it from elsewhere) or "Who gets supply first" (move some of the remaining supply from one buyer to another, capped at what was lost). A fix runs with its baseline's cut-off, so the two compare like for like (exact on the presets, 2 to 4 minutes). Compare shows the world change at both ends, a graph that colors each industry blue (better) or vermilion (worse) at the chosen end, the list, and a drawer table with one column group per fix that you can export as CSV. Up to three fixes per baseline; the Fixes menu lists them, and on the Taiwan preset it also offers "Thin stocks (2021)" as a comparison.
7. **Rare earth magnets preset.** In the left rail, pick "Rare earth magnets". It is a product shock (HS 850511, China). The Indicators tab shows the EU screen, and the "Does it match reality?" box compares the result with reported plant stoppages in 2025.
8. **Map tab.** Switch from Graph to Map for the country view, colored by loss in five bins (share of output or USD, low or high end). Hover a country for its loss and largest hits; click it to focus on it in the map, the graph and the results at once (Esc clears). Select an industry to draw its main route from the shock as numbered hops.
9. **Ripple graph controls.** Rings count supplier links from the shock along each industry's main supplier; Replay grows the picture ring by ring from the file's `Round` nodes. Hover an industry to light its chain back to the shock; zoom with the wheel or the + and minus buttons. "Focus on a country" adds that country's 15 largest hits with their routes and fades the rest. The full screen button gives the graph the whole window.
10. **Find an industry.** Type in the "Find an industry" field above the results (for example "china construction"). Choosing one opens its details and highlights it and its chain in the graph.
11. **Hidden exposure.** Sort the results by "Hidden exposure" to see industries that are hit mostly through others (step 2 or later), which trade screening misses.
12. **Delete and export.** In the left rail, each scenario file has an export button (it downloads the `.rl` file and shows its path on disk). Files you made also have a delete button, which asks in a centered dialog first; presets cannot be deleted.
13. **For agents.** Every setting has a stable id, and the server can list and change them: see `docs/settings-api.md` for the schema, the preview route and a Taiwan example.

The Taiwan preset is the 180-day shock (a six-month disruption), chips Normal (40 days).

## Ask your own agent

Ripple has an MCP server, so your own agent (Claude Code, Claude Desktop or any MCP client) can list scenarios, explain a hit, run read-only Cypher on a scenario file, create scenarios and test fixes. Ripple computes every number; the agent asks and explains. No API key: Ripple never calls a language model. With the app running (`npm start`):

```sh
claude mcp add ripple -- npm run mcp --silent --prefix "/path/to/ripple"
```

The drawer's Agent tab shows this command and the Claude Desktop entry with your path filled in, the tools, prompts to try and a live list of what the agent did. No agent at hand? `npm run agent:demo` runs a scripted MCP client against the app (about 15 seconds). Setup, every tool with an example, and the guardrails: [docs/agent.md](docs/agent.md).

## How Ripple uses Relate

**Mode: embedded.** The server uses `@relate/relate` 1.5.0, Relate's embedded Node package. Every scenario is one Relate file (`.rl`), and each open file lives in its own child process (Node cannot close a store, so process exit is the close). There is no database server to install or run.

**Why this mode.** One portable file per scenario: a judge can inspect it, share it and open it with the Relate CLI or Neo4j Browser, and it holds both the input graph and the results. No server, no account, and it works offline.

**What the graph models.**

- `(:Industry)` nodes, one per country and sector (4,800), linked by `(:Industry)-[:SUPPLIES {value_usd, input_share}]->(:Industry)` for who buys what from whom (338,516 links, OECD 2024).
- `(:Country)`, `(:Sector)` and `(:Product)` nodes with trade flows between countries, for product shocks such as rare earth magnets.
- In a scenario file: a `(:Scenario)` node, `SHOCK_LINK`s from the shocked industry to its direct buyers, one `(:Round)` node per round of the ripple with `REACHED` links to the industries it hit, and each industry's loss written on its node.

**The ripple runs as Cypher inside the file, round by round.** Running a scenario copies `stores/base.rl` to a new file and computes the ripple there: each round is three Cypher queries that update both ends of the range and pass the loss on along `SUPPLIES`, until a round adds less than a millionth of the total. The app's results, countries, graph, routes and replay are then read back from the file with Cypher; nothing is computed in memory and written in afterwards.

| File | What it is |
| --- | --- |
| `stores/base.rl` | The base graph, committed, read-only |
| `stores/presets/taiwan-chips-40.rl.gz` | The Taiwan preset: a copy of the base plus results, gzipped because it is over GitHub's 100 MB limit. The server unzips it to `taiwan-chips-40.rl` at start (under a second, once). |
| `stores/presets/taiwan-chips-40-thin.rl.gz` | The same shock with Thin chip stocks (5 days, 2021), offered in the tour and the Fixes menu |
| `scenarios/<name>.rl` | Scenarios and fixes you create in the app, one file each, gitignored |

The full graph model, the engine's Cypher, the time model and 11 example queries are in [docs/relate.md](docs/relate.md).

### Open any scenario in Neo4j Browser

Tested on Relate CLI v1.6.0 on Windows. The app does not need the CLI.

1. Start the app once (`npm start`) so the preset stores are unzipped, then copy a scenario file, for example `stores/presets/taiwan-chips-40.rl`, to a scratch folder. (The running app keeps its files open.)
2. Serve the copy, read-only:
   ```sh
   relate serve --database <copy> --bolt 7687 --read-only --auth none --ws-allow-origin https://browser.neo4j.io
   ```
3. Open https://browser.neo4j.io and connect to `bolt://localhost:7687` with no authentication. "handshake timeout" and "websocket upgrade failed" lines in the CLI log on connect are harmless.
4. Run:
   ```cypher
   MATCH p = (s {id:'TWN_C26'})-[:SHOCK_LINK]->(a)-[:SUPPLIES*0..1]->(t:Industry {id:'CHN_F'}) RETURN p LIMIT 25
   ```
   It returns 12 paths (about 130 ms): from Taiwan electronics through its 12 direct buyers in China that supply China construction, which buys no chips from Taiwan itself. Pick `id` as the caption for `Industry` nodes: it reads country and sector (`CHN_F`), while `name` holds only the sector ("construction").

**Relate CLI version.** The stores need CLI 1.5.0 or newer (tested with 1.6.0). An error like "Parquet error: Could not parse metadata: bad data" means the CLI is older. Install or upgrade it as described at https://relatedb.ai/docs/get-started/install. On Windows, `relate upgrade` cannot replace itself; run the installer again instead.

## Example queries

Run these in the app's Cypher tab (bottom drawer) or in Neo4j Browser on the Taiwan preset. More in [docs/relate.md](docs/relate.md#example-queries).

**Top hits, low and high end**

```cypher
MATCH (i:Industry) WHERE i.loss_low_usd > 0
RETURN i.id AS industry, i.loss_low_usd AS low_usd, i.loss_high_usd AS high_usd
ORDER BY low_usd DESC LIMIT 10
```

**A hit's suppliers and the loss on each link (China construction)**

```cypher
MATCH (s:Industry)-[r:SUPPLIES]->(t:Industry {id: 'CHN_F'})
WHERE r.lost_low_usd IS NOT NULL
RETURN s.id AS supplier, r.value_usd AS value_usd, r.input_share AS input_share,
       r.lost_low_usd AS lost_low_usd
ORDER BY lost_low_usd DESC LIMIT 10
```

**The rounds of the run**

```cypher
MATCH (:Scenario)-[:HAS_ROUND]->(r:Round)
RETURN r.n AS round, r.added_low_usd AS added_low_usd, r.added_high_usd AS added_high_usd,
       r.industries_hit AS industries_hit, r.ms AS ms
ORDER BY round
```

On the Taiwan preset: round 1 adds USD 18.6B at the low end (78.8B at the high end), round 2 USD 7.87B (31.8B), round 3 USD 2.79B (11.2B); 13 rounds in all.

**Speed and the cut-off.** For scenarios made in the app, losses of USD 1M or less are counted but not passed on, and the app shows how much was not traced further; presets are built exact. Measured on a Windows laptop (engine time): the Taiwan preset, exact, 119 s over 13 rounds (Thin stocks: 175 s, 17 rounds); the same shock at the USD 1M cut-off, 26 s over 9 rounds, with the low end 1% below the exact run; the agent demo's Germany pharmaceuticals scenario, 8 s. A fix runs at its baseline's cut-off: 2 to 4 minutes on a preset (substitution is the slowest), seconds at USD 1M. Opening a preset and its first hit takes under 100 ms, because both preset stores open in the background at start.

## Rebuild the data

Not needed to run the app. Committed outputs are in `data/model/` and `stores/`.

```sh
python -I pipeline/build_model.py     # reads data/raw/ (gitignored), writes data/model/
python -I pipeline/build_stock_cover.py  # downloads US Census series from FRED, writes data/model/stock_cover.json
npm run build:store                   # data/model/ to stores/base.rl (about 1 minute)
npm run build:presets                 # preset scenario files in stores/presets/, .rl and .rl.gz (Cypher engine, exact)
RIPPLE_PRESET_IDS=taiwan-chips-40-thin npm run build:presets   # only the listed presets; the others stay byte for byte
npm run check:engine                  # compare the Cypher and TypeScript engines on both presets
node server/dist/scripts/top10.js     # Taiwan headline rows and top 10 lists, Normal and Thin (exact, after a build)
```

The raw OECD ICIO and CEPII BACI files are not in the repository; see `docs/data-check-icio.md` and `docs/data-check-baci.md` for how they were obtained and checked.

## Repository layout

| Path | Contents |
| --- | --- |
| `shared/` | Types, API paths, number formats and sentence builders shared by all packages |
| `engine/` | The calculation: pure TypeScript, no file or database access |
| `server/` | Node server: loads the base store, writes scenario files, serves the API and the app |
| `mcp/` | MCP server for your own agent (`npm run mcp`) and the scripted demo client (`npm run agent:demo`); see `docs/agent.md` |
| `app/` | React and Vite front end |
| `pipeline/` | Python scripts that build `data/model/` from the raw data |
| `data/model/` | Committed model inputs (CSV and JSON) |
| `stores/` | Committed Relate files |
| `scenarios/` | Scenarios created at run time (gitignored) |
| `docs/` | Relate detail and example queries, agent and settings API, data checks |

Tests: `npm test` (`RIPPLE_SLOW_TESTS=1 npm test` adds the engine equality tests on the real base store). Types: `npm run typecheck` (it builds `shared` and `engine` first, so it works on a fresh clone).

## Method in short

Ripple uses the OECD inter-country input-output table for 2024. A shock cuts some exports for a number of days. Each buyer of the cut supply loses inputs once its stock runs out. At the low end a buyer's output falls by the value of what it lost. At the high end, a lost critical input cuts output by the share of that input lost. A buyer that loses output sells less to its own buyers, after their own stock runs out, so the loss moves step by step along the links until it is tiny or every window has closed. Every number is output lost during the shock. Paths carry the loss, and each path's dollars are exact at the low end. Product shocks (rare earth magnets) start from trade flows and spread to the industries that use the product, with end-use weights that you can edit. The full method is in the app under Learn: "How it's calculated".

## Limitations in short

- Simple time model: a shock length and days of stock, but no prices and no restocking. Supply comes back at once when the shock ends, which understates the loss slightly.
- Days of stock are US values for every country (other countries likely hold more, so ripples outside the US may be too fast), and suppliers' own finished-goods stock is not counted (ripples may start a little early). Where paths with different stock meet, their windows are averaged.
- Substitution is unknown, so Ripple shows a range.
- Links under 0.1% of a buyer's inputs are dropped, which understates the effect slightly (the kept links carry about 83% of the full-table effect in the Taiwan check).
- Industry averages: a product's effect depends on the end-use assumption.
- Cheap critical inputs are diluted: industry data counts inputs by value. A chip worth a few dollars can stop a whole car, but in industry data chips are a tiny share of what the car industry buys, so results can understate such cases.
- Data year 2024: later events are not in the numbers.
- Taiwan is code 490 ("Other Asia, nes") in BACI trade data. Magnets are mapped to ICIO sector C25 by the official bridge, an assumption. C26 holds all electronics, not only chips.

Each limitation, with which way it biases the result, is under Learn: "Limitations".

## Data and credits

| Data | Use | License |
| --- | --- | --- |
| OECD Inter-Country Input-Output Tables, 2026 edition, year 2024. OECD. (2026) OECD Inter-Country Input-Output Tables, https://oe.cd/icio | Industry flows | OECD Terms and Conditions (https://www.oecd.org/en/about/terms-conditions.html); acknowledgement passed on |
| CEPII BACI HS22 V202601, year 2024. Gaulier, G. and Zignago, S. (2010) BACI: International Trade Database at the Product-Level, CEPII | Product trade flows | Etalab Open Licence 2.0 |
| UNSD HS 2022 to ISIC Rev.4 correlation tables | Product to sector bridge | Terms to confirm |
| Natural Earth, via the `world-atlas` package | Map | Public domain |
| US Census Bureau, Annual Integrated Economic Survey, 2023 and 2024, via FRED (series AIES<NAICS>INMUS and AIES<NAICS>TCMUS) | Days of stock, factory sectors | Public domain; citation requested |

**Days of stock.** For each factory sector, days of stock = materials in stock (the average of the end of 2023 and the end of 2024) divided by the cost of materials used in 2024 per day, summed over the sector's NAICS codes (`pipeline/build_stock_cover.py`, values in `data/derived/stock/aies_stock_days.csv`). Motor vehicles, for example, hold USD 36.0B of materials for USD 542.4B a year used: 24 days. Raw materials and construction use 39 days, the median US industry in Guasch and Kogan, "Just-in-Case Inventories: A Cross-Country Analysis", World Bank Policy Research Working Paper 3012 (2003). Service and utility buyers use 3 days for inputs from services, utilities and transport, and the same 39-day benchmark for inputs from goods suppliers (one group rule in `stock_cover.json`). Electricity, water and transport as inputs use 3 days for every buyer. The 3 days follow Hallegatte, S. (2012), "Modeling the Roles of Heterogeneity, Substitution, and Inventories in the Assessment of Natural Disaster Economic Costs", World Bank Policy Research Working Paper 6047, sections 3.1.1 (supplies that cannot be stocked last at most three days) and 3.2. Chips are 40 days (Normal) or 5 days (Thin) for every buyer. C27 (electrical equipment) has no end-2023 stock on FRED, so it is estimated as the midpoint of end 2022 and end 2024 (about 70 days). The chip values come from the US Department of Commerce, "Results from Semiconductor Supply Chain Request for Information" (25 Jan 2022). US values stand in for every country.

In the app the country code TWN is shown as "Taiwan". The ICIO label is "Chinese Taipei". The 13 ICIO areas that group smaller countries (`is_economy = 0` in `data/model/countries.csv`, for example "Eastern Asia unspecified") stay in the data and results with plain names such as "Rest of Eastern Asia"; "Rest of the world" keeps its name. Country pickers list them after the countries, under "Other regions (smaller countries grouped together)". A copy of the OECD terms as used is in `docs/sources/`.

Relate is Apache-2.0, published by Neo4j at https://github.com/relatedb/relate.

## License

Ripple is licensed under the Apache License 2.0, like Relate: see [LICENSE](LICENSE). The data keeps its own licenses (table above).
