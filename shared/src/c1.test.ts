// Run C1: the new and reworded texts, word for word.
import { describe, expect, it } from "vitest";
import { COMPARE_WORLD_LABEL, directRouteLabel, fixStockSentence, highEndNote, hitSentence, portInUseMessage, stockDaysFor, withStockFloors } from "./index.js";
import type { Assumptions, StockRule } from "./index.js";
import type { HitRow } from "./index.js";

const usaCars: HitRow = {
  industryId: "USA_C29",
  name: "motor vehicles",
  country: "USA",
  countryName: "United States",
  sector: "C29",
  outputUsd: 1e12,
  lossLowUsd: 176e6,
  lossHighUsd: 7e9,
  lossLowPct: 0.0004,
  lossHighPct: 0.017,
  orderUsd: [128e6, 33e6, 11e6, 3e6],
  mainOrder: 1,
  direct: true,
  highReason: "electronics are a critical input",
};

describe("run C1 texts", () => {
  it("labels the Compare world row as knock-on", () => {
    expect(COMPARE_WORLD_LABEL).toBe("World knock-on");
  });
  it("names a direct route by its source, not by the hit", () => {
    expect(directRouteLabel("Taiwan electronics")).toBe("direct from Taiwan electronics");
    expect(hitSentence(usaCars, 19, directRouteLabel("Taiwan electronics"), 0.73)).toContain(
      "The largest supply path, direct from Taiwan electronics, carries 73% of it.",
    );
  });
  it("says the high end uses stock", () => {
    expect(highEndNote(usaCars)).toBe(
      "High end because electronics are a critical input: output falls with the share of that input lost, once stocks run out and with no replacement.",
    );
  });
  it("says which port is taken", () => {
    expect(portInUseMessage(4400)).toBe("Port 4400 is in use. Stop the other Ripple server or set PORT.");
  });
  it("says a More stock fix is a floor when some buyers hold more", () => {
    expect(fixStockSentence("chips", 60, { min: 40, max: 40 })).toBe("Chip buyers hold 60 days of chips instead of 40.");
    expect(fixStockSentence("pharmaceuticals", 60, { min: 3, max: 88 })).toBe(
      "Buyers of pharmaceuticals hold at least 60 days of pharmaceuticals; those that hold more keep it (now 3 to 88 days).",
    );
  });
});

describe("stock floors (run C1)", () => {
  const rule = (supplier: string, buyer: string, days: number): StockRule => ({
    supplier, buyer, days, source: "test", year: null, placeholder: false, setBy: "default",
  });
  const stock = [rule("*", "C21", 88), rule("*", "C29", 24), rule("C21", "*", 60)];
  it("marks only the named rules and lets them keep higher days", () => {
    const floored = withStockFloors({ stock } as unknown as Assumptions, { stock: stock.slice(0, 2) } as unknown as Assumptions, ["stock.supplier.C21"]).stock ?? [];
    expect(floored.map((r) => r.atLeast ?? false)).toEqual([false, false, true]);
    expect(floored[2]?.atLeastOverDays).toBeUndefined();
    expect(stockDaysFor(stock, "C21", "C21")).toBe(60);
    expect(stockDaysFor(floored, "C21", "C21")).toBe(88);
    expect(stockDaysFor(floored, "C21", "C29")).toBe(60);
  });
  it("takes the floor over a changed rule's old days (chips 40 to 60)", () => {
    const chips40 = [rule("*", "C21", 88), rule("C26", "*", 40)];
    const chips60 = [rule("*", "C21", 88), rule("C26", "*", 60)];
    const floored = withStockFloors({ stock: chips60 } as unknown as Assumptions, { stock: chips40 } as unknown as Assumptions, ["stock.supplier.C26"]).stock ?? [];
    expect(floored[1]?.atLeastOverDays).toBe(40);
    expect(stockDaysFor(floored, "C26", "C21")).toBe(60);
  });
});
