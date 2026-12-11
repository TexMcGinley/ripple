# Ask your own agent: Ripple's MCP server

Ripple has an MCP server, so your own AI agent can use it: Claude Code, Claude Desktop or any other MCP client. The agent asks the questions and explains the answers; Ripple computes every number.

## What it is and why

- **Keyless.** Ripple never calls a language model and needs no API key. The agent is yours, with your own account. The MCP server is a thin client of the running Ripple app: it talks to the app's HTTP API and nothing else.
- **Numbers come from Ripple.** Every tool returns Ripple's own results, read from the scenario's Relate file, with USD values as a low end (lost inputs cost the same in output) and a high end (missing critical parts stop production). The server tells the agent not to estimate numbers of its own.
- **Relate files as context.** Each scenario is a Relate file. Every result names the file it was read from, and `run_cypher` lets the agent ask the file directly with read-only Cypher.
- **Live in the app.** What the agent creates shows in the app at once: the left rail lists it without a reload, a toast says "Agent created [name]." with Open, and the drawer's Agent tab lists every tool call.

The code is in `mcp/` (server, tools, demo client) and `server/src/agent/` (the activity log). It uses one dependency, the official MCP TypeScript SDK (`@modelcontextprotocol/sdk` 1.32.2).

## Setup

Start the app first: `npm start` (it builds everything, the MCP server included). The MCP server talks to `http://localhost:4400`; set `RIPPLE_URL` if the app runs elsewhere (for example `PORT=4420 npm start`, then `RIPPLE_URL=http://localhost:4420`).

The drawer's **Agent** tab shows the commands below with your repository path and address filled in, each with a Copy button.

`npm run mcp --silent` starts the server over stdio. `--silent` matters: without it npm prints its own banner to stdout, which carries the MCP messages.

### Claude Code

From any folder (syntax from code.claude.com/docs/en/mcp: options before the name, the server command after `--`):

```sh
claude mcp add ripple -- npm run mcp --silent --prefix "/path/to/ripple"
```

With the app on another port, give the address before the name (`--env` needs another option between it and the name):

```sh
claude mcp add --env RIPPLE_URL=http://localhost:4420 --transport stdio ripple -- npm run mcp --silent --prefix "/path/to/ripple"
```

`claude mcp list` should show `ripple: ... ✔ Connected`. Remove it with `claude mcp remove ripple`. Checked with Claude Code 2.1.341 on Windows 11, with spaces in the repository path; `cmd /c` before `npm` was not needed there.

### Claude Desktop

