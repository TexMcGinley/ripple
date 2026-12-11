// Run B2: fixes compare like for like, file names, and the agreed texts.
import { describe, expect, it } from "vitest";
import { exactRunCaps, fixRunCaps, isExactRun } from "./defaults.js";
import { nextFixName, nextFreeScenarioId, scenarioSlug } from "./format.js";
import { fixCreatesLine, fixRunLabel } from "./text.js";

describe("fix caps (F1)", () => {
  it("copies the parent's caps and treats a parent without caps as exact", () => {
    expect(fixRunCaps({ thresholdUsd: 1e6, maxSteps: null })).toEqual({ thresholdUsd: 1e6, maxSteps: null });
    expect(fixRunCaps(undefined)).toEqual({ thresholdUsd: 0, maxSteps: null });
    expect(exactRunCaps()).toEqual({ thresholdUsd: 0, maxSteps: null });
    expect(isExactRun(undefined)).toBe(true);
    expect(isExactRun({ thresholdUsd: 1e6, maxSteps: null })).toBe(false);
  });

  it("labels the run button with the expected time", () => {
    expect(fixRunLabel(true)).toBe("Run fix and compare, about 2 to 3 min");
    expect(fixRunLabel(false)).toBe("Run fix and compare, about 30 s");
  });
});

describe("next free file name (F1)", () => {
  it("gives the name the server will use", () => {
    expect(scenarioSlug("Taiwan chips, thin")).toBe("taiwan-chips-thin");
    expect(nextFreeScenarioId("taiwan-chips-40-fix-1", ["taiwan-chips-40"])).toBe("taiwan-chips-40-fix-1");
    expect(nextFreeScenarioId("taiwan-chips-40-fix-1", ["taiwan-chips-40-fix-1"])).toBe("taiwan-chips-40-fix-1-2");
  });

  it("numbers fixes of a baseline with the first free number", () => {
    expect(nextFixName("taiwan-chips-40.rl", ["taiwan-chips-40"])).toBe("taiwan-chips-40-fix-1");
    expect(nextFixName("taiwan-chips-40.rl", ["taiwan-chips-40-fix-1", "taiwan-chips-40-fix-2"])).toBe("taiwan-chips-40-fix-3");
    expect(nextFixName("taiwan-chips-40.rl", ["taiwan-chips-40-fix-2"])).toBe("taiwan-chips-40-fix-1");
    expect(fixCreatesLine("taiwan-chips-40-fix-1.rl")).toBe(
      "Running creates taiwan-chips-40-fix-1.rl. The baseline file stays unchanged.",
    );
  });
});

import {
  changeLabel,
  compareMoversSentence,
  compareWorldSentence,
  fixKindCard,
  fixNowDays,
  fixNowShare,
  fixStockSentence,
  fixSubstitutionSentence,
  fixWhoLine,
  moveShortName,
  settingFixShortName,
  tourDirectHitText,
  tourStepsText,
  tourRouteText,
  tourWatchText,
  tourHitCountText,
  tourKnockOnText,
  tourResultsText,
  tourThinText,
  tourStockText,
  tourCompareActionText,
  stockCompareHeader,
  REACHED_PER_STEP,
  TOUR_CODE,
  TOUR_TEXT,
} from "./text.js";
import { defaultAssumptions } from "./defaults.js";
import { fixBaseValues, fixSettingPatch, settingsContext } from "./settings.js";

