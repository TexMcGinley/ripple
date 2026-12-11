import { describe, expect, it } from "vitest";
import type { ExporterRow, HitRow } from "./types.js";
import {
  CYPHER_TEXT,
  DILUTION_LIMITATION,
  INTRO_TEXT,
  TOUR_TEXT,
  dataSourceDetail,
  furtherStepsLine,
  ordinal,
  industryPhrase,
  tourCypherAfterText,
  AGENT_TEXT,
  AGENT_TOOLS,
  AGENT_TOOL_NAMES,
  agentAnyClientCommand,
  agentBusyText,
  agentClaudeCodeCommand,
  agentCreatedText,
  agentCypherSummary,
  agentDesktopConfig,
  agentDesktopNote,
  agentExplainSummary,
  agentFindSummary,
  agentListSummary,
  agentPreviewSummary,
  agentRunningSummary,
  agentSettingsSummary,
  END_LABELS,
  NO_RIPPLE_HEADER,
  abroadLevel,
  exposureLine,
  exposureNote,
  isNoRipple,
  noRippleText,
  annualShareSentence,
  captionSentence,
  daysText,
  lostOutputLabel,
  progressSentence,
  startDaySentence,
  untracedNote,
  compareSentence,
  destinationsText,
  directHitNote,
  exportersSentence,
  fixSentence,
  highEndNote,
  hitSentence,
  lostValueSentence,
  orderSplitParts,
  shockSentence,
  summarySentence,
  hiddenUsd,
  hiddenShare,
  isHitThroughOthers,
  hiddenExposureTag,
  hiddenExposureSentence,
  HIDDEN_EXPOSURE_TEXT,
  RIPPLE_TEXT,
  rippleCounters,
  rippleNodeTitle,
  shownCounterText,
  resultsCountText,
  focusOptionText,
  focusNothingText,
  rippleShockCard,
  mapCountryCard,
  mapLegendTitle,
  mainStepShare,
  rippleNodeCard,
  runStatusLine,
  ROUTES_TEXT,
  routeLabel,
  routeStartText,
  otherRoutesText,
  upstreamNodeText,
  END_TIPS,
  TERMS,
  sectorPairLabel,
  screeningGapSentence,
  cutOffChoiceLabel,
  lastRunUntracedText,
  SUBSTITUTION_NOTE,
  SETTINGS_TEXT,
  FILE_TEXT,
  SEND_SUPPLY_REASON,
  criticalQuestionText,
  inputNoun,
  stockGroupLabel,
  exportFileLabel,
  deleteFileLabel,
} from "./text.js";
import { formatIndustryCode, formatLossPct, formatPctTick, formatUsd, formatUsdTick, formatUsdRange, splitIndustryId } from "./format.js";
import { CUT_OFF_CHOICES, checkRunCaps, defaultRunCaps } from "./defaults.js";

function hit(p: Partial<HitRow>): HitRow {
  return {
    industryId: "A1_X", name: "parts", country: "AAA", countryName: "Aland", sector: "X",
    outputUsd: 1e11, lossLowUsd: 1e9, lossHighUsd: 2e9, lossLowPct: 0.01, lossHighPct: 0.02,
    orderUsd: [1e9, 0, 0, 0], mainOrder: 1, direct: true, highReason: null, ...p,
  };
}

describe("format", () => {
  it("formats USD in B and M", () => {
    expect(formatUsd(85e9)).toBe("USD 85B");
    expect(formatUsd(48.24e9)).toBe("USD 48.2B");
    expect(formatUsd(152.4e9)).toBe("USD 152.4B");
    expect(formatUsd(1_250.4e9)).toBe("USD 1,250B");
    expect(formatUsd(12.94e6)).toBe("USD 13M");
    expect(formatUsdRange(11.346e9, 11.993e9)).toBe("USD 11.3B to 12.0B");
    expect(formatUsdRange(30.23e9, 125.81e9)).toBe("USD 30.2B to 125.8B");
    expect(formatUsd(377.2e6)).toBe("USD 377M");
    expect(formatUsd(4.25e6)).toBe("USD 4.3M");
    expect(formatUsdRange(152e9, 390e9)).toBe("USD 152B to 390B");
  });
  it("formats small USD in thousands, never as a fraction of a million", () => {
    expect(formatUsd(70e3)).toBe("USD 70K");
    expect(formatUsd(4.5e6)).toBe("USD 4.5M");
    expect(formatUsd(994e3)).toBe("USD 994K");
    expect(formatUsd(999.6e3)).toBe("USD 1M");
    expect(formatUsd(999.8e6)).toBe("USD 1B");
    expect(formatUsd(10e3)).toBe("USD 10K");
    expect(formatUsd(9_999)).toBe("under USD 10K");
    expect(formatUsd(12)).toBe("under USD 10K");
    expect(formatUsd(0)).toBe("USD 0");
    expect(formatUsdRange(70e3, 210e3)).toBe("USD 70K to 210K");
    expect(formatUsdRange(5e3, 50e3)).toBe("under USD 10K to 50K");
    expect(formatUsdRange(400e3, 2.4e6)).toBe("USD 400K to 2.4M");
    for (const usd of [1, 500, 7e3, 7e4, 7e5, 9.94e5]) expect(formatUsd(usd)).not.toMatch(/0\.\d+M/);
  });
  it("formats loss shares", () => {
    expect(formatLossPct(0.017)).toBe("\u22121.7%");
    expect(formatLossPct(0.0004)).toBe("\u22120.04%");
    // Just under 0.1% and 10%: one format with the rest of the app.
    expect(formatLossPct(0.000999)).toBe("−0.1%");
    expect(formatLossPct(0.0995)).toBe("−10%");
    expect(formatLossPct(0.00094)).toBe("−0.09%");
  });
  it("splits ids with underscores", () => {
    expect(splitIndustryId("A2_X_C26")).toEqual({ country: "A2_X", sector: "C26" });
    expect(splitIndustryId("DEU_J62_63")).toEqual({ country: "DEU", sector: "J62_63" });
    expect(formatIndustryCode("TWN_C26")).toBe("TWN C26");
  });
});