Add this entry to `claude_desktop_config.json` (macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`, Windows: `%APPDATA%\Claude\claude_desktop_config.json`, Linux: `~/.config/Claude/claude_desktop_config.json`; or Settings, Developer, Edit Config), then quit and restart Claude Desktop. Shape from modelcontextprotocol.io, "Connect to local MCP servers". Paths are absolute; on Windows double the backslashes.

The entry starts the built MCP script with the Node binary itself, not `npm`: desktop apps on macOS often start without the shell's PATH and cannot find `npm`. The Agent tab fills in both paths: the Node binary the app runs on (`process.execPath`) and `mcp/dist/index.js` in this folder, which `npm run build` (and so `npm start`) makes. When that file is missing the tab says "Run npm run build once first."

```json
{
  "mcpServers": {
    "ripple": {
      "command": "/usr/local/bin/node",
      "args": ["/path/to/ripple/mcp/dist/index.js"]
    }
  }
}
```

Add `"env": { "RIPPLE_URL": "http://localhost:4420" }` for another port. This Desktop entry was not tried (no Claude Desktop here).

### Other MCP client

Start this command over stdio, with the app running:

```sh
npm run mcp --silent --prefix "/path/to/ripple"
```

`node /path/to/ripple/mcp/dist/index.js` does the same without npm.

### Try it without an agent

`npm run agent:demo` is a scripted MCP client (the SDK's own client, no language model). It starts `npm run mcp` over stdio and calls the tools in a fixed order, printing a transcript: list the scenarios, summarize the Taiwan preset, find China construction, explain its hit, run the route query, create a scenario where Germany stops all pharmaceutical exports for 90 days, test 60 days of stock on it, and compare. It needs the app running and says so if it is not. It takes about 15 seconds; the two runs use the USD 1M cut-off.

Prompts to try with an agent (also in the Agent tab):

- "In Ripple, how does a 40% cut in Taiwan's chip exports reach China's construction industry? Show the route."
- "Create a Ripple scenario where Germany stops all pharmaceutical exports for 90 days. Who is hit hardest?"
- "On Ripple's Taiwan scenario, test 60 days of chip stock and compare it with the baseline."

## Tools

Each tool returns two text blocks: a one-line plain summary, then JSON. USD values come as `{ low, high, text }`. Results name the scenario file they were read from (`file`, a path from the repository root). Bad input is refused before any request, with a message that names the input (unknown inputs too).

The examples below are real outputs from the running app (JSON shortened where marked).

### list_scenarios

Lists every scenario: id, name, file, kind (`preset`, `comparison preset`, `user` or `fix`), parent id and the shock in one sentence. A preset with the same shock as an earlier preset is a comparison preset (the Thin chip stocks preset).

Input `{}`. Output:

```
2 scenarios: 1 preset and 1 comparison preset.
{ "scenarios": [
  { "id": "taiwan-chips-40", "name": "Taiwan chips", "file": "stores/presets/taiwan-chips-40.rl", "kind": "preset", "parentId": null,
    "shock": "Taiwan cuts chip exports by 40% to all countries" },
  { "id": "taiwan-chips-40-thin", "name": "Thin stocks (2021)", "file": "stores/presets/taiwan-chips-40-thin.rl", "kind": "comparison preset", ... } ] }
```

### find_industry

Industry ids from words in their name, with an optional country (name or ISO3 code). Call it before any tool that needs an industry id.

Input `{"query": "construction", "country": "China"}`. Output:

```
Found 1 industry. Best match: China construction (CHN_F).
{ "file": "stores/base.rl", "industries": [
  { "id": "CHN_F", "name": "China construction", "country": "CHN", "countryName": "China", "sector": "F",
    "sectorName": "Construction" } ] }
```

### get_summary

Direct hit, knock-on loss, world output change, industries hit and the effect by step.

Input `{"scenarioId": "taiwan-chips-40"}`. Output (shortened):

```
Taiwan chips: direct hit USD 41.7B, knock-on loss USD 30.2B to 125.8B, world output −0.07% to −0.2% during the shock.
{ "scenarioId": "taiwan-chips-40", "file": "stores/presets/taiwan-chips-40.rl", "durationDays": 180,
  "directHitUsd": { "value": 41734176933.7, "text": "USD 41.7B" },
  "knockOnLossUsd": { "low": 30233693315.8, "high": 125811787979.8, "text": "USD 30.2B to 125.8B" },
  "worldOutputChange": { "low": -0.000678, "high": -0.001578, "text": "−0.07% to −0.2% during the shock" },
  "industriesHit": 4627, "industriesOverUsd1MHighEnd": 1116, "countriesHit": 77,
  "effectByStep": [ { "step": "1st step", "lowUsd": 18575466207.1, "share": 0.614 }, ... ], "cutOffUsd": 0, ... }
```

### get_results

The hardest-hit industries, optionally in one country; `sort` is `usd` (default) or `share`; `limit` 1 to 50 (default 10).

Input `{"scenarioId": "taiwan-chips-40", "country": "Germany", "limit": 3}`. Output (shortened):

```
3 industries. Hardest hit: Germany electronics, USD 59M to 65M.
{ "scenarioId": "taiwan-chips-40", "file": "stores/presets/taiwan-chips-40.rl", "country": "DEU", "sort": "usd", "industries": [
  { "industryId": "DEU_C26", "name": "Germany electronics", "lossUsd": { "text": "USD 59M to 65M", ... },
    "shareOfOutput": { "text": "−0.1%", ... }, "firstShortDay": 40, "buysDirectlyFromShock": true, "hitMostlyThroughOthers": false },
  { "industryId": "DEU_C27", "name": "Germany electrical equipment", "lossUsd": { "text": "USD 27M to 681M", ... }, ... },
  { "industryId": "DEU_C29", "name": "Germany motor vehicles", "lossUsd": { "text": "USD 13M to 695M", ... }, "firstShortDay": 74,
    "buysDirectlyFromShock": false, "hitMostlyThroughOthers": true } ] }
```

### explain_industry

Losses, first short day, why the high end is higher (a critical input), the main routes from the shock with their shares, and whether the industry buys directly from the shock. It also returns the Cypher query the app ran for the routes.

Input `{"scenarioId": "taiwan-chips-40", "industryId": "CHN_F"}`. Output (shortened):

```
China construction loses USD 564M to 3.1B, short from day 79. Main route: Taiwan electronics → China electrical equipment → China construction (18%).
{ "industryId": "CHN_F", "rank": 12, "lossUsd": { "text": "USD 564M to 3.1B", ... }, "shareOfOutput": { "text": "−0.02% to −0.1%", ... },
  "firstShortDay": 79, "mostLossFromDay": 110,
  "whyHighEnd": "High end: output falls with the share of that input lost, once stocks run out and with no replacement.",
  "criticalInput": null, "buysDirectlyFromShock": false, "mainStep": "2nd step",
  "routes": [ { "route": "Taiwan electronics → China electrical equipment → China construction", "industryIds": ["TWN_C26", "CHN_C27", "CHN_F"],
                "lowUsd": 103958671.7, "share": 0.184, "startDay": 79 }, ... ],
  "otherRoutesShare": 0.416, "cypher": { "query": "MATCH p = (t:Industry {id: $target})<-[r:SUPPLIES*0..2]-...", "params": { "source": "TWN_C26", "target": "CHN_F" } } }
```

China construction buys no chips from Taiwan directly; the high end is higher because its suppliers lose more at their high end.

### get_settings and preview_settings

Both go through the settings API in `docs/settings-api.md`: the same stable setting ids, effective values, plain list of changes and validation errors as the Scenario settings panel. `get_settings` lists the settings that apply to the scenario (id, label, type, value, default, range; option lists only when short). `preview_settings` checks a patch and runs nothing.

Input `{"scenarioId": "taiwan-chips-40", "patch": {"stock.supplier.C26": "thin"}}`. Output (shortened):

```
1 change. How long do buyers' stocks of chips last? changed from Normal (40 days, 2019) to Thin (5 days, 2021 shortage).
{ "valid": true, "changes": [ ... ], "shock": { "kind": "industry", "source": "TWN_C26", "cut": 0.4, "destinations": "all", "durationDays": 180 },
  "caps": { "thresholdUsd": 1000000, "maxSteps": null }, "nameOfRun": "Taiwan chips, 180 days, thin stocks", ... }
```

A bad patch, `{"shock.cut": 2}`, comes back as a tool error: `shock.cut: Must be from 0% to 100%.`

### create_scenario

Runs a new scenario: the base scenario's settings with the patch applied, through `POST /api/scenarios/:id/settings/run`, at the USD 1M cut-off as the app does. It is a new Relate file in `scenarios/`, a child of the base. The tool waits up to 50 s; a longer run returns `{ "runId": "...", "status": "running", "expectedSeconds": 20 }` and the agent calls `get_run`.

Input `{"baseScenarioId": "taiwan-chips-40", "patch": {"shock.source": "DEU_C21", "shock.cut": 1, "shock.durationDays": 90}}`. Output (shortened):

```
Created Germany pharmaceuticals, 90 days (scenarios/germany-pharmaceuticals-90-days.rl) in 8 s. Germany pharmaceuticals, 90 days: direct hit USD 11.4B, knock-on loss USD 1.5B, world output −0.02% during the shock.
{ "runId": "agent-...", "status": "done", "seconds": 7.8, "parentId": "taiwan-chips-40", "fix": null,
  "scenarioId": "germany-pharmaceuticals-90-days", "file": "scenarios/germany-pharmaceuticals-90-days.rl", ... the get_summary fields }
```

### test_fix

Runs a fix as a child of a scenario, with that scenario's cut-off (the fix schema of run B2, `docs/settings-api.md`, "Fixes"): `{"kind": "stock", "days": 0 to 365}`, `{"kind": "substitution", "share": 0 to 1}` or `{"kind": "move", "from": id, "to": id, "amountUsd": USD}`. Its file is named `<baseline>-fix-N`. A fix runs on a baseline, never on another fix. Fixes on presets are exact and take 2 to 3 minutes; on scenarios made in the app about 10 s here.

Input `{"scenarioId": "germany-pharmaceuticals-90-days", "fix": {"kind": "stock", "days": 60}}`. Output (shortened):

```
Created germany-pharmaceuticals-90-days-fix-1 (scenarios/germany-pharmaceuticals-90-days-fix-1.rl) in 6 s. ...: direct hit USD 11.4B, knock-on loss USD 1.4B, world output −0.02% during the shock.
{ "status": "done", "scenarioId": "germany-pharmaceuticals-90-days-fix-1", "parentId": "germany-pharmaceuticals-90-days",
  "fix": { "kind": "stock", "days": 60 }, "baselineId": "germany-pharmaceuticals-90-days", ... }
```

### get_run

The state of a run that `create_scenario` or `test_fix` started; it waits up to 50 s. While running: `{ "runId", "status": "running", "expectedSeconds", "round", "industriesHitSoFar" }`. When done: the same as a finished `create_scenario`. It also finds runs another session started, from the app's progress (kept 5 minutes after the run). An unknown id: `No run with this id. It may have ended more than 5 minutes ago; call list_scenarios to find the scenario.`

### compare

The B2 compare of a baseline and a fix: the sentence, the change in knock-on loss at both ends (negative is less loss), the counts of industries better and worse by USD 1M or more at the low end, and the five largest gainers and losers.

Input `{"baselineId": "germany-pharmaceuticals-90-days", "fixId": "germany-pharmaceuticals-90-days-fix-1"}`. Output (shortened):

```
The fix lowers the world loss by USD 132M (low end). China health loses USD 71M less and Switzerland pharmaceuticals loses USD 154M more.
{ "knockOnChangeUsd": { "low": -132e6, "high": ..., "text": "−USD 132M to ..." }, "baselineKnockOnUsd": { ... }, "fixKnockOnUsd": { ... },
  "industriesBetter": ..., "industriesWorse": ..., "largestGainers": [ ... ], "largestLosers": [ ... ] }
```

### run_cypher

Read-only Cypher on one scenario's Relate file, at most 100 rows (`truncated` says when there were more), 5 s timeout. Pass values as `params`.

Input: the route query from `explain_industry` with `{"source": "TWN_C26", "target": "CHN_F"}`. Output (shortened):

```
5 rows in 77 ms.
{ "file": "stores/presets/taiwan-chips-40.rl", "columns": ["chain", "usd", "days"],
  "rows": [ { "chain": ["TWN_C26", "CHN_C27", "CHN_F"], "usd": 103958671.7, "days": 101 }, ... ], "rowCount": 5, "truncated": false }
```

A write, `MATCH (n:Industry) SET n.x = 1`, comes back as a tool error: `Ripple's agent tools are read-only for Cypher.`

## Guardrails

- **Base and preset files never change.** The base store is copied for each new scenario, never written. Preset files are opened read-only. There is no delete tool.
- **Read-only Cypher, three layers.** The MCP server refuses any query with CREATE, MERGE, SET, DELETE, DETACH, REMOVE, DROP, LOAD, FOREACH or CALL (CALL can reach write procedures), before sending it. The app's own Cypher route refuses the same words, then plans the query with `EXPLAIN` and runs only queries the planner calls reads. Preset files are also opened in Relate's read-only mode. Scenarios made in the app are opened writable (the engine writes them), so for those the keyword check and the query plan are the guard.
- **One run at a time.** The app runs one scenario or fix at a time, for the app and agents alike. A second run gets "A run is already going. Try again when it ends." with the expected time left (409).
- **Three fixes per baseline.** `test_fix` refuses a fourth with the app's own message, "3 fixes max. Delete one to test another."
- **App not running.** Every tool answers "Ripple is not running. Start it with npm start, then try again."
- **Marked requests.** Every request from the MCP server carries `X-Ripple-Client: mcp` (and `X-Ripple-Tool`). After each tool call the MCP server posts one entry to `POST /api/agent/activity` (tool, short input, one-line result, the scenario it created); the app lists the last 200 in memory for the session (`GET /api/agent/activity`). Scenarios made by requests with the header are listed there too, so the app can refresh the left rail and toast.

## Relate's own MCP server

Relate's CLI has its own MCP server for raw Cypher on one file:

```sh
relate serve --mcp stdio --database <file> --read-only
```

Run once in this run with the installed Relate CLI, which is version 1.0.1:

- On Ripple's stores it does not start. Ripple's files are written by Relate 1.5.0 (`@relate/relate` 1.5.0), and the 1.0.1 CLI stops with `Error: Failed to open Relate: storage error: manifest part nodes/0-262144-....parquet: Parquet error: Could not parse metadata: bad data` (tried on a copy of `stores/presets/taiwan-chips-40.rl`). The CLI must match the store version: Relate 1.5.0 or newer, from https://github.com/relatedb/relate/releases (check the SHA-256 on the release page).
- What does work with 1.0.1, on an in-memory store (`--database :memory:`): the server answers over stdio as `relate-mcp` 1.0.1. With `--read-only` it offers two tools, `read_cypher` (input `statement` and optional `parameters`) and `get_schema` (optional `sample_size`); without it, `write_cypher` too. `read_cypher` with `RETURN 1 + 1 AS two` returns the rows as JSON with timings and the plan; with `CREATE (n:Probe) RETURN n` it is refused: "Only MATCH queries are allowed for read-query".

So with a matching CLI an agent can point Relate's own server at any scenario file for raw Cypher, next to Ripple's server. Stop the Ripple app first when serving a file the app has open: on Windows a store is locked by the process that opens it.
