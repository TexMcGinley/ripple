// Run B4: the agreed texts, word for word, and the new lines built from data.
import { describe, expect, it } from "vitest";
import {
  AGENT_TEXT,
  AGENT_TOOLS,
  LAYOUT_TEXT,
  agentToolCount,
  relateServeCommand,
  resultsKeyLine,
  tourCypherAfterText,
  tourResultsShareText,
  tourResultsUsdText,
} from "./index.js";

describe("run B4 texts", () => {
  it("splits step 4 into its two agreed beats (T3)", () => {
    const leaders = ["Thailand", "Singapore", "China"].map((countryName) => ({ countryName, sectorShort: "electronics" }));
    expect(tourResultsShareText(leaders)).toBe("Electronics makers in Thailand, Singapore and China lose the largest share of their output.");
    expect(tourResultsUsdText({ countryName: "China", sectorShort: "electronics", lowUsd: 11_346_323_919.7, highUsd: 11_993_195_290.5 })).toBe(
      "China's electronics makers lose the most in dollars: USD 11.3B to 12.0B.",
    );
  });

  it("says what the sort is and what the bars show (T4)", () => {
    expect(resultsKeyLine("loss")).toBe("Sorted by USD lost. Thin bar: loss by step. Main bar: share of output lost, low end to high end.");
    expect(resultsKeyLine("share")).toBe("Sorted by share of output lost. Thin bar: loss by step. Main bar: share of output lost, low end to high end.");
    expect(resultsKeyLine("hidden")).toContain("Sorted by USD lost at step 2 or later.");
    expect(resultsKeyLine("high")).toContain("Sorted by USD lost at the high end.");
  });

  it("keeps the agreed step 6 text and serves the file for the hosted Neo4j Browser (T5)", () => {
    expect(tourCypherAfterText("China's electronics makers")).toBe(
      "The query asks: which industries passed the most loss to China's construction industry? It follows the supply links in the scenario file. Top answer: China's electronics makers, the same route as the map. Each scenario is a Relate file. You can open this same file in Neo4j Browser; the command is in the Cypher tab.",
    );
    expect(relateServeCommand("stores/presets/taiwan-chips-40.rl")).toBe(
      "relate serve --database stores/presets/taiwan-chips-40.rl --bolt 7687 --read-only --auth none --ws-allow-origin https://browser.neo4j.io",
    );
  });

  it("names the layout buttons (G3) and the agent's tools (A2, A3)", () => {
    expect([LAYOUT_TEXT.left, LAYOUT_TEXT.right, LAYOUT_TEXT.drawer]).toEqual(["Toggle presets panel", "Toggle results panel", "Toggle bottom panel"]);
    expect(agentToolCount(12)).toBe("12 tools");
    expect(AGENT_TEXT.anyClient).toBe("Other MCP client");
    expect(AGENT_TEXT.buildFirst).toBe("Run npm run build once first.");
    expect(AGENT_TOOLS.test_fix.description.startsWith(
      "Use this to test a change (more stock, other suppliers, moving supply) against an existing scenario; the result can be compared with compare.",
    )).toBe(true);
    expect(AGENT_TOOLS.create_scenario.description.startsWith("Use this for a new shock. To test a change against an existing scenario, use test_fix instead.")).toBe(true);
  });

  it("uses no em dash in the new texts", () => {
    const all = [resultsKeyLine("loss"), tourCypherAfterText("x"), AGENT_TOOLS.test_fix.description, AGENT_TOOLS.create_scenario.description, ...Object.values(LAYOUT_TEXT)];
    for (const text of all) expect(text).not.toContain("—");
  });
});