describe("sentences", () => {
  it("shock sentence", () => {
    expect(shockSentence("Taiwan", "chip", 0.4, "all")).toBe("Taiwan cuts chip exports by 40% to all countries");
    expect(shockSentence("Aland", "parts", 0.81, ["B", "C", "D"])).toBe("Aland cuts parts exports by 81% to 3 countries");
    expect(destinationsText(["B", "C"])).toBe("B and C");
  });
  it("direct hit note and lost value", () => {
    expect(directHitNote("Taiwan", "chip", 0.4, true)).toBe("40% of Taiwan's chip exports");
    expect(lostValueSentence(53.2e9)).toBe("This cut removes USD 53.2B of exports.");
    expect(lostValueSentence(13.1e9, 90)).toBe("This cut removes USD 13.1B of exports over 90 days.");
  });
  it("summary picks largest shares then largest hit outside the shocked sector", () => {
    const hits = [
      hit({ countryName: "Bland", lossLowPct: 0.025, lossLowUsd: 6e9 }),
      hit({ countryName: "Cland", lossLowPct: 0.022, lossLowUsd: 5e9 }),
      hit({ countryName: "Dland", lossLowPct: 0.017, lossLowUsd: 48e9 }),
      hit({ countryName: "Dland", name: "cars", sector: "Y", lossLowPct: 0.004, lossHighPct: 0.026, lossLowUsd: 9e9, orderUsd: [2e9, 7e9, 0, 0], mainOrder: 2 }),
    ];
    expect(summarySentence(hits, "X")).toBe(
      "Parts in Bland (\u22122.5%), Cland (\u22122.2%) and Dland (\u22121.7%) lose the largest share of output. " +
        "Outside parts, the largest hit is Dland cars: \u22120.4% to \u22122.6%, mostly at the second step.",
    );
    expect(summarySentence([], "X")).toBe("No industry loses output under this scenario.");
  });
  it("summary falls back to the largest USD losses when no industry is big enough", () => {
    // Ukraine oil and gas, cut 93%: no hit has USD 10B of output, yet the list shows losses.
    const hits = [
      hit({ countryName: "Belarus", name: "refined petroleum", sector: "C19", outputUsd: 8e9, lossLowUsd: 4.5e6, lossHighUsd: 9e6, lossLowPct: 0.0006, lossHighPct: 0.0012, mainOrder: 1 }),
      hit({ countryName: "Moldova", name: "electricity", sector: "D", outputUsd: 1e9, lossLowUsd: 70e3, lossHighUsd: 210e3, lossLowPct: 0.0001, lossHighPct: 0.0002 }),
    ];
    const text = summarySentence(hits, "B06");
    expect(text).toBe(
      "Belarus refined petroleum (USD 4.5M) and Moldova electricity (USD 70K) lose the most output. " +
        "Outside the shocked industry, the largest hit is Belarus refined petroleum: −0.06% to −0.1%, mostly at the first step.",
    );
    expect(text).not.toContain("No industry loses output");
    expect(summarySentence([hit({ lossLowUsd: 0, lossHighUsd: 0 })], "X")).toBe("No industry loses output under this scenario.");
  });
  it("never says most of the loss arrives at a step that holds under half of it", () => {
    // Taiwan preset: 34 rows tagged "hit through others" (at least 50% at step 2 or later) had main step 1.
    const spread = hit({ orderUsd: [4e8, 3e8, 2e8, 1e8], mainOrder: 1 });
    expect(isHitThroughOthers(spread)).toBe(true);
    expect(mainStepShare(spread)).toBeCloseTo(0.4, 9);
    expect(hitSentence(spread, 7, null, null)).toBe(
      "Aland parts loses USD 1B to 2B of output (−1% to −2%), rank 7 by low-end loss. The largest part arrives at the first step.",
    );
    expect(hitSentence(spread, 7, null, null)).not.toContain("Most of it");
    const outside = hit({ countryName: "Dland", name: "cars", sector: "Y", lossLowPct: 0.004, lossHighPct: 0.026, lossLowUsd: 9e9, orderUsd: [4e8, 3e8, 2e8, 1e8], mainOrder: 1 });
    expect(summarySentence([hit({}), outside], "X")).toContain("Dland cars: −0.4% to −2.6%, the largest part at the first step.");
    expect(summarySentence([hit({}), { ...outside, orderUsd: [6e8, 2e8, 1e8, 1e8] }], "X")).toContain("mostly at the first step.");
  });
  it("results header says the count is at the high end, since rows show the low end", () => {
    expect(resultsCountText(1116, 4627)).toContain("over USD 1M at the high end");
  });
  it("hit sentence", () => {
    expect(hitSentence(hit({ orderUsd: [0, 1e9, 0, 0], mainOrder: 2 }), 3, "via Bland parts", 0.234)).toBe(
      "Aland parts loses USD 1B to 2B of output (\u22121% to \u22122%), rank 3 by low-end loss. Most of it arrives at the second step. " +
        "The largest supply path, via Bland parts, carries 23% of it.",
    );
  });
  it("high end note", () => {
    expect(highEndNote(hit({ lossHighUsd: 1e9 }))).toBe("same: no critical input is cut for this industry");
    expect(highEndNote(hit({ highReason: "electronics are a critical input" }))).toBe(
      "High end because electronics are a critical input: output falls with the share of that input lost, once stocks run out and with no replacement.",
    );
  });
  it("caption and order split", () => {
    expect(captionSentence(18, 0.452)).toBe(
      "Shown: 18 supply paths, carrying 45% of the effect (low end). Every hit is in the results list. Click a node to open its paths.",
    );
    expect(orderSplitParts([58, 15, 8, 19]).map((p) => p.label)).toEqual(["1st step", "2nd step", "3rd step", "later steps"]);
  });
  it("fix and compare", () => {
    expect(fixSentence("Aland parts", "Bland cars", 120e6)).toBe("Move USD 120M of supply from Aland parts to Bland cars.");
    expect(compareSentence(-3e8, "Bland cars", -5e8, "Aland parts", 2e8)).toBe(
      "The fix lowers the world loss by USD 300M (low end). Bland cars loses USD 500M less and Aland parts loses USD 200M more.",
    );
    expect(compareSentence(1e5, null, 0, null, 0)).toBe("The fix leaves the world loss about the same (low end).");
  });
  it("exporters", () => {
    const rows: ExporterRow[] = [
      { iso3: "AAA", name: "Aland", valueUsd: 3e9, worldShare: 0.6, shocked: true },
      { iso3: "BBB", name: "Bland", valueUsd: 0.4e9, worldShare: 0.08, shocked: false },
      { iso3: "CCC", name: "Cland", valueUsd: 0.2e9, worldShare: 0.04, shocked: false },
    ];
    expect(exportersSentence(rows, "magnets", 2024)).toBe(
      "In 2024, the next 2 exporters of magnets shipped USD 600M together, 0.2 times Aland's USD 3B. The largest, Bland, shipped USD 400M.",
    );
  });
  it("time model labels", () => {
    expect(lostOutputLabel(90)).toBe("Lost output during the 90-day shock");
    expect(daysText(1)).toBe("1 day");
    expect(startDaySentence(10.2, 35.4, 54.6)).toBe("First shortages around day 10. Most of the loss lands from about day 35.");
    expect(startDaySentence(5, 5.2, 85)).toBe("First shortages around day 5. Most of the loss lands from then on.");
    expect(startDaySentence(0, 0, 0)).toBe("Stock covers the whole shock: no shortage.");
    expect(untracedNote(1.7e9, 1e6)).toBe("USD 1.7B below the USD 1M cut-off was not traced further.");
    expect(untracedNote(1.7e9, 0)).toBeNull();
    expect(progressSentence(3, 4216, 12.5e9)).toBe("Round 3: 4,216 industries hit, USD 12.5B lost so far (low end).");
    expect(progressSentence(0, 0, 0)).toBe("Copying the base store and cutting the first supply links.");
    expect(END_LABELS.low).toBe("Dollar for dollar");
    expect(END_LABELS.high).toBe("Line stops");
    expect(END_TIPS.low).toContain("No multiplying effect");
    expect(screeningGapSentence("chips", 1, 5)).toBe(
      "Chips pass only 1 of 5 EU screening tests, yet the ripple shows large knock-on losses: screening alone misses this.",
    );
    expect(sectorPairLabel("electronics", "electrical equipment")).toBe("electronics → electrical equipment");
    expect(JSON.stringify(TERMS)).not.toMatch(/2014|proportional bound|bottleneck bound|donor|receiver/);
    expect(annualShareSentence(0.004)).toBe("−0.4% of a full year's output (low end).");
  });
});

