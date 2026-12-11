# Scenario settings API

Ripple has one settings schema for a scenario, shared by the Scenario settings panel and any agent tool. The schema lives in `shared/src/settings.ts`; the server routes are in `server/src/app.ts` and `server/src/scenario/service.ts`. The examples below use neutral fixture ids (`AAA_X`, `BBB_Y`). One real example on the Taiwan preset is at the end.

## The schema

Every setting has a stable id, a label, help text, a type, the section it belongs to, whether it applies to the current shock, a default, and allowed values or a range.

| Field | Meaning |
| --- | --- |
| `id` | Stable key, for example `shock.cut` or `stock.supplier.C26`. |
| `label` | Short text for the control. |
| `help` | One-line help or tooltip. |
| `type` | `industry`, `product`, `country`, `percent`, `days`, `destinations`, `usd`, `integer`, `boolean`, `stock` or `enum`. |
| `section` | `shock`, `questions` or `advanced`. |
| `applies` | True when the setting matters for the current shock. |
| `default` | The value used for "set by you" and for resetting. |
| `options` | Values and labels for an enum or a stock choice. |
| `min`, `max`, `unit` | The allowed range and its unit. |
| `group` | Panel grouping, for example `stock.input` or `critical.input`. |
| `stock` | Stock settings only: the rule this setting edits. |

Id families:

- Shock: `shock.source` (an industry id such as `AAA_X`), `shock.product`, `shock.exporter`, `shock.cut`, `shock.destinations`, `shock.durationDays`.
- Stock, generic over the `StockRule` list: `stock.supplier.<supplier>` (all buyers), `stock.buyer.<sector>` (all suppliers), `stock.pair.<supplier>.<buyer>`, `stock.any`. The group rule has its own readable id, `stock.group.goods-into-services` (service and utility buyers, inputs from goods suppliers). It keeps its member lists when you edit it.
- Substitution: `substitution.<supplier>.<buyer>` for one pair, and `substitution.<input>` for one share across every buyer of the shocked input.
- Critical inputs: `critical.<supplier>.<buyer>`.
- End use (product shocks only): `endUse.<product>.<sector>`.
- Tracing caps: `caps.thresholdUsd`, `caps.maxSteps`.

Patch values are JSON values: numbers for percent shares (0 to 1), days and USD; `true` or `false` for a critical toggle; `"all"` or a list of country codes for destinations; a stock option name such as `"thin"`, a day count, or `null` for no stock.

"Set by you" is computed by comparing the effective value with the default, so toggling a value back to the default shows "Default" again.

## Routes

### `GET /api/settings/schema`

Returns the schema for the first preset, or a neutral default shock when there is no preset. Use it to learn the ids, types and ranges.

```json
{
  "schema": [
    {
      "id": "shock.cut",
      "label": "How much is cut",
      "help": "Share of the exports that is cut, from 0 to 100%.",
      "type": "percent",
      "section": "shock",
      "applies": true,
      "default": 0.4,
      "min": 0,
      "max": 1,
      "unit": "percent",
      "group": "shock.howMuch"
    }
  ]
}
```

### `GET /api/scenarios/:id/settings`

Returns the concrete schema for one scenario and its effective values, with basis and set-by. `basis` is a stock basis (`measured`, `benchmark`, `assumption`, `placeholder`), or `default`, `user` or `scenario`. Stock values also carry `options`, `active`, `source` and `method`.

```json
{
  "scenarioId": "aaa-x-40",
  "name": "Aland parts, 180 days, normal stocks",
  "schema": [ { "id": "stock.supplier.X", "type": "stock", "section": "questions", "applies": true, "default": 40 } ],
  "effective": [
    {
      "id": "stock.supplier.X",
      "value": 40,
      "basis": "measured",
      "setBy": "default",
      "active": "normal",
      "source": "Survey",
      "method": "40 days in 2019.",
      "options": [
        { "name": "normal", "label": "Normal", "days": 40, "year": 2019, "basis": "measured", "source": "Survey", "method": "40 days in 2019." },
        { "name": "thin", "label": "Thin", "days": 5, "year": 2021, "basis": "measured", "source": "Survey", "method": "5 days in 2021." }
      ]
    },
    { "id": "shock.durationDays", "value": 180, "basis": "scenario", "setBy": "scenario" }
  ]
}
```

### `POST /api/scenarios/:id/settings/preview`

Takes a patch keyed by setting ids. Validates it, then returns the effective settings, a plain-language list of changes and the run input the patch would produce. A bad patch answers 400 with a clear error list.

Request:

```json
{
  "patch": {
    "shock.cut": 0.6,
    "shock.durationDays": 180,
    "stock.supplier.X": "thin",
    "substitution.X": 0.25,
    "critical.X.Y": true,
    "caps.thresholdUsd": 1000000
  }
}
```

Response:

```json
{
  "effective": [ { "id": "shock.cut", "value": 0.6, "basis": "scenario", "setBy": "scenario" } ],
  "changes": [
    "How much is cut changed from 40% to 60%.",
    "How long do buyers' stocks of parts last? changed from Normal (40 days, 2019) to Thin (5 days, 2021 shortage)."
  ],
  "shock": { "kind": "industry", "source": "AAA_X", "cut": 0.6, "destinations": "all", "durationDays": 180 },
  "assumptions": { "critical": [], "substitution": [], "endUse": [], "stock": [] },
  "caps": { "thresholdUsd": 1000000, "maxSteps": null },
  "name": "Aland parts, 180 days, thin stocks"
}
```

Bad request:

```json
{
  "error": "Unknown setting: nope.setting. shock.cut: Must be from 0% to 100%."
}
```

### `POST /api/scenarios/:id/settings/run`

