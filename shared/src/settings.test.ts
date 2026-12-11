import { describe, expect, it } from "vitest";
import type {
  Assumptions,
  CountryInfo,
  ProductInfo,
  SectorInfo,
  SettingsContext,
  StockRule,
} from "./types.js";
import { defaultRunCaps } from "./defaults.js";
import {
  applySettingPatch,
  describeChanges,
  effectiveSettings,
  previewSettings,
  readableScenarioName,
  resetAllPatch,
  resetPatchForSchema,
  resetSectionPatch,
  settingSchema,
  pairApplies,
  shockedInputKey,
  stockSettingId,
  uniqueScenarioName,
  validateSettingPatch,
} from "./settings.js";

const SECTORS: SectorInfo[] = [
  { code: "X", name: "parts", shortName: "parts", exportNoun: "parts" },
  { code: "Y", name: "vehicles", shortName: "vehicles", exportNoun: "vehicles" },
  { code: "Z", name: "services", shortName: "services", exportNoun: "services" },
  { code: "W", name: "machinery", shortName: "machinery", exportNoun: "machinery" },
];

const COUNTRIES: CountryInfo[] = [
  { iso3: "AAA", name: "Aland", outputUsd: 1e12, isEconomy: true },
  { iso3: "BBB", name: "Borduria", outputUsd: 1e12, isEconomy: true },
];

const PRODUCTS: ProductInfo[] = [
  {
    hs6: "111111",
    name: "widgets",
    noun: "widget",
    exporter: "AAA",
    sourceSector: "X",
    userSectors: ["Y"],
    exporterTotalUsd: 1e9,
    destinations: ["BBB"],
  },
];

function rule(partial: Partial<StockRule> & Pick<StockRule, "supplier" | "buyer" | "days">): StockRule {
  return {
    source: "Survey",
    year: 2019,
    placeholder: false,
    setBy: "default",
    basis: "measured",
    method: `${partial.days} days in 2019.`,
    ...partial,
  };
}

function chips(): StockRule {
  return rule({
    supplier: "X",
    buyer: "*",
    days: 40,
    active: "normal",
    options: [
      { name: "normal", label: "Normal", days: 40, year: 2019, basis: "measured", source: "Survey", method: "40 days in 2019." },
      { name: "thin", label: "Thin", days: 5, year: 2021, basis: "measured", source: "Survey", method: "5 days in 2021." },
    ],
  });
}

function defaults(): Assumptions {
  return {
    critical: [
      { supplier: "X", buyer: "Y", on: true, setBy: "default" },
      { supplier: "X", buyer: "Z", on: true, setBy: "default" },
      { supplier: "Y", buyer: "Z", on: true, setBy: "default" },
    ],
    substitution: [],
    endUse: [{ product: "111111", shares: null }],
    stock: [chips(), rule({ supplier: "*", buyer: "Y", days: 30 }), rule({ supplier: "*", buyer: "Z", days: 3 })],
  };
}

function ctx(overrides: Partial<SettingsContext> = {}): SettingsContext {
  return {
    shock: { kind: "industry", source: "AAA_X", cut: 0.4, destinations: "all", durationDays: 180 },
    assumptions: defaults(),
    caps: defaultRunCaps(),
    defaultAssumptions: defaults(),
    defaultCaps: defaultRunCaps(),
    sectors: SECTORS,
    products: PRODUCTS,
    countries: COUNTRIES,
    ...overrides,
  };
}

function effectiveFor(context: SettingsContext, id: string) {
  return effectiveSettings(context).find((setting) => setting.id === id);
}

describe("ids", () => {
  it("names the shocked input and generic stock ids", () => {
    expect(shockedInputKey({ kind: "industry", source: "AAA_X", cut: 0.4, destinations: "all" })).toBe("X");
    expect(shockedInputKey({ kind: "product", product: "111111", exporter: "AAA", cut: 0.4, destinations: "all" })).toBe(
      "HS:111111",
    );
    expect(stockSettingId({ supplier: "X", buyer: "*" })).toBe("stock.supplier.X");
    expect(stockSettingId({ supplier: "*", buyer: "Y" })).toBe("stock.buyer.Y");
    expect(stockSettingId({ supplier: "*", buyer: "*" })).toBe("stock.any");
    expect(stockSettingId({ supplier: "X", buyer: "Y" })).toBe("stock.pair.X.Y");
  });
});