describe("ripple text", () => {
  it("builds counters, hiding untraced when nothing was cut off", () => {
    // Mid replay: the ring and the drawn count, with the same M as at the end; no money sum.
    expect(rippleCounters(3, 7, 412, 4627, 30.2e9, 0)).toEqual([
      { label: "Ring", value: "3 of 7" },
      { label: "Showing", value: "412 of 4,627 industries hit" },
    ]);
    // Frame 0 shows the shock and the empty rings, without counters.
    expect(rippleCounters(0, 7, 0, 4627, 30.2e9, 0)).toEqual([]);
    // The last frame adds the knock-on total from the run's totals.
    expect(rippleCounters(7, 7, 563, 4627, 30.23e9, 7.08e8)).toEqual([
      { label: "Ring", value: "7 of 7" },
      { label: "Showing", value: "563 of 4,627 industries hit" },
      { label: "Knock-on (low end)", value: "USD 30.2B" },
      { label: "Not traced further", value: "USD 708M" },
    ]);
    // A live run has no ring count yet.
    expect(rippleCounters(0, 0, 5, 10, null, 0)).toEqual([{ label: "Showing", value: "5 of 10 industries hit" }]);
  });

  it("names the node and the link it came through", () => {
    expect(rippleNodeTitle("China · electronics", 7.43e8, 2, 3, "Viet Nam · electronics")).toBe(
      "China · electronics: USD 743M lost (low end). 2 links from the shock, main supplier Viet Nam · electronics. First hit at step 3.",
    );
    expect(rippleNodeTitle("Korea · electronics", 2e8, 1, 1, null)).toBe(
      "Korea · electronics: USD 200M lost (low end). 1 link from the shock. First hit at step 1.",
    );
  });

  it("writes the run status line", () => {
    expect(runStatusLine("Running the scenario", 0, 1234)).toBe("Running the scenario · 1.2 s");
    expect(runStatusLine("Running the scenario", 4, 9876)).toBe("Running the scenario · step 4 · 9.9 s");
    expect(RIPPLE_TEXT.legend).not.toMatch(/\u2014/);
  });
});

