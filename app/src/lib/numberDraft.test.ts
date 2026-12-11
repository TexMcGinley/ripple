import { describe, expect, it } from "vitest";
import { formatDraft, parseNumberDraft } from "./numberDraft";

describe("parseNumberDraft", () => {
  it("never turns an empty box into 0", () => {
    expect(parseNumberDraft("")).toEqual({ ok: false, error: "Enter a number." });
    expect(parseNumberDraft("   ")).toEqual({ ok: false, error: "Enter a number." });
  });

  it("accepts plain decimals and keeps leading zeros harmless", () => {
    expect(parseNumberDraft("12")).toEqual({ ok: true, value: 12 });
    expect(parseNumberDraft("012")).toEqual({ ok: true, value: 12 });
    expect(parseNumberDraft("2.5")).toEqual({ ok: true, value: 2.5 });
    expect(parseNumberDraft(".5")).toEqual({ ok: true, value: 0.5 });
    expect(parseNumberDraft("1,250")).toEqual({ ok: true, value: 1250 });
  });

  it("rejects text, exponents and hex", () => {
    expect(parseNumberDraft("abc").ok).toBe(false);
    expect(parseNumberDraft("1e3").ok).toBe(false);
    expect(parseNumberDraft("0x10").ok).toBe(false);
    expect(parseNumberDraft("4-").ok).toBe(false);
  });

  it("checks whole numbers, min and max", () => {
    expect(parseNumberDraft("2.5", { integer: true, unit: "days" })).toEqual({ ok: false, error: "Use whole days." });
    expect(parseNumberDraft("2.5", { integer: true })).toEqual({ ok: false, error: "Use a whole number." });
    expect(parseNumberDraft("0", { min: 1 })).toEqual({ ok: false, error: "Use at least 1." });
    expect(parseNumberDraft("101", { max: 100 })).toEqual({ ok: false, error: "Use at most 100." });
    expect(parseNumberDraft("100", { min: 0, max: 100, integer: true })).toEqual({ ok: true, value: 100 });
  });
});

describe("formatDraft", () => {
  it("hides float noise", () => {
    expect(formatDraft(2439.9999999)).toBe("2440");
    expect(formatDraft(12.34)).toBe("12.3");
    expect(formatDraft(30)).toBe("30");
    expect(formatDraft(Number.NaN)).toBe("");
  });
});