describe("schema", () => {
  it("lists every section and only what applies", () => {
    const schema = settingSchema(ctx());
    const ids = schema.map((descriptor) => descriptor.id);
    expect(ids).toContain("shock.source");
    expect(ids).toContain("shock.cut");
    expect(ids).toContain("shock.destinations");
    expect(ids).toContain("shock.durationDays");
    expect(ids).toContain("stock.supplier.X");
    expect(ids).toContain("stock.buyer.Y");
    expect(ids).toContain("critical.X.Y");
    expect(ids).toContain("critical.X.Z");
    expect(ids).toContain("critical.Y.Z");
    expect(schema.find((descriptor) => descriptor.id === "critical.Y.Z")?.section).toBe("advanced");
    expect(ids).toContain("substitution.X");
    expect(ids).toContain("substitution.X.Y");
    expect(ids).toContain("caps.thresholdUsd");
    expect(ids).toContain("caps.maxSteps");
    expect(ids).not.toContain("endUse.111111.Y");
    expect(schema.find((descriptor) => descriptor.id === "shock.product")?.applies).toBe(false);
    expect(schema.find((descriptor) => descriptor.id === "stock.supplier.X")?.section).toBe("questions");
    expect(schema.find((descriptor) => descriptor.id === "stock.buyer.Y")?.section).toBe("advanced");
  });

  it("hides product pairs on a shock of anything else", () => {
    expect(pairApplies({ kind: "industry", source: "AAA_X", cut: 0.4, destinations: "all" }, "HS:111111")).toBe(false);
    expect(pairApplies({ kind: "industry", source: "AAA_X", cut: 0.4, destinations: "all" }, "Y")).toBe(true);
    const product = { kind: "product" as const, product: "111111", exporter: "AAA", cut: 0.4, destinations: "all" as const };
    expect(pairApplies(product, "HS:111111")).toBe(true);
    expect(pairApplies(product, "HS:222222")).toBe(false);
  });

  it("adds end-use only for a product shock", () => {
    const schema = settingSchema(
      ctx({ shock: { kind: "product", product: "111111", exporter: "AAA", cut: 0.4, destinations: "all" } }),
    );
    expect(schema.find((descriptor) => descriptor.id === "endUse.111111.Y")?.applies).toBe(true);
    expect(schema.find((descriptor) => descriptor.id === "shock.product")?.applies).toBe(true);
  });
});

describe("effective values", () => {
  it("compares a stock choice with the default, so it goes back after toggling back", () => {
    const base = ctx();
    expect(effectiveFor(base, "stock.supplier.X")).toMatchObject({ value: 40, setBy: "default", basis: "measured" });

    const thinPatch = previewSettings(base, { "stock.supplier.X": "thin" });
    const thinCtx = ctx({ assumptions: thinPatch.assumptions });
    expect(effectiveFor(thinCtx, "stock.supplier.X")).toMatchObject({ value: 5, setBy: "user", active: "thin" });

    const back = previewSettings(thinCtx, { "stock.supplier.X": "normal" });
    const backCtx = ctx({ assumptions: back.assumptions });
    expect(effectiveFor(backCtx, "stock.supplier.X")).toMatchObject({ value: 40, setBy: "default" });
  });

  it("compares a critical toggle with the default", () => {
    const base = ctx();
    const off = previewSettings(base, { "critical.X.Y": false });
    const offCtx = ctx({ assumptions: off.assumptions });
    expect(effectiveFor(offCtx, "critical.X.Y")).toMatchObject({ value: false, setBy: "user" });
    const on = previewSettings(offCtx, { "critical.X.Y": true });
    expect(effectiveFor(ctx({ assumptions: on.assumptions }), "critical.X.Y")).toMatchObject({
      value: true,
      setBy: "default",
    });
  });

  it("shares one substitution value across every buyer of the input", () => {
    const base = ctx();
    const preview = previewSettings(base, { "substitution.X": 0.25 });
    expect(preview.assumptions.substitution.map((entry) => [entry.buyer, entry.share])).toEqual([
      ["Y", 0.25],
      ["Z", 0.25],
      ["W", 0.25],
    ]);
    expect(effectiveFor(ctx({ assumptions: preview.assumptions }), "substitution.X")).toMatchObject({
      value: 0.25,
      setBy: "user",
    });
  });

  it("reports caps and end-use set-by", () => {
    const base = ctx();
    expect(effectiveFor(base, "caps.thresholdUsd")).toMatchObject({ value: 1e6, setBy: "default" });
    const custom = ctx({
      caps: { thresholdUsd: 0, maxSteps: 5 },
      assumptions: { ...defaults(), endUse: [{ product: "111111", shares: [{ sector: "Y", share: 1 }] }] },
      shock: { kind: "product", product: "111111", exporter: "AAA", cut: 0.4, destinations: "all" },
    });
    expect(effectiveFor(custom, "caps.thresholdUsd")).toMatchObject({ value: 0, setBy: "user" });
    expect(effectiveFor(custom, "caps.maxSteps")).toMatchObject({ value: 5, setBy: "user" });
    expect(effectiveFor(custom, "endUse.111111.Y")).toMatchObject({ value: 1, setBy: "user" });
  });
});