describe("routes text", () => {
  it("writes route chains, start days and the other share", () => {
    expect(routeLabel([
      { countryName: "Taiwan", name: "electronics" },
      { countryName: "China", name: "electronics" },
      { countryName: "Germany", name: "motor vehicles" },
    ])).toBe("Taiwan electronics \u2192 China electronics \u2192 Germany motor vehicles");
    expect(routeStartText(12.4)).toBe("from day 12");
    expect(routeStartText(null)).toBe("");
    expect(otherRoutesText(0.29)).toBe("Other routes: 29%");
  });

  it("writes trace-upstream nodes", () => {
    expect(upstreamNodeText(1.2e8, 9, false)).toBe("USD 120M \u00B7 short from day 9");
    expect(upstreamNodeText(5e9, 0, true)).toBe("USD 5B \u00B7 the shock");
    expect(ROUTES_TEXT.otherTip).not.toMatch(/\u2014/);
  });
});

describe("run caps (Advanced)", () => {
  it("defaults to a USD 1M cut-off and no step cap", () => {
    expect(defaultRunCaps()).toEqual({ thresholdUsd: 1e6, maxSteps: null });
    expect(checkRunCaps(undefined)).toEqual({ ok: true, caps: { thresholdUsd: 1e6, maxSteps: null } });
  });

  it("accepts only the offered choices", () => {
    expect(checkRunCaps({ thresholdUsd: 0, maxSteps: 3 })).toEqual({ ok: true, caps: { thresholdUsd: 0, maxSteps: 3 } });
    expect(checkRunCaps({ thresholdUsd: 1e7, maxSteps: null }).ok).toBe(true);
    expect(checkRunCaps({ thresholdUsd: 5e5 }).ok).toBe(false);
    expect(checkRunCaps({ thresholdUsd: 1e6, maxSteps: 2 }).ok).toBe(false);
    expect(checkRunCaps({ thresholdUsd: 1e6, maxSteps: 31 }).ok).toBe(false);
    expect(checkRunCaps({ thresholdUsd: 1e6, maxSteps: 4.5 }).ok).toBe(false);
    expect(CUT_OFF_CHOICES).toEqual([0, 1e5, 1e6, 1e7]);
  });
});