Takes the same patch, validates it, and runs a new scenario as a child of this one. Returns `201` with the normal `ScenarioResults` body. Send an optional `name` and `runId`; the `runId` polls progress through `GET /api/runs/:runId/progress`.

```json
{
  "patch": { "stock.supplier.X": "thin" },
  "name": "Aland parts, 180 days, thin stocks",
  "runId": "run-123"
}
```

### Trade abroad of the shock (`exposure`)

The settings route, the preview and the results (`GET /api/scenarios/:id/results`) carry `exposure`: how much the shocked industry or product trades abroad, read from the base store at load. A shock cuts exports, so it can only pass on what is sold to other countries.

```json
{ "exposure": { "kind": "industry", "outputUsd": 888324400, "abroadUsd": 0 } }
```

- Industry shocks: `outputUsd` is the industry's annual output; `abroadUsd` is the sum of its `SUPPLIES` links to buyers in another country or region (the kept links, 0.1% rule).
- Product shocks: `outputUsd` is null; `abroadUsd` is the exporter's annual exports of the product to other countries (the `SHIPS` flows). It is null when the chosen exporter is not the product's own exporter, since the trade data holds only that exporter's flows.
- Under USD 100M the panel warns that the ripple will be small; at 0 it says a cut passes nothing on. The run is never blocked. Example: Rest of Eastern Asia electronics (`S2_X_C26`) sells USD 0 abroad, Taiwan electronics USD 121B.

### `GET /api/exposure?country=XXX`

Every industry of one country with its annual output and its sales to industries abroad (the same `abroadUsd` as `exposure`), largest sales first. The "Build my own shock" wizard sorts its list with it.

```json
[ { "id": "TWN_C26", "outputUsd": 332000000000, "abroadUsd": 121000000000 } ]
```

## Fixes

A fix is a child scenario of a baseline, run with the baseline's caps (a preset has none: it was built exactly, so its fixes run at threshold 0 with no step cap). Post it to `POST /api/scenarios/:id/fix`:

```json
{ "name": "taiwan-chips-40-fix-1", "fix": { "kind": "stock", "days": 60 }, "runId": "run-123" }
```

The answer is the fix's `ScenarioResults` (`201`). Its `scenario.parentId` is the baseline and `scenario.fix` the fix as stored, so fixes are found again from the scenario list after a restart. Compare them with `GET /api/compare?a=<baseline>&b=<fix>`. The app allows three fixes per baseline; the server does not limit them.

| Kind | Fields | What it does |
| --- | --- | --- |
| `stock` ("More stock") | `days`: 0 to 365 | Every buyer of the shocked input holds at least this many days of it; a buyer that already holds more keeps its own days (the rule is marked `atLeast`). Built as the baseline's assumptions with one setting changed: the stock question of the shocked input (for chips `stock.supplier.C26`; for an input the stock table has no rule for, `stock.supplier.<sector>`), the same as a patch to `/settings/run`. |
| `substitution` ("Other suppliers") | `share`: 0 to 1 | Every buyer of the shocked input replaces this share of what it lost from other suppliers. Built through `substitution.<input>` (for chips `substitution.C26`). |
| `move` ("Who gets supply first") | `from`, `to`: direct buyers of the shocked industry; `amountUsd`: USD during the shock, above 0 | Moves some of the remaining supply from one buyer to another. The engine caps the amount at what `to` lost and what `from` still receives. |

Every kind may carry `countries`, reserved for per-country fixes. Empty or missing means every country; any other value is refused with `400` and "Per-country fixes are not available yet." The stock and substitution fixes apply to every industry that buys the input, from any country and at every step, as the chip stock options do.

A preset can name its first move for the fix form as `defaultFix` in `stores/presets/presets.json` (the Taiwan preset: from `SGP_C26` to `USA_C29`, the cap, USD 164.8M).

## How an agent lists and changes settings

1. Read `GET /api/scenarios/:id/settings`. Keep the `id` of each setting you want to change and its `default`.
2. Build a patch object with those ids and new values. Percent shares are fractions from 0 to 1.
3. Post it to `POST /api/scenarios/:id/settings/preview` and read `changes`; fix any 400 error before running.
4. Post the same `patch` to `POST /api/scenarios/:id/settings/run`. The response is a normal scenario result; its `scenario.id` is the new scenario.
5. To reset, get the defaults from `GET /api/scenarios/:id/settings` and send them back, or send the schema defaults for the settings you changed.

The panel does the same three calls. It never computes a value itself.

## A real example: Taiwan chips, thin stocks

The 180-day Taiwan preset has the id `taiwan-chips-40`. The chip stock question is `stock.supplier.C26`. Switch it to Thin and preview (the server must be running, for example `PORT=4420 npm start`):

```sh
curl -s -X POST localhost:4420/api/scenarios/taiwan-chips-40/settings/preview   -H 'content-type: application/json'   -d '{"patch":{"stock.supplier.C26":"thin"}}'
```

The answer lists one change and a readable name. The shock is unchanged (`TWN_C26`, cut 40%, all countries, 180 days). The effective value is 5 days, `setBy` is `user`, and the active option is `thin`:

```json
{
  "changes": [
    "How long do buyers' stocks of chips last? changed from Normal (40 days, 2019) to Thin (5 days, 2021 shortage)."
  ],
  "name": "Taiwan chips, 180 days, thin stocks",
  "shock": { "kind": "industry", "source": "TWN_C26", "cut": 0.4, "destinations": "all", "durationDays": 180 },
  "caps": { "thresholdUsd": 1000000, "maxSteps": null }
}
```

If a file with that name exists, the server adds " (2)", " (3)" and so on to the name. To run it, post the same body to `/api/scenarios/taiwan-chips-40/settings/run`. The response is the new scenario's results, and the live ripple runs in the app if it is open.