describe("validation", () => {
  it("accepts a good patch and rejects bad values with clear errors", () => {
    const base = ctx();
    expect(validateSettingPatch(base, { "shock.cut": 0.6, "caps.thresholdUsd": 0 }).ok).toBe(true);
    const bad = validateSettingPatch(base, {
      "shock.cut": 2,
      "shock.destinations": ["NOPE"],
      "stock.supplier.X": 999,
      "critical.X.Y": "yes",
      "nope.setting": 1,
      "caps.maxSteps": 99,
    });
    expect(bad.ok).toBe(false);
    expect(bad.errors.join(" ")).toContain("Unknown setting: nope.setting");
    expect(bad.errors.join(" ")).toContain("shock.cut");
    expect(bad.errors.join(" ")).toContain("Unknown country: NOPE");
    expect(bad.errors.join(" ")).toContain("stock.supplier.X");
    expect(bad.errors.join(" ")).toContain("caps.maxSteps");
  });

  it("accepts a new critical pair keyed by ids", () => {
    const base = ctx();
    const result = validateSettingPatch(base, { "critical.Z.W": true });
    expect(result.ok).toBe(true);
    const applied = applySettingPatch(base, { "critical.Z.W": true });
    expect(applied.assumptions.critical.some((pair) => pair.supplier === "Z" && pair.buyer === "W" && pair.on)).toBe(true);
  });
});

describe("apply and describe", () => {
  it("applies shock, stock, substitution and caps in one patch", () => {
    const base = ctx();
    const applied = applySettingPatch(base, {
      "shock.cut": 0.6,
      "shock.durationDays": 90,
      "shock.destinations": ["BBB"],
      "stock.supplier.X": "thin",
      "substitution.X.Y": 0.5,
      "caps.thresholdUsd": 0,
    });
    expect(applied.shock).toMatchObject({ cut: 0.6, durationDays: 90, destinations: ["BBB"] });
    expect(applied.assumptions.stock?.find((entry) => entry.supplier === "X")?.days).toBe(5);
    expect(applied.assumptions.substitution).toEqual([{ supplier: "X", buyer: "Y", share: 0.5 }]);
    expect(applied.caps).toEqual({ thresholdUsd: 0, maxSteps: null });
  });

  it("describes changes in plain language", () => {
    const base = ctx();
    const preview = previewSettings(base, { "shock.cut": 0.6, "stock.supplier.X": "thin" });
    expect(preview.changes).toContain("How much is cut changed from 40% to 60%.");
    expect(preview.changes.join(" ")).toContain(
      "How long do buyers' stocks of parts last? changed from Normal (40 days, 2019) to Thin (5 days, 2021 shortage).",
    );
    expect(describeChanges(base, ctx({ assumptions: base.assumptions }))).toEqual([]);

    const added = previewSettings(base, { "critical.Z.W": true });
    expect(added.changes.join(" ")).toContain("Critical input: services into machinery changed from not set to on.");
  });
});

describe("reset", () => {
  it("resets the questions section to defaults", () => {
    const base = ctx();
    const edited = previewSettings(base, {
      "stock.supplier.X": "thin",
      "substitution.X": 0.5,
      "critical.X.Y": false,
    });
    const editedCtx = ctx({ assumptions: edited.assumptions });
    const reset = previewSettings(editedCtx, resetSectionPatch(editedCtx, "questions"));
    expect(effectiveFor(ctx({ assumptions: reset.assumptions }), "stock.supplier.X")).toMatchObject({ value: 40, setBy: "default" });
    expect(effectiveFor(ctx({ assumptions: reset.assumptions }), "substitution.X")).toMatchObject({ value: 0, setBy: "default" });
    expect(effectiveFor(ctx({ assumptions: reset.assumptions }), "critical.X.Y")).toMatchObject({ value: true, setBy: "default" });
  });

  it("resets every section and caps", () => {
    const base = ctx();
    const edited = previewSettings(base, {
      "stock.buyer.Y": 7,
      "caps.thresholdUsd": 0,
      "shock.cut": 0.9,
    });
    const editedCtx = ctx({ assumptions: edited.assumptions, caps: edited.caps });
    const reset = previewSettings(editedCtx, resetAllPatch(editedCtx));
    expect(effectiveFor(ctx({ assumptions: reset.assumptions }), "stock.buyer.Y")).toMatchObject({ value: 30, setBy: "default" });
    expect(reset.caps.thresholdUsd).toBe(1e6);
    expect(reset.shock.cut).toBe(0.4);
  });

  it("builds a reset patch from the schema, keeping stock option names", () => {
    const base = ctx();
    const patch = resetPatchForSchema(settingSchema(base), "questions");
    expect(patch["stock.supplier.X"]).toBe("normal");
    expect(patch["substitution.X"]).toBe(0);
    expect(patch["critical.X.Y"]).toBe(true);
  });
});