describe("advanced text", () => {
  it("labels the cut-off choices and the untraced amount", () => {
    expect([0, 1e5, 1e6, 1e7].map(cutOffChoiceLabel)).toEqual(["USD 0 (exact)", "USD 100K", "USD 1M (default)", "USD 10M"]);
    expect(lastRunUntracedText(7.08e8, 1e6)).toBe("Last run: USD 708M below the USD 1M cut-off was not traced further.");
    expect(lastRunUntracedText(0, 1e6)).toBe("Last run: nothing fell below the cut-off.");
    expect(lastRunUntracedText(0, 0)).toBe("The last run was exact: nothing was cut off.");
  });

describe("hidden exposure", () => {
  const hid = (name: string, countryName: string, orderUsd: [number, number, number, number]) =>
    hit({ name, countryName, orderUsd, lossLowUsd: orderUsd.reduce((a, b) => a + b, 0) });
  it("splits the low end by step", () => {
    const row = hid("cars", "Bland", [5e6, 60e6, 30e6, 5e6]);
    expect(hiddenUsd(row)).toBe(95e6);
    expect(hiddenShare(row)).toBeCloseTo(0.95);
    expect(isHitThroughOthers(row)).toBe(true);
    expect(isHitThroughOthers(hid("x", "A", [50, 30, 20, 0]))).toBe(true);
    expect(isHitThroughOthers(hid("x", "A", [51, 30, 19, 0]))).toBe(false);
    expect(hiddenShare(hid("x", "A", [0, 0, 0, 0]))).toBe(0);
  });
  it("tag and tip", () => {
    expect(hiddenExposureTag(0.95)).toBe("hit through others: 95%");
    expect(HIDDEN_EXPOSURE_TEXT.tip).toContain("Trade screening only sees direct buyers");
  });
  it("sentence for none, one and several", () => {
    const direct = hid("parts", "Aland", [9e9, 1e9, 0, 0]);
    expect(hiddenExposureSentence([direct])).toBe("No industry is mostly hit through others.");
    expect(hiddenExposureSentence([])).toBe("No industry is mostly hit through others.");
    const one = hid("cars", "Bland", [1e9, 4e9, 0, 0]);
    expect(hiddenExposureSentence([direct, one])).toBe(
      "Trade screening misses one industry that is mostly hit through others: Bland cars (USD 4B of USD 5B arrives at step 2 or later).",
    );
    const a = hid("cars", "Bland", [1e9, 4e9, 0, 0]);
    const b = hid("toys", "Cland", [0, 3e9, 1e9, 0]);
    const c = hid("food", "Dland", [0, 2e9, 0, 0]);
    const d = hid("tools", "Eland", [0, 1e9, 0, 0]);
    expect(hiddenExposureSentence([d, c, a, b])).toBe(
      "Trade screening misses the largest hidden exposures: Bland cars (USD 4B of USD 5B arrives at step 2 or later), Cland toys (USD 4B of USD 4B arrives at step 2 or later) and Dland food (USD 2B of USD 2B arrives at step 2 or later).",
    );
  });
});
});

describe("rebuilt ripple graph text", () => {
  it("says how many industries are drawn of all that were hit", () => {
    expect(shownCounterText(412, 4627)).toBe("Showing 412 of 4,627 industries hit");
    expect(shownCounterText(40, 10)).toBe("Showing 40 of 40 industries hit");
    expect(resultsCountText(1116, 4627)).toBe("1,116 over USD 1M at the high end, of 4,627 hit");
  });

  it("writes the country focus options and the empty line", () => {
    expect(focusOptionText("China", 4.2e9, 3.1e10)).toBe("China: USD 4.2B to 31.0B");
    expect(focusOptionText("Aland", 5e6, 0)).toBe("Aland: USD 5M");
    expect(focusNothingText("Aland", 0)).toBe("No industry in Aland loses more than USD 1M at the high end, so none is drawn.");
  });

  it("builds the shock's hover card", () => {
    expect(rippleShockCard("electronics", "Taiwan", 0.4, 41.73e9)).toEqual({
      title: "Taiwan · electronics",
      subtitle: "The shocked industry",
      rows: [
        { label: "Cut", value: "40%" },
        { label: "Direct hit", value: "USD 41.7B" },
      ],
      note: null,
    });
  });

  it("builds the hover card rows", () => {
    const card = rippleNodeCard({
      label: "parts",
      countryName: "Aland",
      lossLowUsd: 1.2e9,
      lossHighUsd: 2.4e9,
      lossLowPct: 0.1,
      lossHighPct: 0.2,
      links: 3,
      step: 2,
      firstShortDay: 9,
      added: false,
    });
    expect(card.title).toBe("Aland · parts");
    expect(card.rows).toEqual([
      { label: "Loss (low to high)", value: "USD 1.2B to 2.4B" },
      { label: "Share of own output", value: "\u221210% to −20%" },
      { label: "Links from the shock", value: "3" },
      { label: "First hit at step", value: "2" },
      { label: "First short day", value: "day 9" },
    ]);
    expect(card.note).toBeNull();
    const added = rippleNodeCard({ label: "x", countryName: "Bland", lossLowUsd: 1, lossHighUsd: 2, links: 1, step: 4, stepOrLater: true, added: true });
    expect(added.note).toBe(RIPPLE_TEXT.added);
    expect(added.rows.find((row) => row.label === "First hit at step")?.value).toBe("4 or later");
    const forCountry = rippleNodeCard({ label: "x", countryName: "Bland", lossLowUsd: 1, lossHighUsd: 2, links: 2, step: 2, added: true, addedForCountry: true });
    expect(forCountry.note).toBe(RIPPLE_TEXT.addedForCountry);
    const lowOnly = rippleNodeCard({ label: "x", countryName: "Bland", lossLowUsd: 5e6, lossHighUsd: 0, links: 1, step: 1, added: true });
    expect(lowOnly.rows[0]?.value).toBe("USD 5M");
    expect(added.rows.some((row) => row.label === "First short day" && row.value === "not available")).toBe(true);
  });

  it("tells the legend what a line means", () => {
    expect(RIPPLE_TEXT.legendTip).toContain("main supplier");
    // Two plain sentences: rings grow in the replay, the effect bar and cards give the time.
    expect(RIPPLE_TEXT.legend).toBe(`${RIPPLE_TEXT.rings} ${RIPPLE_TEXT.steps}`);
    expect(RIPPLE_TEXT.caption.startsWith(RIPPLE_TEXT.legend)).toBe(true);
    expect(RIPPLE_TEXT.line).not.toMatch(/\u2014/);
  });
});

