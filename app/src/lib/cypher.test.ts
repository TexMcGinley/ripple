import { describe, expect, it } from "vitest";
import { formatCypherCell, formatCypherForDisplay } from "./cypher";

describe("formatCypherForDisplay", () => {
  const query =
    "MATCH p = (s:Industry {id: $source})-[f:SHOCK_LINK]->(a:Industry)-[r:SUPPLIES*0..2]->(t:Industry {id: $target}) WHERE all(x IN r WHERE x.display) WITH p, f.lost_low_usd * reduce(v = 1.0, x IN r | v * x.alloc_share) AS usd RETURN [n IN nodes(p) | n.id] AS path, round(100 * usd / $total_effect) AS share_pct ORDER BY usd DESC LIMIT 5";

  it("breaks before the main clauses", () => {
    const shown = formatCypherForDisplay(query);
    expect(shown.startsWith("MATCH p =")).toBe(true);
    expect(shown).toContain("\nWHERE all(");
    expect(shown).toContain("\nWITH p,");
    expect(shown).toContain("\nRETURN [n IN");
    expect(shown).toContain("\nORDER BY usd");
    expect(shown.split("\n")).toHaveLength(5);
  });

  it("collapses existing breaks and indentation at clause boundaries", () => {
    expect(formatCypherForDisplay("MATCH (n)\n  WHERE n.x\n  RETURN n")).toBe(
      "MATCH (n)\nWHERE n.x\nRETURN n",
    );
  });

  it("does not break inside larger words", () => {
    const text = "MATCHED n RETURNING m";
    expect(formatCypherForDisplay(text)).toBe(text);
  });
});

describe("formatCypherCell", () => {
  it("formats numbers with separators and two decimals", () => {
    expect(formatCypherCell(14162543.441984002)).toEqual({
      text: "14,162,543.44",
      title: "14162543.441984002",
    });
    expect(formatCypherCell(1000000).text).toBe("1,000,000");
    expect(formatCypherCell(0.123456).text).toBe("0.12");
  });

  it("joins string-id lists with > and keeps the raw JSON", () => {
    expect(formatCypherCell(["TWN_C26", "CHN_C26", "DEU_C26"])).toEqual({
      text: "TWN_C26 > CHN_C26 > DEU_C26",
      title: '["TWN_C26","CHN_C26","DEU_C26"]',
    });
  });

  it("leaves other arrays and objects as JSON", () => {
    expect(formatCypherCell([1, 2]).text).toBe("[1,2]");
    expect(formatCypherCell({ a: 1 }).text).toBe('{"a":1}');
  });

  it("handles text, booleans and empty values", () => {
    expect(formatCypherCell("hello")).toEqual({ text: "hello", title: "hello" });
    expect(formatCypherCell(true)).toEqual({ text: "true", title: "true" });
    expect(formatCypherCell(null)).toEqual({ text: "", title: "" });
    expect(formatCypherCell([])).toEqual({ text: "", title: "[]" });
  });
});
import { cypherKind, topIndustryOf } from "./cypher";

describe("what a query asks (run B3, F5)", () => {
  const upstream =
    "MATCH (s:Industry)-[r:SUPPLIES|SHOCK_LINK]->(k:Industry {id: $target}) WHERE s <> k WITH s, r, coalesce(r.lost_low_usd, 0.0) AS usd WHERE usd >= 10000.0 RETURN s.id AS id, usd ORDER BY usd DESC LIMIT 3";
  const routes = "MATCH p = (t:Industry {id: $target})<-[r:SUPPLIES*0..2]-(a:Industry)<-[f:SHOCK_LINK]-(s:Industry {id: $source}) RETURN p";
  const sample = "MATCH (n:Industry)\nRETURN n.id AS id\nLIMIT 5";

  it("tells the app's own queries from the user's edits", () => {
    expect(cypherKind(upstream, upstream, sample)).toBe("upstream");
    expect(cypherKind(routes, routes, sample)).toBe("routes");
    expect(cypherKind(sample, null, sample)).toBe("sample");
    expect(cypherKind(`${upstream} // mine`, upstream, sample)).toBe("own");
    expect(cypherKind("MATCH (n) RETURN n", null, sample)).toBe("own");
  });

  it("finds the industry the first row names", () => {
    expect(topIndustryOf([{ id: "CHN_C26", usd: 1 }])).toBe("CHN_C26");
    expect(topIndustryOf([{ chain: ["TWN_C26", "CHN_C26", "DEU_C29"], usd: 1 }])).toBe("CHN_C26");
    expect(topIndustryOf([])).toBeNull();
    expect(topIndustryOf([{ n: 3 }])).toBeNull();
  });
});