describe("fix texts (F2)", () => {
  it("says the agreed texts", () => {
    expect(fixKindCard("stock")).toBe("More stock: buyers hold more days of the lost input.");
    expect(fixKindCard("substitution")).toBe("Other suppliers: buyers replace part of the lost input from elsewhere.");
    expect(fixKindCard("move")).toBe("Who gets supply first: move some of the remaining supply from one buyer to another.");
    expect(fixNowDays(40, 40)).toBe("Now: 40 days");
    expect(fixNowShare(0)).toBe("Now: 0%");
    expect(fixStockSentence("chips", 60, { min: 40, max: 40 })).toBe("Chip buyers hold 60 days of chips instead of 40.");
    expect(fixSubstitutionSentence("chips", 0.2)).toBe("Chip buyers replace 20% of the lost chips from other suppliers.");
    expect(fixWhoLine("chips")).toBe("Who: every industry that buys chips, at every step.");
    expect(settingFixShortName({ kind: "stock", days: 60 })).toBe("More stock: 60 days");
    expect(settingFixShortName({ kind: "substitution", share: 0.2 })).toBe("Other suppliers: 20%");
    expect(
      moveShortName({ country: "SGP", countryName: "Singapore" }, { country: "USA", countryName: "United States", sector: "C29", sectorShort: "motor vehicles" }),
    ).toBe("Singapore to US cars");
  });

  it("states the world change at both ends", () => {
    expect(compareWorldSentence(-2e9, -3e9)).toBe("The fix lowers the world loss by USD 2B at the low end and USD 3B at the high end.");
    expect(compareWorldSentence(-45e6, 6.13e9)).toBe("The fix lowers the world loss by USD 45M at the low end but raises it by USD 6.1B at the high end.");
    expect(compareWorldSentence(45e6, -6.13e9)).toBe("The fix raises the world loss by USD 45M at the low end but lowers it by USD 6.1B at the high end.");
    expect(compareWorldSentence(148e6, 1.22e9)).toBe("The fix raises the world loss by USD 148M at the low end and USD 1.2B at the high end.");
    expect(
      compareMoversSentence({ label: "Singapore electronics", deltaUsd: -1.1e9 }, { label: "China electronics", deltaUsd: 1.2e9 }),
    ).toBe("Singapore electronics loses USD 1.1B less; China electronics loses USD 1.2B more.");
    expect(changeLabel("Singapore · electronics", -1.1e9)).toBe("Singapore · electronics USD 1.1B better");
  });

  it("builds stock and substitution fixes through the settings ids", () => {
    const stock = [{ supplier: "C26", buyer: "*", days: 40, source: "s", year: 2019, placeholder: false, setBy: "default" as const }];
    const assumptions = { ...defaultAssumptions(), stock };
    const ctx = settingsContext(
      { shock: { kind: "industry", source: "TWN_C26", cut: 0.4, destinations: "all" }, assumptions },
      { assumptions },
      [
        { code: "C26", name: "Electronics", shortName: "electronics", exportNoun: "chip" },
        { code: "C29", name: "Motor vehicles", shortName: "motor vehicles", exportNoun: "motor vehicles" },
      ],
      [],
      [],
    );
    expect(fixBaseValues(ctx)).toEqual({ stockDays: { min: 40, max: 40 }, share: 0 });
    expect(fixSettingPatch(ctx, { kind: "stock", days: 60 })).toEqual({ "stock.supplier.C26": 60 });
    expect(fixSettingPatch(ctx, { kind: "substitution", share: 0.2 })).toEqual({ "substitution.C26": 0.2 });
    expect(fixSettingPatch(ctx, { kind: "move", from: "A_X", to: "B_X", amountUsd: 1 })).toBeNull();
  });
});

describe("tour texts, filled with the Taiwan preset's numbers (T1)", () => {
  // The same numbers are read from the real preset stores in server/test/tour-text.test.ts.
  it("equals the agreed texts", () => {
    expect(tourDirectHitText(41_734_176_933.7, "chips", 283, "Taiwan")).toBe(
      "Buyers abroad lose USD 41.7B of chips. They are 283 industries that buy straight from Taiwan.",
    );
    expect(tourHitCountText(4627, REACHED_PER_STEP, 563)).toBe(
      "4,627 industries are hit. The graph draws the 250 largest at each step, 563 in all, so it stays readable.",
    );
    expect(tourKnockOnText(30_233_693_315.8, 125_811_787_979.8, "chips")).toBe(
      "Other industries lose USD 30.2B to 125.8B of output. Low end (Dollar for dollar): each missing dollar of chips costs a dollar of output down the chain. High end (Line stops): a factory stops when a critical input runs out.",
    );
    expect(tourStepsText(0.6144, "Taiwan", 47_012_000_000)).toBe(
      "Most of it lands one step from Taiwan. But up to USD 47.0B lands two or more steps away.",
    );
    // Under half at the first step, the share is said: "Most" would be wrong.
    expect(tourStepsText(0.42, "Taiwan", 47_012_000_000)).toBe(
      "42% of it lands one step from Taiwan. But up to USD 47.0B lands two or more steps away.",
    );
    expect(
      tourRouteText({ lowUsd: 564_168_300, highUsd: 3_087_815_320 }, "chips", "Taiwan", { viaPhrase: "China's electrical equipment makers", share: 0.184 }),
    ).toBe(
      "China's construction industry buys no chips from Taiwan, yet loses USD 564M to 3.1B. The map shows its largest route, through China's electrical equipment makers. That route carries 18% of the loss. Many smaller routes carry the rest.",
    );
    expect(
      tourResultsText(
        [
          { countryName: "Thailand", sectorShort: "electronics" },
          { countryName: "Singapore", sectorShort: "electronics" },
          { countryName: "China", sectorShort: "electronics" },
        ],
        { countryName: "China", sectorShort: "electronics", lowUsd: 11_346_323_919.7, highUsd: 11_993_195_290.5 },
      ),
    ).toBe(
      "Electronics makers in Thailand, Singapore and China lose the largest share of their output. China's electronics makers lose the most in dollars: USD 11.3B to 12.0B.",
    );
    expect(tourWatchText(564_168_299.6, 3_087_815_319.6, 79.03, 6, 1116)).toBe(
      "China's construction industry buys no chips straight from Taiwan in our data. It is still hit: USD 564M to 3.1B, starting around day 79. At the high end, that is the 6th largest loss of 1,116 industries.",
    );
    expect(
      tourThinText(
        { lowUsd: 47_084_582_464.0, highUsd: 179_628_315_990.4 },
        { lowUsd: 1_103_497_885.1, highUsd: 5_034_189_702.3, firstShortDay: 34.29 },
        { lowUsd: 564_168_299.6, highUsd: 3_087_815_319.6, firstShortDay: 79.03 },
      ),
    ).toBe(
      "Red means worse with thin stocks. The knock-on loss rises to USD 47.1B to 179.6B. China's construction industry runs short from day 34 instead of day 79 and loses USD 1.1B to 5.0B instead of USD 564M to 3.1B.",
    );
    expect(tourStockText({ year: 2019, days: 40 }, { year: 2021, days: 5 })).toBe(
      "Same shock, one change: chip stocks. In 2019, US buyers of the hardest-to-get chips held about 40 days of stock. In 2021, under 5 (US Commerce Department survey, 2022).",
    );
    expect(tourCompareActionText(5, 40)).toBe("Click Compare to see 5 days instead of 40.");
    expect(stockCompareHeader(40, 5)).toBe("Normal (40 days) vs Thin (5 days)");
    expect(TOUR_TEXT.step6After).toBe(
      "This query just ran on the scenario's Relate file, inside the app. Each scenario is a Relate file. Open it in Neo4j Browser with relate serve --bolt and run the same query.",
    );
    expect(TOUR_TEXT.step6After).toContain(TOUR_CODE);
  });
});