describe("settings panel and file text", () => {
  it("says what the substitution note needs to say, without a dash", () => {
    expect(SUBSTITUTION_NOTE).toContain("2011 Japan earthquake");
    expect(SUBSTITUTION_NOTE).toContain("close to zero");
    expect(SUBSTITUTION_NOTE).not.toMatch(/—/);
  });

  it("asks the critical question and names C26 inputs chips", () => {
    expect(criticalQuestionText("chips")).toBe("Which industries stop without chips?");
    expect(inputNoun("C26", "electronics")).toBe("chips");
    expect(inputNoun("C29", "motor vehicles")).toBe("motor vehicles");
  });

  it("labels the goods-into-services stock rule", () => {
    expect(stockGroupLabel("goods", "services")).toBe("Goods into service and utility buyers");
    expect(stockGroupLabel("a", "b")).toBe("Days of stock: a into b");
  });

  it("builds file labels and keeps every string free of em dashes", () => {
    expect(exportFileLabel("x.rl")).toBe("Export x.rl");
    expect(deleteFileLabel("x.rl")).toBe("Delete x.rl");
    const all = JSON.stringify([SETTINGS_TEXT, FILE_TEXT, SEND_SUPPLY_REASON]);
    expect(all).not.toMatch(/—/);
  });
});

describe("map text (run B1.6)", () => {
  it("writes legend ticks without exponents", () => {
    expect(formatPctTick(0.01)).toBe("1%");
    expect(formatPctTick(0.001)).toBe("0.1%");
    expect(formatPctTick(0.00001)).toBe("0.001%");
    expect(formatPctTick(1e-8)).toBe("0.000001%");
    expect(formatPctTick(0)).toBe("0");
    expect(formatPctTick(0.1)).toBe("10%");
    expect([0, 1e3, 1e4, 1e5, 1e6, 1e7, 1e9, 1e11].map(formatUsdTick)).toEqual(["0", "1K", "10K", "100K", "1M", "10M", "1B", "100B"]);
  });

  it("builds the country card and the legend title", () => {
    const card = mapCountryCard("China", { lowUsd: 20.2e9, highUsd: 77.3e9, lowPct: 0.00086, highPct: 0.0033 }, [
      { name: "electronics", lossLowUsd: 11.35e9 },
      { name: "electrical equipment", lossLowUsd: 1.22e9 },
      { name: "machinery", lossLowUsd: 1.15e9 },
    ]);
    expect(card.title).toBe("China");
    expect(card.rows).toEqual([
      { label: "Loss (low to high)", value: "USD 20.2B to 77.3B" },
      { label: "Share of output", value: "\u22120.09% to \u22120.3%" },
    ]);
    expect(card.list?.rows.map((row) => `${row.label} ${row.value}`)).toEqual(["electronics USD 11.3B", "electrical equipment USD 1.2B", "machinery USD 1.1B"]);
    expect(mapCountryCard("Aland", { lowUsd: 70e3, highUsd: 70e3, lowPct: 0, highPct: 0 }, []).list).toBeUndefined();
    expect(mapLegendTitle("share", "low")).toBe("Share of output lost, low end");
    expect(mapLegendTitle("usd", "high")).toBe("USD lost, high end");
  });
});

