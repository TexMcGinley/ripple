// Run B2: the tour's filled texts on the real Taiwan presets equal the agreed
// texts, and the facts they state hold in the data. Opens the committed
// preset stores (unzipped first when needed), so it runs with
// RIPPLE_SLOW_TESTS=1 npm test.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ScenarioResults } from "@ripple/shared";
import {
  splitIndustryId,
  tourDirectHitText,
  tourStepsText,
  tourRouteText,
  tourWatchText,
  tourCypherAfterText,
  industryPhrase,
  furtherStepsLine,
  INTRO_TEXT,
  tourHitCountText,
  tourKnockOnText,
  tourResultsText,
  tourStockText,
  tourThinText,
  tourCompareActionText,
  stockCompareHeader,
  REACHED_PER_STEP,
} from "@ripple/shared";
import { REACHED_TOP } from "@ripple/engine";
import { pathsFor } from "../src/config.js";
import { loadBaseData } from "../src/data/load-base.js";
import { loadStaticData } from "../src/data/static.js";
import { loadStockCover } from "../src/data/stock-cover.js";
import { ensurePresetsUnzipped } from "../src/scenario/preset-files.js";
import { ScenarioService } from "../src/scenario/service.js";
import { rippleLayout } from "../../app/src/components/ripple/rippleLayout.js";
import { REPO_ROOT } from "./helpers.js";

const slow = process.env.RIPPLE_SLOW_TESTS === "1";
const NORMAL = "taiwan-chips-40";
const THIN = "taiwan-chips-40-thin";

