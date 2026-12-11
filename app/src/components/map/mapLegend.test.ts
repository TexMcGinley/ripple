import { describe, expect, it } from "vitest";
import { legendTick } from "./MapLegend";

describe("map legend ticks", () => {
  it("states every clean bin edge, in USD or as a share, never with the small-value wording", () => {
    expect([0, 1e7, 5e7, 2e8, 1e9, 2e10].map((edge) => legendTick(edge, "usd"))).toEqual(["0", "10M", "50M", "200M", "1B", "20B"]);
    expect([0, 0.0001, 0.0005, 0.001, 0.002, 0.01].map((edge) => legendTick(edge, "share"))).toEqual(["0", "0.01%", "0.05%", "0.1%", "0.2%", "1%"]);
  });
});