describe("shocks that barely trade abroad (run B1.7, S1)", () => {
  const none = { kind: "industry" as const, outputUsd: 0.9e9, abroadUsd: 0 };
  const little = { kind: "industry" as const, outputUsd: 2.4e9, abroadUsd: 42e6 };
  const enough = { kind: "industry" as const, outputUsd: 160e9, abroadUsd: 61e9 };

  it("sorts sales abroad into none, little and enough at USD 100M", () => {
    expect(abroadLevel(0)).toBe("none");
    expect(abroadLevel(99.9e6)).toBe("little");
    expect(abroadLevel(100e6)).toBe("enough");
  });

  it("writes the settings line and note", () => {
    expect(exposureLine(none)).toBe("Sells nothing to industries abroad. The direct hit also counts households and governments abroad.");
    expect(exposureLine(enough)).toBe("Sells USD 61B a year to industries abroad. The direct hit also counts households and governments abroad.");
    // Japan telecoms (run B2, X1): sells USD 45.5M to industries abroad, direct hit USD 702M.
    expect(exposureLine({ kind: "industry", outputUsd: 169e9, abroadUsd: 45.5e6 })).toBe(
      "Sells USD 46M a year to industries abroad. The direct hit also counts households and governments abroad.",
    );
    expect(exposureNote(none)).toBe("A cut to its exports passes nothing on to industries abroad.");
    expect(exposureNote(little)).toBe("This industry sells little abroad in the data, so the ripple will be small.");
    expect(exposureNote(enough)).toBeNull();
    const product = { kind: "product" as const, outputUsd: null, abroadUsd: 1.2e9 };
    expect(exposureLine(product, "rare earth magnets")).toBe("Exports USD 1.2B a year of rare earth magnets to other countries.");
    expect(exposureNote(product)).toBeNull();
    expect(exposureNote({ ...product, abroadUsd: 5e6 })).toBe("This product sells little abroad in the data, so the ripple will be small.");
  });

  it("explains a run that stops at the shock", () => {
    expect(noRippleText("Rest of Eastern Asia electronics", none)).toBe(
      "The ripple stops at the shock. Rest of Eastern Asia electronics sells nothing to industries abroad in the data.",
    );
    expect(noRippleText("Aland parts", little)).toBe(
      "The ripple stops at the shock. Aland parts sells very little to industries abroad in the data.",
    );
    expect(noRippleText("Aland parts", enough)).toBe("The ripple stops at the shock. No buyer abroad runs short during the shock.");
    expect(noRippleText("Aland parts", null)).toBe("The ripple stops at the shock. No buyer runs short during the shock.");
    expect(NO_RIPPLE_HEADER).toBe("No industry hit beyond the shock");
  });

  it("calls a run empty only when no industry beyond the shock has a loss", () => {
    const empty = { knockOnLowUsd: 0, knockOnHighUsd: 0, hitIndustries: 0, industriesHitAny: 0 };
    expect(isNoRipple(empty)).toBe(true);
    expect(isNoRipple({ ...empty, industriesHitAny: 3, knockOnLowUsd: 2e5, knockOnHighUsd: 4e5 })).toBe(false);
    expect(isNoRipple({ ...empty, knockOnHighUsd: 1e3 })).toBe(false);
  });
});

describe("agent texts (run B3)", () => {
  it("keeps the agreed texts word for word", () => {
    expect(AGENT_TEXT.intro).toBe("Use Ripple from your own AI agent. Ripple computes every number; the agent asks and explains. No API key needed.");
    expect(AGENT_TEXT.empty).toBe("No agent calls yet. Connect an agent, or run npm run agent:demo to see it work.");
    expect(AGENT_TEXT.notRunning).toBe("Ripple is not running. Start it with npm start, then try again.");
    expect(AGENT_TEXT.busy).toBe("A run is already going. Try again when it ends.");
    expect(AGENT_TEXT.cypherReadOnly).toBe("Ripple's agent tools are read-only for Cypher.");
    expect(AGENT_TEXT.prompts).toEqual([
      "In Ripple, how does a 40% cut in Taiwan's chip exports reach China's construction industry? Show the route.",
      "Create a Ripple scenario where Germany stops all pharmaceutical exports for 90 days. Who is hit hardest?",
      "On Ripple's Taiwan scenario, test 60 days of chip stock and compare it with the baseline.",
    ]);
    expect(agentCreatedText("Germany pharmaceuticals, 90 days")).toBe("Agent created Germany pharmaceuticals, 90 days.");
  });

  it("gives the busy message with the time left", () => {
    expect(agentBusyText(42.4)).toBe("A run is already going. Try again when it ends. About 42 s left.");
    expect(agentBusyText(150)).toBe("A run is already going. Try again when it ends. About 3 min left.");
    expect(agentBusyText(-5)).toBe("A run is already going. Try again when it ends. It should end any moment.");
  });

  it("fills the connect commands with the quoted repo path, and the address only when it is not the default", () => {
    const repo = "C:\\Users\\me\\ripple app";
    const def = "http://localhost:4400";
    expect(agentClaudeCodeCommand("/home/me/ripple", def, def)).toBe('claude mcp add ripple -- npm run mcp --silent --prefix "/home/me/ripple"');
    expect(agentClaudeCodeCommand(repo, def, def)).toBe('claude mcp add ripple -- npm run mcp --silent --prefix "C:\\Users\\me\\ripple app"');
    expect(agentDesktopNote("win32")).toBe("Add this to %APPDATA%\\Claude\\claude_desktop_config.json, then quit and restart Claude Desktop.");
    expect(agentDesktopNote("darwin")).toContain("~/Library/Application Support/Claude/claude_desktop_config.json");
    expect(agentClaudeCodeCommand("/r", "http://localhost:4420", def)).toBe(
      'claude mcp add --env RIPPLE_URL=http://localhost:4420 --transport stdio ripple -- npm run mcp --silent --prefix "/r"',
    );
    expect(JSON.parse(agentDesktopConfig("C:\\Program Files\\nodejs\\node.exe", `${repo}\\mcp\\dist\\index.js`, def, def))).toEqual({
      mcpServers: { ripple: { command: "C:\\Program Files\\nodejs\\node.exe", args: [`${repo}\\mcp\\dist\\index.js`] } },
    });
    expect(JSON.parse(agentDesktopConfig("/usr/bin/node", "/r/mcp/dist/index.js", "http://localhost:4420", def)).mcpServers.ripple.env).toEqual({ RIPPLE_URL: "http://localhost:4420" });
    expect(agentAnyClientCommand("/r", def, def)).toBe('npm run mcp --silent --prefix "/r"');
  });

  it("has a line and a description for every tool, with no em dash", () => {
    for (const name of AGENT_TOOL_NAMES) {
      expect(AGENT_TOOLS[name].line.endsWith(".")).toBe(true);
      expect(AGENT_TOOLS[name].description).not.toContain("\u2014");
    }
  });

  it("builds the tool summaries from the numbers", () => {
    expect(agentListSummary({ preset: 1, comparison: 1, user: 2, fix: 1 })).toBe("5 scenarios: 1 preset, 1 comparison preset, 2 made in the app and 1 fix.");
    expect(agentFindSummary("cars", 0, null)).toBe('No industry matches "cars".');
    expect(agentExplainSummary("Germany motor vehicles", 1.6e9, 4.6e9, 63.6, { label: "Taiwan electronics \u2192 Germany motor vehicles", share: 0.38 })).toBe(
      "Germany motor vehicles loses USD 1.6B to 4.6B, short from day 64. Main route: Taiwan electronics \u2192 Germany motor vehicles (38%).",
    );
    expect(agentSettingsSummary(1)).toBe("1 setting applies. Change them with preview_settings, then create_scenario.");
    expect(agentPreviewSummary([])).toBe("The patch changes nothing.");
    expect(agentRunningSummary(4, 20)).toBe("Still running: round 4. About 20 s left. Call get_run with this runId.");
    expect(agentCypherSummary(12, 12, 45.2)).toBe("12 rows in 45 ms.");
  });
});