import { changeCard, comparePpChangeLine, compareCountsText, compareRowChange, compareUsdChangeLine } from "./index.js";

import { suggestionName, wizardStockHint, WIZARD_TEXT as WIZ } from "./index.js";

describe("wizard polish (run B2.1, P5, P7, P8)", () => {
  it("says the agreed texts", () => {
    expect(WIZ.run).toBe("Run, about 15 s");
    expect(wizardStockHint(9, 73)).toBe("Now: 9 to 73 days, by buyer industry. Leave empty to keep.");
    expect(suggestionName("S3_X_B06", "Rest of Western Asia oil and gas extraction")).toBe("Rest of Western Asia oil and gas");
    expect(suggestionName("TWN_C26", "Taiwan electronics")).toBe("Taiwan electronics");
  });
});

describe("compare texts (run B2.1, C; run B4, C)", () => {
  it("says worse, better or about the same, with no plus or minus signs", () => {
    expect(compareUsdChangeLine(16.9e9, 53.8e9)).toBe("USD 16.9B to 53.8B worse than the baseline");
    expect(compareUsdChangeLine(-7.8e9, -29.8e9)).toBe("USD 7.8B to 29.8B better than the baseline");
    expect(compareUsdChangeLine(44.9e6, -6.1e9)).toBe("Low end USD 45M worse, high end USD 6.1B better than the baseline.");
    expect(compareUsdChangeLine(4e5, 6.1e9)).toBe("Low end about the same, high end USD 6.1B worse than the baseline.");
    expect(compareUsdChangeLine(4e5, -2e5)).toBe("About the same as the baseline");
    expect(comparePpChangeLine(0.00016, 0.00051)).toBe("0.016 to 0.051 percentage points worse than the baseline");
    expect(comparePpChangeLine(-0.00016, 0.0051)).toBe("Low end 0.016 percentage points better, high end 0.51 percentage points worse than the baseline.");
    expect(compareCountsText(3, 1449)).toBe("3 better, 1,449 worse");
    expect(compareRowChange(5.8e9)).toBe("USD 5.8B worse");
    expect(compareRowChange(-2.8e9)).toBe("USD 2.8B better");
    expect(compareRowChange(4e5)).toBe("about the same");
    expect(compareRowChange(-4e5)).toBe("about the same");
    const card = changeCard("China · electronics", { baseUsd: 11.3e9, fixUsd: 17.1e9 }, { base: "Normal", fix: "Thin" });
    expect(card.subtitle).toBe("USD 5.8B worse");
    expect(JSON.stringify(card)).not.toMatch(/[+\u2212]/);
  });
});

import { smallRippleBody, wizardDirectHitText, wizardSellsText } from "./text.js";

describe("wizard and small-ripple texts (B1)", () => {
  it("says the agreed texts", () => {
    expect(wizardSellsText(121e9)).toBe("Sells USD 121B a year to industries abroad");
    expect(wizardDirectHitText(16.7e9)).toBe("Direct hit: USD 16.7B.");
    expect(smallRippleBody("Rest of Eastern Asia electronics", 0)).toBe(
      "Rest of Eastern Asia electronics sells nothing to industries in other countries. Few industries abroad will be hit, and the graph will look sparse. That is the result, not a bug.",
    );
    expect(smallRippleBody("Japan telecoms", 45.5e6)).toBe(
      "Japan telecoms sells only USD 46M a year to industries in other countries. Few industries abroad will be hit, and the graph will look sparse. That is the result, not a bug.",
    );
  });
});
