import { describe, expect, it } from "vitest";
import type { FirstHopRow } from "@ripple/shared";
import { fixCapFor } from "./cap.js";

const rows: FirstHopRow[] = [
  { industryId: "ALD_A1", flowUsd: 31e9, lostUsd: 1e9 },
  { industryId: "DLT_C3", flowUsd: 4e9, lostUsd: 0.6e9 },
  { industryId: "BRD_B2", flowUsd: 2e9, lostUsd: 2e9 },
];

describe("fixCapFor", () => {
  it("takes the receiving industry's loss when it is the smaller side", () => {
    const cap = fixCapFor(rows, "ALD_A1", "DLT_C3");
    expect(cap.lostToUsd).toBeCloseTo(0.6e9);
    expect(cap.remainingFromUsd).toBeCloseTo(30e9);
    expect(cap.capUsd).toBeCloseTo(0.6e9);
  });

  it("takes the source's remaining flow when that is smaller", () => {
    const limited: FirstHopRow[] = [
      { industryId: "ALD_A1", flowUsd: 1e9, lostUsd: 0.9e9 },
      { industryId: "DLT_C3", flowUsd: 4e9, lostUsd: 3e9 },
    ];
    const cap = fixCapFor(limited, "ALD_A1", "DLT_C3");
    expect(cap.remainingFromUsd).toBeCloseTo(0.1e9);
    expect(cap.capUsd).toBeCloseTo(0.1e9);
  });

  it("refuses an empty or same pair", () => {
    expect(fixCapFor(rows, null, "DLT_C3").capUsd).toBe(0);
    expect(fixCapFor(rows, "ALD_A1", "ALD_A1").capUsd).toBe(0);
  });

  it("treats a missing industry as zero", () => {
    expect(fixCapFor(rows, "ELM_A1", "DLT_C3").capUsd).toBe(0);
    expect(fixCapFor(rows, "ALD_A1", "ELM_A1").capUsd).toBe(0);
  });

  it("never returns a negative cap", () => {
    const over: FirstHopRow[] = [
      { industryId: "ALD_A1", flowUsd: 1e9, lostUsd: 2e9 },
      { industryId: "DLT_C3", flowUsd: 1e9, lostUsd: 1e9 },
    ];
    expect(fixCapFor(over, "ALD_A1", "DLT_C3").capUsd).toBe(0);
  });
});