describe("tour fixes (run B3)", () => {
  it("keeps the agreed step 3 and step 6 texts word for word, with the top answer filled in", () => {
    expect(TOUR_TEXT.step3Learn).toBe("Every number links to how it is made. Open How it's calculated after the tour.");
    expect(tourCypherAfterText(industryPhrase("China", "electronics", "C26"))).toBe(
      "The query asks: which industries passed the most loss to China's construction industry? It follows the supply links in the scenario file. Top answer: China's electronics makers, the same route as the map. Each scenario is a Relate file. You can open this same file in Neo4j Browser; the command is in the Cypher tab.",
    );
    expect(CYPHER_TEXT.describeUpstream).toBe("Which industries passed the most loss to this industry? Follows SUPPLIES and SHOCK_LINK links in the scenario file.");
  });

  it("names factory sectors as makers and other sectors as an industry", () => {
    expect(industryPhrase("Viet Nam", "electronics", "C26")).toBe("Viet Nam's electronics makers");
    expect(industryPhrase("China", "construction", "F")).toBe("China's construction industry");
  });
});

describe("run C3 texts", () => {
  it("names the knock-on two or more steps away", () => {
    expect(furtherStepsLine(11_658_227_108.7, 47_037_566_405.0)).toBe("Two or more steps away: USD 11.7B to 47.0B");
    expect(furtherStepsLine(2_000_000, null)).toBe("Two or more steps away: USD 2M");
  });
  it("writes ordinals", () => {
    expect([1, 2, 3, 4, 6, 11, 12, 13, 21, 22, 101, 111].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "6th", "11th", "12th", "13th", "21st", "22nd", "101st", "111th"]);
  });
  it("capitalizes the data year in a source row", () => {
    expect(dataSourceDetail("2026", 2024, "OECD. (2026)")).toBe("2026 edition. Year 2024. OECD. (2026)");
    expect(dataSourceDetail(undefined, undefined, "United Nations Statistics Division")).toBe("United Nations Statistics Division");
  });
  it("leads the intro to China construction and keeps the other lines", () => {
    expect(INTRO_TEXT.lines[0]).toBe("In 2021, missing chips wiped out more than 9.5 million vehicles of planned production.");
    expect(INTRO_TEXT.lines[3]).toBe(
      "Start with a 40% cut in Taiwan's chip exports and follow it to China's construction industry: it buys no chips from Taiwan, yet loses up to USD 3.1B.",
    );
    expect(JSON.stringify([INTRO_TEXT, DILUTION_LIMITATION, TOUR_TEXT])).not.toMatch(/\u2014|German/);
  });
});