describe("names", () => {
  it("makes a readable name and never stacks suffixes", () => {
    const base = ctx();
    expect(readableScenarioName(base.shock, base.assumptions, base)).toBe("Aland parts, 180 days, normal stocks");
    const thin = applySettingPatch(base, { "stock.supplier.X": "thin" });
    expect(readableScenarioName(thin.shock, thin.assumptions, base)).toBe("Aland parts, 180 days, thin stocks");
    expect(uniqueScenarioName("Aland parts, 180 days, thin stocks", [])).toBe("Aland parts, 180 days, thin stocks");
    expect(uniqueScenarioName("Aland parts, 180 days, thin stocks", ["Aland parts, 180 days, thin stocks"])).toBe(
      "Aland parts, 180 days, thin stocks (2)",
    );
    expect(
      uniqueScenarioName("Aland parts, 180 days, thin stocks (2)", [
        "Aland parts, 180 days, thin stocks",
        "Aland parts, 180 days, thin stocks (2)",
      ]),
    ).toBe("Aland parts, 180 days, thin stocks (3)");
  });
});

describe("group stock rule", () => {
  function groupRule(): StockRule {
    return rule({
      supplier: "@goods",
      buyer: "@services",
      supplierIn: ["X", "Y", "W"],
      buyerIn: ["Z"],
      days: 39,
      year: 2003,
      basis: "benchmark",
      source: "Guasch and Kogan (2003)",
      method: "About 39 days.",
    });
  }
  function groupCtx(overrides: Partial<SettingsContext> = {}): SettingsContext {
    const withGroup = (): Assumptions => ({ ...defaults(), stock: [...(defaults().stock ?? []), groupRule()] });
    return ctx({ assumptions: withGroup(), defaultAssumptions: withGroup(), ...overrides });
  }
  const ID = "stock.group.goods-into-services";

  it("has a stable readable id and one Advanced line with its tag and method", () => {
    expect(stockSettingId(groupRule())).toBe(ID);
    const descriptor = settingSchema(groupCtx()).find((d) => d.id === ID);
    expect(descriptor?.section).toBe("advanced");
    expect(descriptor?.label).toBe("Goods into service and utility buyers");
    expect(descriptor?.help).toContain("About 39 days.");
    expect(descriptor?.help).toContain("Guasch and Kogan (2003)");
    expect(effectiveFor(groupCtx(), ID)).toMatchObject({ value: 39, setBy: "default", basis: "benchmark" });
  });

  it("edits, keeps its member lists, and resets", () => {
    const base = groupCtx();
    const edited = previewSettings(base, { [ID]: 20 });
    const own = edited.assumptions.stock?.find((r) => r.supplierIn);
    expect(own).toMatchObject({ days: 20, supplierIn: ["X", "Y", "W"], buyerIn: ["Z"] });
    const editedCtx = groupCtx({ assumptions: edited.assumptions });
    expect(effectiveFor(editedCtx, ID)).toMatchObject({ value: 20, setBy: "user", basis: "user" });
    const reset = previewSettings(editedCtx, resetAllPatch(editedCtx));
    const back = reset.assumptions.stock?.find((r) => r.supplierIn);
    expect(back).toMatchObject({ days: 39, supplierIn: ["X", "Y", "W"], buyerIn: ["Z"] });
    expect(effectiveFor(groupCtx({ assumptions: reset.assumptions }), ID)).toMatchObject({ value: 39, setBy: "default" });
  });

  it("keeps the group rule when another setting changes", () => {
    const base = groupCtx();
    const thin = previewSettings(base, { "stock.supplier.X": "thin" });
    expect(thin.assumptions.stock?.find((r) => r.supplierIn)).toMatchObject({ supplierIn: ["X", "Y", "W"], days: 39 });
  });
});