describe.skipIf(!slow)("guided tour texts on the Taiwan presets", () => {
  const paths = pathsFor(REPO_ROOT);
  let service: ScenarioService;
  let dir: string;
  let normal: ScenarioResults;
  let thin: ScenarioResults;
  const sectorShort = new Map<string, string>();

  beforeAll(async () => {
    await ensurePresetsUnzipped(paths.presets);
    const base = loadBaseData(paths.baseStore);
    for (const sector of base.sectors) sectorShort.set(sector.code, sector.shortName);
    dir = mkdtempSync(join(tmpdir(), "ripple-tour-"));
    service = new ScenarioService({
      root: REPO_ROOT,
      base,
      baseStorePath: paths.baseStore,
      scenariosDir: join(dir, "scenarios"),
      registryPath: join(dir, "scenarios", "registry.json"),
      presetsPath: paths.presetsJson,
      childScript: fileURLToPath(new URL("../src/store/child/scenario-child.mjs", import.meta.url)),
      staticData: loadStaticData(paths),
      stockRules: loadStockCover(paths.stockCover),
    });
    normal = await service.results(NORMAL);
    thin = await service.results(THIN);
  }, 180_000);

  afterAll(async () => {
    await service?.closeAll();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  const hit = (results: ScenarioResults, id: string) => {
    const row = results.hits.find((entry) => entry.industryId === id);
    if (!row) throw new Error(`No hit ${id}`);
    return row;
  };

  it("fills steps 1 to 3 from the results", async () => {
    const t = normal.totals;
    expect(REACHED_PER_STEP).toBe(REACHED_TOP);
    expect(tourDirectHitText(t.directHitUsd, "chips", normal.firstHop.length, "Taiwan")).toBe(
      "Buyers abroad lose USD 41.7B of chips. They are 283 industries that buy straight from Taiwan.",
    );
    // The graph draws the industries the ripple layout places (the shock left out).
    const rounds = await service.rounds(NORMAL);
    const layout = rippleLayout(rounds, { id: "TWN_C26", label: "Taiwan · electronics" }, 1000, 800);
    const drawn = layout.nodes.filter((node) => node.id !== "TWN_C26").length;
    expect(tourHitCountText(t.industriesHitAny, REACHED_PER_STEP, drawn)).toBe(
      "4,627 industries are hit. The graph draws the 250 largest at each step, 563 in all, so it stays readable.",
    );
    expect(tourKnockOnText(t.knockOnLowUsd, t.knockOnHighUsd, "chips")).toBe(
      "Other industries lose USD 30.2B to 125.8B of output. Low end (Dollar for dollar): each missing dollar of chips costs a dollar of output down the chain. High end (Line stops): a factory stops when a critical input runs out.",
    );
    const split = t.orderSplit;
    const share = split[0] / split.reduce((a, b) => a + b, 0);
    // The step bar's "Two or more steps away" high end, the same number the tour says "up to".
    expect(tourStepsText(share, "Taiwan", t.furtherHighUsd ?? t.furtherLowUsd ?? 0)).toBe(
      "Most of it lands one step from Taiwan. But up to USD 47.0B lands two or more steps away.",
    );
  });

  it("fills step 4 from the results list", () => {
    const named = (id: string) => ({
      countryName: hit(normal, id).countryName,
      sectorShort: sectorShort.get(splitIndustryId(id).sector) ?? "",
    });
    const byShare = [...normal.hits].sort((a, b) => b.lossLowPct - a.lossLowPct).slice(0, 3);
    const byUsd = [...normal.hits].sort((a, b) => b.lossLowUsd - a.lossLowUsd)[0];
    if (!byUsd) throw new Error("No hits");
    const text = tourResultsText(
      byShare.map((row) => named(row.industryId)),
      { ...named(byUsd.industryId), lowUsd: byUsd.lossLowUsd, highUsd: byUsd.lossHighUsd },
    );
    expect(text).toBe(
      "Electronics makers in Thailand, Singapore and China lose the largest share of their output. China's electronics makers lose the most in dollars: USD 11.3B to 12.0B.",
    );
  });

  it("fills step 5 and China construction is not a direct buyer of Taiwan electronics (run C3)", async () => {
    expect(normal.firstHop.length).toBeGreaterThan(0);
    expect(normal.firstHop.some((row) => row.industryId === "CHN_F")).toBe(false);
    // No link of any kind from Taiwan electronics to China construction in the scenario file.
    const links = await service.cypher(NORMAL, "MATCH (:Industry {id: 'TWN_C26'})-[r]->(:Industry {id: 'CHN_F'}) RETURN count(r) AS n");
    expect(Number(links.rows[0]?.n)).toBe(0);
    // The electrical equipment and machinery makers China construction buys from are direct buyers.
    expect(normal.firstHop.some((row) => row.industryId === "CHN_C27")).toBe(true);
    expect(normal.firstHop.some((row) => row.industryId === "CHN_C28")).toBe(true);
    const chn = hit(normal, "CHN_F");
    const rank = normal.hits.filter((row) => row.lossHighUsd > chn.lossHighUsd).length + 1;
    expect(tourWatchText(chn.lossLowUsd, chn.lossHighUsd, chn.firstShortDay, rank, normal.hits.length)).toBe(
      "China's construction industry buys no chips straight from Taiwan in our data. It is still hit: USD 564M to 3.1B, starting around day 79. At the high end, that is the 6th largest loss of 1,116 industries.",
    );
    // The intro's line states the same high end.
    expect(INTRO_TEXT.lines[3]).toContain("yet loses up to USD 3.1B.");
    // The map's route runs through China electrical equipment, which is also the detail panel's largest route.
    const route = await service.route(NORMAL, "CHN_F");
    expect(route.source).toBe("TWN_C26");
    expect(route.chain.map((entry) => entry.id)).toEqual(["CHN_F", "CHN_C27"]);
    const detail = await service.hit(NORMAL, "CHN_F");
    const largest = detail.paths[0];
    expect(largest?.chain.map((entry) => entry.id)).toEqual(["TWN_C26", "CHN_C27", "CHN_F"]);
    // It carries well under half, so the tour must not say "most of it".
    expect(largest?.share ?? 1).toBeLessThan(0.5);
    expect(
      tourRouteText({ lowUsd: chn.lossLowUsd, highUsd: chn.lossHighUsd }, "chips", "Taiwan", {
        viaPhrase: industryPhrase("China", sectorShort.get("C27") ?? "", "C27"),
        share: largest?.share ?? 0,
      }),
    ).toBe(
      "China's construction industry buys no chips from Taiwan, yet loses USD 564M to 3.1B. The map shows its largest route, through China's electrical equipment makers. That route carries 18% of the loss. Many smaller routes carry the rest.",
    );
  });

  it("fills step 6: the route query's top answer is the map's route (run C3)", async () => {
    const detail = await service.hit(NORMAL, "CHN_F");
    const cypher = detail.cypher;
    if (!cypher) throw new Error("No route query");
    const rows = (await service.cypher(NORMAL, cypher.query, cypher.params)).rows;
    const chain = rows[0]?.chain as string[] | undefined;
    expect(chain?.[1]).toBe("CHN_C27");
    expect(tourCypherAfterText(industryPhrase("China", sectorShort.get("C27") ?? "", "C27"))).toContain(
      "which industries passed the most loss to China's construction industry? It follows the supply links in the scenario file. Top answer: China's electrical equipment makers, the same route",
    );
  });

  it("shows the knock-on two or more steps away from the Round nodes (run C3)", () => {
    expect(normal.totals.furtherLowUsd).toBeCloseTo(normal.totals.orderSplit[1] + normal.totals.orderSplit[2] + normal.totals.orderSplit[3], 0);
    expect(furtherStepsLine(normal.totals.furtherLowUsd ?? 0, normal.totals.furtherHighUsd ?? null)).toBe("Two or more steps away: USD 11.7B to 47.0B");
    // More than the direct hit at the high end only.
    expect(normal.totals.furtherHighUsd ?? 0).toBeGreaterThan(normal.totals.directHitUsd);
  });

  it("fills step 7 from the stock table and the Thin preset", () => {
    const chips = (normal.scenario.assumptions.stock ?? []).find((rule) => rule.supplier === "C26" && rule.buyer === "*");
    const option = (name: string) => chips?.options?.find((entry) => entry.name === name);
    const n = option("normal");
    const th = option("thin");
    expect(tourStockText({ year: n?.year ?? 0, days: n?.days ?? 0 }, { year: th?.year ?? 0, days: th?.days ?? 0 })).toBe(
      "Same shock, one change: chip stocks. In 2019, US buyers of the hardest-to-get chips held about 40 days of stock. In 2021, under 5 (US Commerce Department survey, 2022).",
    );
    const watch = (results: ScenarioResults) => {
      const row = hit(results, "CHN_F");
      return { lowUsd: row.lossLowUsd, highUsd: row.lossHighUsd, firstShortDay: row.firstShortDay };
    };
    expect(tourThinText({ lowUsd: thin.totals.knockOnLowUsd, highUsd: thin.totals.knockOnHighUsd }, watch(thin), watch(normal))).toBe(
      "Red means worse with thin stocks. The knock-on loss rises to USD 47.1B to 179.6B. China's construction industry runs short from day 34 instead of day 79 and loses USD 1.1B to 5.0B instead of USD 564M to 3.1B.",
    );
    // The compare header and step 7's action read the days from the two presets' chip stock rules.
    const chipDays = (results: ScenarioResults) =>
      (results.scenario.assumptions.stock ?? []).find((rule) => rule.supplier === "C26" && rule.buyer === "*")?.days ?? 0;
    expect(stockCompareHeader(chipDays(normal), chipDays(thin))).toBe("Normal (40 days) vs Thin (5 days)");
    expect(tourCompareActionText(chipDays(thin), chipDays(normal))).toBe("Click Compare to see 5 days instead of 40.");
  });
});
