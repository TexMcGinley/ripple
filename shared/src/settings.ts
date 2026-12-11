// The Scenario settings schema and its pure operations. The server, the app's
// mock client and the panel all use these; no setting logic lives in a
// component. Settings are keyed by stable ids such as "shock.cut",
// "stock.supplier.C26" or "substitution.C26.C29".

import type {
  AppliedSettings,
  Assumptions,
  CriticalPair,
  EffectiveSetting,
  EndUse,
  Fix,
  ProductInfo,
  RunCaps,
  SectorInfo,
  SettingBasis,
  SettingDescriptor,
  SettingPatch,
  SettingsContext,
  SettingsPreview,
  SettingSection,
  SettingValue,
  Shock,
  StockRule,
  SubstitutionShare,
} from "./types.js";
import {
  CUT_OFF_CHOICES,
  MAX_STEP_CAP,
  MIN_STEP_CAP,
  defaultRunCaps,
  durationOf,
} from "./defaults.js";
import { activeStockOption, applyStockOption, groupRuleCovers } from "./stock.js";
import { splitIndustryId } from "./format.js";
import { formatShare } from "./format.js";
import {
  GOODS_INPUT_STOCK_TEXT,
  TERMS,
  chipStockOptionLabel,
  cutOffChoiceLabel,
  daysText,
  destinationsText,
  joinList,
  settingChangeSentence,
  stockBasisWord,
  inputNoun,
  stockGroupLabel,
  stockMethodTip,
} from "./text.js";

const ANY = "*";

/* --------------------------------------------------------------- basics */

function findProduct(ctx: SettingsContext, hs6: string): ProductInfo | undefined {
  return ctx.products.find((product) => product.hs6 === hs6);
}

function sectorInfo(ctx: SettingsContext, code: string): SectorInfo | undefined {
  return ctx.sectors.find((sector) => sector.code === code);
}

function sectorShort(ctx: SettingsContext, code: string): string {
  if (code === ANY) return "every buyer";
  return sectorInfo(ctx, code)?.shortName ?? code;
}

function sectorName(ctx: SettingsContext, code: string): string {
  return sectorInfo(ctx, code)?.name ?? code;
}

function supplierShort(ctx: SettingsContext, key: string): string {
  if (key === ANY) return "any input";
  if (key.startsWith("HS:")) return findProduct(ctx, key.slice(3))?.name ?? key.slice(3);
  return inputNoun(key, sectorInfo(ctx, key)?.shortName ?? key);
}

function countryName(ctx: SettingsContext, code: string): string {
  return ctx.countries.find((country) => country.iso3 === code)?.name ?? code;
}

/** The panel's word for the shocked input: "chips" for the Taiwan preset, else the sector or product name. */
export function shockedInputNoun(shock: Shock, sectors: SectorInfo[], products: ProductInfo[]): string {
  const key = shockedInputKey(shock);
  if (key.startsWith("HS:")) return products.find((p) => p.hs6 === key.slice(3))?.name ?? key.slice(3);
  return inputNoun(key, sectors.find((sector) => sector.code === key)?.shortName ?? key);
}

/** The supplier key the assumptions name for the shocked input ("X" or "HS:123456"). */
export function shockedInputKey(shock: Shock): string {
  return shock.kind === "product" ? `HS:${shock.product}` : splitIndustryId(shock.source).sector;
}

/**
 * Whether a critical or substitution pair can matter for this shock. A pair
 * whose supplier is a product ("HS:850511") only acts on a shock of that
 * product; a sector pair can act at any step, because the loss reaches
 * suppliers of every sector.
 */
export function pairApplies(shock: Shock, supplier: string): boolean {
  if (!supplier.startsWith("HS:")) return true;
  return shock.kind === "product" && supplier === shockedInputKey(shock);
}

/** The sector the stock table uses for the shocked input (a product's source sector). */
function stockInputKey(ctx: SettingsContext): string {
  if (ctx.shock.kind === "industry") return splitIndustryId(ctx.shock.source).sector;
  const product = findProduct(ctx, ctx.shock.product);
  return product?.sourceSector ?? `HS:${ctx.shock.product}`;
}

/** The buyers the shocked input reaches: all other sectors, or a product's users. */
function buyersForKey(ctx: SettingsContext, key: string): string[] {
  if (key.startsWith("HS:")) {
    const product = findProduct(ctx, key.slice(3));
    return product ? [...product.userSectors] : [];
  }
  return ctx.sectors.map((sector) => sector.code).filter((code) => code !== key);
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function sameValue(a: SettingValue, b: SettingValue): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    return a.length === b.length && a.every((value, index) => value === b[index]);
  }
  return a === b;
}

function groupWord(code: string): string {
  return code.replace(/^@/, "");
}

/** The stable setting id of a stock rule, generic over its supplier and buyer. */
export function stockSettingId(rule: Pick<StockRule, "supplier" | "buyer" | "supplierIn">): string {
  // A group rule names its members in lists; its id reads like "stock.group.goods-into-services".
  if (rule.supplierIn) return `stock.group.${groupWord(rule.supplier)}-into-${groupWord(rule.buyer)}`;
  if (rule.supplier === ANY && rule.buyer === ANY) return "stock.any";
  if (rule.buyer === ANY) return `stock.supplier.${rule.supplier}`;
  if (rule.supplier === ANY) return `stock.buyer.${rule.buyer}`;
  return `stock.pair.${rule.supplier}.${rule.buyer}`;
}

interface StockEntry {
  id: string;
  own?: StockRule;
  def?: StockRule;
}

/** Every stock rule the scenario can use: the defaults plus the scenario's own, matched by id. */
function stockEntries(ctx: SettingsContext): StockEntry[] {
  const map = new Map<string, StockEntry>();
  for (const rule of ctx.defaultAssumptions.stock ?? []) {
    const id = stockSettingId(rule);
    map.set(id, { id, def: rule });
  }
  for (const rule of ctx.assumptions.stock ?? []) {
    const id = stockSettingId(rule);
    const current = map.get(id);
    if (current) current.own = rule;
    else map.set(id, { id, own: rule });
  }
  return [...map.values()];
}

function entryById(entries: StockEntry[], id: string): StockEntry | undefined {
  return entries.find((entry) => entry.id === id);
}

function ruleOf(entry: StockEntry): StockRule | undefined {
  return entry.own ?? entry.def;
}

function stockOptionList(rule: StockRule | undefined) {
  return (rule?.options ?? []).map((option) => ({
    value: option.name,
    label: chipStockOptionLabel(option.name, option.days, option.year),
  }));
}

/* --------------------------------------------------------------- schema */

function shockSettings(ctx: SettingsContext): SettingDescriptor[] {
  const shock = ctx.shock;
  const industry = shock.kind === "industry";
  return [
    {
      id: "shock.source",
      label: "Industry",
      help: "The industry whose exports are cut. Its country and sector make the id, for example AAA_X.",
      type: "industry",
      section: "shock",
      applies: industry,
      default: industry ? shock.source : "",
      group: "shock.what",
    },
    {
      id: "shock.product",
      label: "Product",
      help: "The product whose exports are cut, as an HS 2022 six-digit code.",
      type: "product",
      section: "shock",
      applies: !industry,
      default: !industry ? shock.product : "",
      options: ctx.products.map((product) => ({ value: product.hs6, label: `${product.name} (${product.hs6})` })),
      group: "shock.what",
    },
    {
      id: "shock.exporter",
      label: "Exporting country",
      help: "The country whose product exports are cut.",
      type: "country",
      section: "shock",
      applies: !industry,
      default: !industry ? shock.exporter : "",
      options: ctx.countries.map((country) => ({ value: country.iso3, label: country.name })),
      group: "shock.what",
    },
    {
      id: "shock.cut",
      label: "How much is cut",
      help: "Share of the exports that is cut, from 0 to 100%.",
      type: "percent",
      section: "shock",
      applies: true,
      default: shock.cut,
      min: 0,
      max: 1,
      unit: "percent",
      group: "shock.howMuch",
    },
    {
      id: "shock.destinations",
      label: "Where to",
      help: "Every country, or a chosen list of destination countries.",
      type: "destinations",
      section: "shock",
      applies: true,
      default: shock.destinations,
      options: ctx.countries.map((country) => ({ value: country.iso3, label: country.name })),
      group: "shock.where",
    },
    {
      id: "shock.durationDays",
      label: "How long it lasts",
      help: "Length of the cut in days, from 1 to 3650.",
      type: "days",
      section: "shock",
      applies: true,
      default: durationOf(shock),
      min: 1,
      max: 3650,
      unit: "days",
      group: "shock.howLong",
    },
  ];
}

function stockSettings(ctx: SettingsContext): SettingDescriptor[] {
  const entries = stockEntries(ctx);
  const input = stockInputKey(ctx);
  const question =
    entries.find((entry) => {
      const rule = ruleOf(entry);
      return rule !== undefined && rule.supplier === input && rule.buyer === ANY;
    }) ??
    entries.find((entry) => ruleOf(entry)?.supplier === input);
  const out: SettingDescriptor[] = [];
  for (const entry of entries) {
    const rule = ruleOf(entry);
    if (!rule) continue;
    const isQuestion = question?.id === entry.id;
    const supplier = supplierShort(ctx, rule.supplier);
    const buyer = rule.buyer === ANY ? "every buyer" : sectorShort(ctx, rule.buyer);
    const grouped = rule.supplierIn !== undefined;
    const label = grouped
      ? stockGroupLabel(groupWord(rule.supplier), groupWord(rule.buyer))
      : isQuestion
        ? `How long do buyers' stocks of ${supplier} last?`
        : `Days of stock: ${supplier} into ${buyer}`;
    const method = rule.method;
    out.push({
      id: entry.id,
      label,
      help: isQuestion
        ? TERMS.daysOfStock.tip
        : stockMethodTip(method, rule.source, grouped ? GOODS_INPUT_STOCK_TEXT.tip : TERMS.daysOfStock.tip),
      type: "stock",
      section: isQuestion ? "questions" : "advanced",
      applies: true,
      default: entry.def?.days ?? rule.days,
      options: stockOptionList(rule),
      min: 0,
      max: 365,
      unit: "days",
      group: isQuestion ? "stock.input" : "stock.other",
      stock: rule,
    });
  }
  return out;
}

function criticalSettings(ctx: SettingsContext): SettingDescriptor[] {
  const input = shockedInputKey(ctx.shock);
  const pairs = new Map<string, { pair: CriticalPair; defOn: boolean }>();
  const others = new Map<string, { pair: CriticalPair; defOn: boolean }>();
  for (const pair of ctx.defaultAssumptions.critical) {
    const target = pair.supplier === input ? pairs : others;
    target.set(`${pair.supplier}.${pair.buyer}`, { pair, defOn: pair.on });
  }
  for (const pair of ctx.assumptions.critical) {
    const target = pair.supplier === input ? pairs : others;
    const key = `${pair.supplier}.${pair.buyer}`;
    const current = target.get(key);
    target.set(key, { pair, defOn: current?.defOn ?? false });
  }
  const out: SettingDescriptor[] = [];
  for (const [key, entry] of pairs) {
    const supplier = supplierShort(ctx, entry.pair.supplier);
    const buyer = sectorShort(ctx, entry.pair.buyer);
    out.push({
      id: `critical.${key}`,
      label: `${buyer} stop without ${supplier}`,
      help: TERMS.criticalInput.tip,
      type: "boolean",
      section: "questions",
      applies: true,
      default: entry.defOn,
      group: "critical.input",
    });
  }
  for (const [key, entry] of others) {
    const supplier = supplierShort(ctx, entry.pair.supplier);
    const buyer = sectorShort(ctx, entry.pair.buyer);
    out.push({
      id: `critical.${key}`,
      label: `Critical input: ${supplier} into ${buyer}`,
      help: TERMS.criticalInput.tip,
      type: "boolean",
      section: "advanced",
      applies: pairApplies(ctx.shock, entry.pair.supplier),
      default: entry.defOn,
      group: "critical.other",
    });
  }
  return out;
}

function substitutionSettings(ctx: SettingsContext): SettingDescriptor[] {
  const input = shockedInputKey(ctx.shock);
  const inputNoun = supplierShort(ctx, input);
  const buyers = buyersForKey(ctx, input);
  const out: SettingDescriptor[] = [];
  if (buyers.length > 0) {
    out.push({
      id: `substitution.${input}`,
      label: `Can buyers find other ${inputNoun} in the short run?`,
      help: TERMS.substitution.tip,
      type: "percent",
      section: "questions",
      applies: true,
      default: 0,
      min: 0,
      max: 1,
      unit: "percent",
      group: "substitution.input",
    });
  }
  for (const pair of knownPairs(ctx)) {
    out.push({
      id: `substitution.${pair.supplier}.${pair.buyer}`,
      label: `Substitution: ${supplierShort(ctx, pair.supplier)} into ${sectorShort(ctx, pair.buyer)}`,
      help: TERMS.substitution.tip,
      type: "percent",
      section: "advanced",
      applies: pairApplies(ctx.shock, pair.supplier),
      default: 0,
      min: 0,
      max: 1,
      unit: "percent",
      group: "substitution.pair",
    });
  }
  return out;
}

function endUseSettings(ctx: SettingsContext): SettingDescriptor[] {
  if (ctx.shock.kind !== "product") return [];
  const product = findProduct(ctx, ctx.shock.product);
  if (!product) return [];
  return product.userSectors.map((code) => ({
    id: `endUse.${ctx.shock.kind === "product" ? ctx.shock.product : ""}.${code}`,
    label: `End-use share: ${sectorName(ctx, code)}`,
    help: TERMS.endUse.tip,
    type: "percent" as const,
    section: "advanced" as const,
    applies: true,
    default: null,
    min: 0,
    max: 1,
    unit: "percent" as const,
    group: "endUse",
  }));
}

const STEP_CHOICES = Array.from({ length: MAX_STEP_CAP - MIN_STEP_CAP + 1 }, (_, index) => MIN_STEP_CAP + index);

function capsSettings(ctx: SettingsContext): SettingDescriptor[] {
  return [
    {
      id: "caps.thresholdUsd",
      label: TERMS.cutOff.label,
      help: TERMS.cutOff.tip,
      type: "enum",
      section: "advanced",
      applies: true,
      default: ctx.defaultCaps.thresholdUsd,
      options: CUT_OFF_CHOICES.map((usd) => ({ value: String(usd), label: cutOffChoiceLabel(usd) })),
      group: "caps",
    },
    {
      id: "caps.maxSteps",
      label: TERMS.maxSteps.label,
      help: TERMS.maxSteps.tip,
      type: "enum",
      section: "advanced",
      applies: true,
      default: ctx.defaultCaps.maxSteps,
      options: [
        { value: "none", label: "No cap" },
        ...STEP_CHOICES.map((steps) => ({ value: String(steps), label: String(steps) })),
      ],
      group: "caps",
    },
  ];
}

/** Every setting for a scenario, with defaults and whether it applies. */
export function settingSchema(ctx: SettingsContext): SettingDescriptor[] {
  return [
    ...shockSettings(ctx),
    ...stockSettings(ctx),
    ...criticalSettings(ctx),
    ...substitutionSettings(ctx),
    ...endUseSettings(ctx),
    ...capsSettings(ctx),
  ];
}

/* ------------------------------------------------------------ effective */

function stockEffective(ctx: SettingsContext, descriptor: SettingDescriptor): EffectiveSetting {
  const own = (ctx.assumptions.stock ?? []).find((rule) => stockSettingId(rule) === descriptor.id);
  const def = (ctx.defaultAssumptions.stock ?? []).find((rule) => stockSettingId(rule) === descriptor.id);
  const active = own ? (activeStockOption(own)?.name ?? undefined) : undefined;
  const sameDays = own !== undefined && def !== undefined && own.days === def.days && active === def.active;
  const setBy = own === undefined ? "default" : sameDays ? "default" : "user";
  const basis: SettingBasis =
    setBy === "user" ? "user" : (own?.basis ?? def?.basis ?? "assumption");
  const out: EffectiveSetting = {
    id: descriptor.id,
    value: own ? own.days : null,
    basis,
    setBy,
  };
  const source = own?.source ?? def?.source;
  const method = own?.method ?? def?.method;
  const options = own?.options ?? def?.options;
  if (source) out.source = source;
  if (method) out.method = method;
  if (options) out.options = options;
  if (active) out.active = active;
  return out;
}

function criticalEffective(ctx: SettingsContext, descriptor: SettingDescriptor): EffectiveSetting {
  const parts = descriptor.id.split(".");
  const supplier = parts[1] ?? "";
  const buyer = parts[2] ?? "";
  const own = ctx.assumptions.critical.find((pair) => pair.supplier === supplier && pair.buyer === buyer);
  const def = ctx.defaultAssumptions.critical.find((pair) => pair.supplier === supplier && pair.buyer === buyer);
  const defOn = def?.on ?? false;
  const value = own ? own.on : defOn;
  const setBy = value === defOn ? "default" : "user";
  return { id: descriptor.id, value, basis: setBy, setBy };
}

function substitutionEffective(
  ctx: SettingsContext,
  descriptor: SettingDescriptor,
  common: { value: number | null },
): EffectiveSetting {
  const parts = descriptor.id.split(".");
  if (parts.length === 2) {
    const value = common.value;
    const setBy = value !== null && value > 0 ? "user" : "default";
    return { id: descriptor.id, value, basis: setBy, setBy: value === null ? "user" : setBy };
  }
  const supplier = parts[1] ?? "";
  const buyer = parts[2] ?? "";
  const share = ctx.assumptions.substitution.find(
    (entry) => entry.supplier === supplier && entry.buyer === buyer,
  )?.share;
  const value = share ?? 0;
  const setBy = value > 0 ? "user" : "default";
  return { id: descriptor.id, value, basis: setBy, setBy };
}

function endUseEffective(ctx: SettingsContext, descriptor: SettingDescriptor): EffectiveSetting {
  const parts = descriptor.id.split(".");
  const product = parts[1] ?? "";
  const sector = parts[2] ?? "";
  const entry = ctx.assumptions.endUse.find((item) => item.product === product);
  const share = entry?.shares?.find((item) => item.sector === sector)?.share;
  if (share === undefined) {
    return { id: descriptor.id, value: null, basis: "default", setBy: "default" };
  }
  return { id: descriptor.id, value: share, basis: "user", setBy: "user" };
}

function capsEffective(ctx: SettingsContext, descriptor: SettingDescriptor): EffectiveSetting {
  const isThreshold = descriptor.id === "caps.thresholdUsd";
  const value = isThreshold ? ctx.caps.thresholdUsd : ctx.caps.maxSteps;
  const def = isThreshold ? ctx.defaultCaps.thresholdUsd : ctx.defaultCaps.maxSteps;
  const setBy = value === def ? "default" : "user";
  return { id: descriptor.id, value, basis: setBy, setBy };
}

function shockEffective(descriptor: SettingDescriptor): EffectiveSetting {
  return { id: descriptor.id, value: descriptor.default, basis: "scenario", setBy: "scenario" };
}

/** The share every buyer of the shocked input shares, or null when they differ. */
function commonSubstitution(ctx: SettingsContext): number | null {
  const input = shockedInputKey(ctx.shock);
  const buyers = buyersForKey(ctx, input);
  const values = buyers.map(
    (buyer) =>
      ctx.assumptions.substitution.find(
        (entry) => entry.supplier === input && entry.buyer === buyer,
      )?.share ?? 0,
  );
  if (values.length === 0) return 0;
  const first = values[0] ?? 0;
  return values.every((value) => Math.abs(value - first) < 1e-9) ? first : null;
}

/** Effective values with basis and set-by for every setting of a scenario. */
export function effectiveSettings(ctx: SettingsContext): EffectiveSetting[] {
  const schema = settingSchema(ctx);
  const common = { value: commonSubstitution(ctx) };
  return schema.map((descriptor) => {
    if (descriptor.id.startsWith("shock.")) return shockEffective(descriptor);
    if (descriptor.type === "stock") return stockEffective(ctx, descriptor);
    if (descriptor.id.startsWith("critical.")) return criticalEffective(ctx, descriptor);
    if (descriptor.id.startsWith("substitution.")) return substitutionEffective(ctx, descriptor, common);
    if (descriptor.id.startsWith("endUse.")) return endUseEffective(ctx, descriptor);
    return capsEffective(ctx, descriptor);
  });
}

/* -------------------------------------------------------------- helpers */

function knownPairs(ctx: SettingsContext): { supplier: string; buyer: string }[] {
  const seen = new Set<string>();
  const pairs: { supplier: string; buyer: string }[] = [];
  const add = (supplier: string, buyer: string): void => {
    const key = `${supplier}.${buyer}`;
    if (seen.has(key)) return;
    seen.add(key);
    pairs.push({ supplier, buyer });
  };
  for (const pair of ctx.defaultAssumptions.critical) add(pair.supplier, pair.buyer);
  for (const pair of ctx.assumptions.critical) add(pair.supplier, pair.buyer);
  for (const entry of ctx.defaultAssumptions.substitution) add(entry.supplier, entry.buyer);
  for (const entry of ctx.assumptions.substitution) add(entry.supplier, entry.buyer);
  return pairs;
}

function normalizeEndUse(shares: EndUse["shares"]): EndUse["shares"] {
  if (!shares || shares.length === 0) return null;
  const total = shares.reduce((sum, entry) => sum + Math.max(0, entry.share), 0);
  if (total <= 0) {
    const equal = 1 / shares.length;
    return shares.map((entry) => ({ ...entry, share: equal }));
  }
  return shares.map((entry) => ({ ...entry, share: Math.max(0, entry.share) / total }));
}

/** A typed stock value: no published basis, no active option, set by the user. */
function typedStock(rule: StockRule, days: number): StockRule {
  const { basis: _basis, method: _method, active: _active, ...rest } = rule;
  void _basis;
  void _method;
  void _active;
  return {
    ...rest,
    days: Math.round(clamp(days, 0, 365)),
    setBy: "user",
    placeholder: false,
    source: "Set by you",
  };
}

export function cloneAssumptions(assumptions: Assumptions): Assumptions {
  return {
    critical: assumptions.critical.map((pair) => ({ ...pair })),
    substitution: assumptions.substitution.map((entry) => ({ ...entry })),
    endUse: assumptions.endUse.map((entry) => ({
      product: entry.product,
      shares: entry.shares ? entry.shares.map((share) => ({ ...share })) : null,
    })),
    ...(assumptions.stock ? { stock: assumptions.stock.map((rule) => ({ ...rule })) } : {}),
  };
}

function defaultPairOn(ctx: SettingsContext, supplier: string, buyer: string): boolean | null {
  const pair = ctx.defaultAssumptions.critical.find(
    (entry) => entry.supplier === supplier && entry.buyer === buyer,
  );
  return pair ? pair.on : null;
}

function setSubstitutionShare(assumptions: Assumptions, supplier: string, buyer: string, share: number): void {
  const value = clamp(share, 0, 1);
  const index = assumptions.substitution.findIndex(
    (entry) => entry.supplier === supplier && entry.buyer === buyer,
  );
  if (value <= 0) {
    if (index >= 0) assumptions.substitution.splice(index, 1);
    return;
  }
  const entry: SubstitutionShare = { supplier, buyer, share: value };
  if (index >= 0) assumptions.substitution[index] = entry;
  else assumptions.substitution.push(entry);
}

/* ---------------------------------------------------------------- apply */

function stockInputFromId(id: string): Pick<StockRule, "supplier" | "buyer"> | null {
  if (id === "stock.any") return { supplier: ANY, buyer: ANY };
  if (id.startsWith("stock.supplier.")) return { supplier: id.slice("stock.supplier.".length), buyer: ANY };
  if (id.startsWith("stock.buyer.")) return { supplier: ANY, buyer: id.slice("stock.buyer.".length) };
  if (id.startsWith("stock.pair.")) {
    const rest = id.slice("stock.pair.".length);
    const at = rest.indexOf(".");
    if (at < 0) return null;
    return { supplier: rest.slice(0, at), buyer: rest.slice(at + 1) };
  }
  return null;
}

function applyStock(ctx: SettingsContext, assumptions: Assumptions, id: string, value: SettingValue): void {
  const entries = stockEntries(ctx);
  const entry = entryById(entries, id);
  const base = entry ? ruleOf(entry) : undefined;
  const parsed = stockInputFromId(id);
  const rules = assumptions.stock ?? [];
  const index = rules.findIndex((rule) => stockSettingId(rule) === id);
  if (value === null) {
    if (index >= 0) rules.splice(index, 1);
    assumptions.stock = rules;
    return;
  }
  const seed: StockRule =
    base ??
    ({
      supplier: parsed?.supplier ?? ANY,
      buyer: parsed?.buyer ?? ANY,
      days: 0,
      source: "Set by you",
      year: null,
      placeholder: false,
      setBy: "default",
    } satisfies StockRule);
  let next: StockRule;
  if (typeof value === "string") {
    next = applyStockOption(seed, value);
  } else if (typeof value === "number") {
    next = typedStock(seed, value);
  } else {
    return;
  }
  if (index >= 0) rules[index] = next;
  else rules.push(next);
  assumptions.stock = rules;
}

function applyCritical(ctx: SettingsContext, assumptions: Assumptions, id: string, value: SettingValue): void {
  const parts = id.split(".");
  const supplier = parts[1] ?? "";
  const buyer = parts[2] ?? "";
  const on = value === true;
  const index = assumptions.critical.findIndex(
    (pair) => pair.supplier === supplier && pair.buyer === buyer,
  );
  const defOn = defaultPairOn(ctx, supplier, buyer);
  if (!on && defOn === null) {
    if (index >= 0) assumptions.critical.splice(index, 1);
    return;
  }
  if (!on && defOn !== null && index < 0) return;
  const setBy: "default" | "user" = defOn === on ? "default" : "user";
  const pair: CriticalPair = { supplier, buyer, on, setBy };
  if (index >= 0) assumptions.critical[index] = pair;
  else assumptions.critical.push(pair);
}

function applyEndUse(ctx: SettingsContext, assumptions: Assumptions, id: string, value: SettingValue): void {
  const parts = id.split(".");
  const product = parts[1] ?? "";
  const sector = parts[2] ?? "";
  const index = assumptions.endUse.findIndex((entry) => entry.product === product);
  if (value === null) {
    if (index < 0) assumptions.endUse.push({ product, shares: null });
    else assumptions.endUse[index] = { product, shares: null };
    return;
  }
  if (typeof value !== "number") return;
  const info = findProduct(ctx, product);
  const sectors = info?.userSectors ?? [sector];
  const existing = assumptions.endUse.find((entry) => entry.product === product);
  const current = existing?.shares ?? sectors.map((code) => ({ sector: code, share: 1 / sectors.length }));
  const shares = current.map((entry) => (entry.sector === sector ? { ...entry, share: clamp(value, 0, 1) } : entry));
  if (!shares.some((entry) => entry.sector === sector)) shares.push({ sector, share: clamp(value, 0, 1) });
  const normalized = normalizeEndUse(shares) ?? [];
  if (index >= 0) assumptions.endUse[index] = { product, shares: normalized };
  else assumptions.endUse.push({ product, shares: normalized });
}

/** One patch entry applied to a copy of the shock, assumptions and caps. */
function applyOne(
  ctx: SettingsContext,
  shock: Shock,
  assumptions: Assumptions,
  caps: RunCaps,
  id: string,
  value: SettingValue,
): Shock {
  let nextShock = shock;
  switch (id) {
    case "shock.source":
      if (typeof value === "string" && nextShock.kind === "industry") nextShock = { ...nextShock, source: value };
      return nextShock;
    case "shock.product":
      if (typeof value === "string" && nextShock.kind === "product") nextShock = { ...nextShock, product: value };
      return nextShock;
    case "shock.exporter":
      if (typeof value === "string" && nextShock.kind === "product") nextShock = { ...nextShock, exporter: value };
      return nextShock;
    case "shock.cut":
      if (typeof value === "number") nextShock = { ...nextShock, cut: clamp(value, 0, 1) };
      return nextShock;
    case "shock.destinations":
      if (value === "all") nextShock = { ...nextShock, destinations: "all" };
      else if (Array.isArray(value)) nextShock = { ...nextShock, destinations: [...value] };
      return nextShock;
    case "shock.durationDays":
      if (typeof value === "number") {
        nextShock = { ...nextShock, durationDays: Math.round(clamp(value, 1, 3650)) };
      }
      return nextShock;
    case "caps.thresholdUsd":
      if (typeof value === "number") caps.thresholdUsd = value;
      return nextShock;
    case "caps.maxSteps":
      if (value === null) caps.maxSteps = null;
      else if (typeof value === "number") caps.maxSteps = Math.round(clamp(value, MIN_STEP_CAP, MAX_STEP_CAP));
      return nextShock;
    default:
      break;
  }
  if (id.startsWith("stock.")) {
    applyStock(ctx, assumptions, id, value);
    return nextShock;
  }
  if (id.startsWith("critical.")) {
    applyCritical(ctx, assumptions, id, value);
    return nextShock;
  }
  if (id.startsWith("endUse.")) {
    applyEndUse(ctx, assumptions, id, value);
    return nextShock;
  }
  if (id.startsWith("substitution.")) {
    const parts = id.split(".");
    const share = typeof value === "number" ? clamp(value, 0, 1) : 0;
    if (parts.length === 2) {
      const supplier = parts[1] ?? "";
      for (const buyer of buyersForKey(ctx, supplier)) {
        setSubstitutionShare(assumptions, supplier, buyer, share);
      }
    } else if (parts.length === 3) {
      setSubstitutionShare(assumptions, parts[1] ?? "", parts[2] ?? "", share);
    }
  }
  return nextShock;
}

/** A patch applied over the scenario's shock, assumptions and caps. */
export function applySettingPatch(ctx: SettingsContext, patch: SettingPatch): AppliedSettings {
  let shock = ctx.shock;
  const assumptions = cloneAssumptions(ctx.assumptions);
  const caps: RunCaps = { ...ctx.caps };
  for (const [id, value] of Object.entries(patch)) {
    shock = applyOne(ctx, shock, assumptions, caps, id, value);
  }
  return { shock, assumptions, caps };
}

/* ------------------------------------------------------------ validate */

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

function isCount(a: SettingValue): a is string[] {
  return Array.isArray(a);
}

function validateValue(
  ctx: SettingsContext,
  descriptor: SettingDescriptor,
  value: SettingValue,
): string | null {
  const { id, type } = descriptor;
  switch (type) {
    case "percent": {
      if (typeof value !== "number" || !Number.isFinite(value)) return "Must be a number from 0 to 100%.";
      const min = descriptor.min ?? 0;
      const max = descriptor.max ?? 1;
      if (value < min || value > max) return `Must be from ${formatShare(min)} to ${formatShare(max)}.`;
      return null;
    }
    case "days": {
      if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) {
        return "Must be a whole number of days.";
      }
      const min = descriptor.min ?? 1;
      const max = descriptor.max ?? 3650;
      if (value < min || value > max) return `Must be from ${daysText(min)} to ${daysText(max)}.`;
      return null;
    }
    case "boolean":
      return typeof value === "boolean" ? null : "Must be true or false.";
    case "industry":
      if (typeof value !== "string" || value.length === 0) return "Must be an industry id.";
      {
        const { country, sector } = splitIndustryId(value);
        if (!ctx.sectors.some((entry) => entry.code === sector)) return "Must name a known sector.";
        if (!ctx.countries.some((entry) => entry.iso3 === country)) return "Must name a known country.";
      }
      return null;
    case "product":
      return typeof value === "string" && ctx.products.some((product) => product.hs6 === value)
        ? null
        : "Must be a known product code.";
    case "country":
      return typeof value === "string" && ctx.countries.some((country) => country.iso3 === value)
        ? null
        : "Must be a known country code.";
    case "destinations": {
      if (value === "all") return null;
      if (!isCount(value)) return "Must be all countries or a list of country codes.";
      const bad = value.find((code) => !ctx.countries.some((country) => country.iso3 === code));
      return bad ? `Unknown country: ${bad}.` : null;
    }
    case "stock": {
      if (value === null) return null;
      if (typeof value === "string") {
        const options = descriptor.options ?? [];
        return options.some((option) => option.value === value) ? null : "Must be one of the offered choices.";
      }
      if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) {
        return "Must be a whole number of days or a choice.";
      }
      if (value < 0 || value > 365) return "Must be from 0 to 365 days.";
      return null;
    }
    case "enum": {
      if (id === "caps.thresholdUsd") {
        return typeof value === "number" && (CUT_OFF_CHOICES as readonly number[]).includes(value)
          ? null
          : "The cut-off must be USD 0, 100K, 1M or 10M.";
      }
      if (id === "caps.maxSteps") {
        if (value === null) return null;
        if (typeof value === "number" && Number.isInteger(value) && value >= MIN_STEP_CAP && value <= MAX_STEP_CAP) {
          return null;
        }
        return `The step cap must be a whole number from ${MIN_STEP_CAP} to ${MAX_STEP_CAP}, or no cap.`;
      }
      const options = descriptor.options ?? [];
      return options.some((option) => option.value === String(value)) ? null : "Must be one of the offered choices.";
    }
    case "usd":
    case "integer":
      return typeof value === "number" && Number.isFinite(value) ? null : "Must be a number.";
    default:
      return null;
  }
}

function dynamicDescriptor(ctx: SettingsContext, id: string): SettingDescriptor | null {
  const parts = id.split(".");
  // One days-of-stock value for every buyer of a supplier the stock table has no rule for
  // (a "More stock" fix on most shocks). It ranks above buyer and group rules.
  if (parts[0] === "stock" && parts[1] === "supplier" && parts.length === 3) {
    const supplier = parts[2] ?? "";
    const supplierOk =
      ctx.sectors.some((sector) => sector.code === supplier) ||
      ctx.products.some((product) => `HS:${product.hs6}` === supplier);
    if (!supplierOk) return null;
    return {
      id,
      label: `How long do buyers' stocks of ${supplierShort(ctx, supplier)} last?`,
      help: TERMS.daysOfStock.tip,
      type: "stock",
      section: "advanced",
      applies: true,
      default: 0,
      min: 0,
      max: 365,
      unit: "days",
    };
  }
  if (parts[0] === "critical" && parts.length === 3) {
    const supplier = parts[1] ?? "";
    const buyer = parts[2] ?? "";
    if (!ctx.sectors.some((sector) => sector.code === buyer)) return null;
    const supplierOk =
      ctx.sectors.some((sector) => sector.code === supplier) ||
      ctx.products.some((product) => `HS:${product.hs6}` === supplier);
    if (!supplierOk || supplier === buyer) return null;
    return {
      id,
      label: "Critical input",
      help: TERMS.criticalInput.tip,
      type: "boolean",
      section: "questions",
      applies: true,
      default: false,
    };
  }
  if (parts[0] === "substitution" && parts.length === 3) {
    const supplier = parts[1] ?? "";
    const buyer = parts[2] ?? "";
    if (!ctx.sectors.some((sector) => sector.code === buyer)) return null;
    const supplierOk =
      ctx.sectors.some((sector) => sector.code === supplier) ||
      ctx.products.some((product) => `HS:${product.hs6}` === supplier);
    if (!supplierOk) return null;
    return {
      id,
      label: "Substitution",
      help: TERMS.substitution.tip,
      type: "percent",
      section: "advanced",
      applies: true,
      default: 0,
      min: 0,
      max: 1,
      unit: "percent",
    };
  }
  return null;
}

/** Check a patch keyed by setting ids. Returns every error, not just the first. */
export function validateSettingPatch(ctx: SettingsContext, patch: SettingPatch): ValidationResult {
  const schema = new Map(settingSchema(ctx).map((descriptor) => [descriptor.id, descriptor]));
  const errors: string[] = [];
  for (const [id, value] of Object.entries(patch)) {
    const descriptor = schema.get(id) ?? dynamicDescriptor(ctx, id);
    if (!descriptor) {
      errors.push(`Unknown setting: ${id}.`);
      continue;
    }
    if (!descriptor.applies) {
      errors.push(`The setting ${id} does not apply to this shock.`);
      continue;
    }
    const message = validateValue(ctx, descriptor, value);
    if (message) errors.push(`${id}: ${message}`);
  }
  return { ok: errors.length === 0, errors };
}

/* ---------------------------------------------------------- describe */

function optionLabel(descriptor: SettingDescriptor | undefined, value: SettingValue): string | null {
  if (!descriptor?.options) return null;
  const found = descriptor.options.find((option) => option.value === String(value));
  return found ? found.label : null;
}

function displayValue(descriptor: SettingDescriptor | undefined, value: SettingValue, active?: string): string {
  if (descriptor?.type === "stock") {
    if (value === null) return "no stock";
    const option = active ? optionLabel(descriptor, active) : null;
    return option ?? daysText(Number(value));
  }
  if (value === null) return "default";
  switch (descriptor?.type) {
    case "percent":
      return formatShare(Number(value));
    case "days":
      return daysText(Number(value));
    case "usd":
      return cutOffChoiceLabel(Number(value));
    case "boolean":
      return value === true ? "on" : "off";
    case "destinations":
      return value === "all" ? "all countries" : destinationsText(value as string[]);
    case "enum": {
      const label = optionLabel(descriptor, value);
      return label ?? String(value);
    }
    default:
      return String(value);
  }
}

/** Plain-language list of what a patch changes, comparing effective values. */
export function describeChanges(before: SettingsContext, after: SettingsContext): string[] {
  const beforeById = new Map(effectiveSettings(before).map((setting) => [setting.id, setting]));
  const afterById = new Map(effectiveSettings(after).map((setting) => [setting.id, setting]));
  const descriptors = new Map(settingSchema(after).map((descriptor) => [descriptor.id, descriptor]));
  const ids = new Set([...beforeById.keys(), ...afterById.keys()]);
  const changes: string[] = [];
  for (const id of ids) {
    const previous = beforeById.get(id);
    const next = afterById.get(id);
    const descriptor = descriptors.get(id);
    const label = descriptor?.label ?? id;
    if (!previous && next) {
      changes.push(settingChangeSentence(label, "not set", displayValue(descriptor, next.value, next.active)));
      continue;
    }
    if (previous && !next) {
      changes.push(settingChangeSentence(label, displayValue(descriptor, previous.value, previous.active), "not set"));
      continue;
    }
    if (!previous || !next) continue;
    if (sameValue(previous.value, next.value) && previous.active === next.active) continue;
    const from = displayValue(descriptor, previous.value, previous.active);
    const to = displayValue(descriptor, next.value, next.active);
    changes.push(settingChangeSentence(label, from, to));
  }
  return changes;
}

/* -------------------------------------------------------------- preview */

/** Apply a patch and return its effective values, its changes and the run input. */
export function previewSettings(ctx: SettingsContext, patch: SettingPatch): SettingsPreview {
  const applied = applySettingPatch(ctx, patch);
  const after: SettingsContext = {
    ...ctx,
    shock: applied.shock,
    assumptions: applied.assumptions,
    caps: applied.caps,
  };
  return {
    effective: effectiveSettings(after),
    changes: describeChanges(ctx, after),
    shock: applied.shock,
    assumptions: applied.assumptions,
    caps: applied.caps,
    name: readableScenarioName(applied.shock, applied.assumptions, ctx),
  };
}

/* ---------------------------------------------------------------- names */

function stockNameForShock(ctx: SettingsContext, shock: Shock, assumptions: Assumptions): string | null {
  const input = loadStockInputKey(ctx, shock);
  const rules = assumptions.stock ?? [];
  const rule =
    rules.find((entry) => entry.supplier === input && entry.buyer === ANY) ??
    rules.find((entry) => entry.supplier === input);
  if (!rule) return null;
  const option = activeStockOption(rule);
  if (option) return `${option.name} stocks`;
  return `${daysText(rule.days)} of stock`;
}

function loadStockInputKey(ctx: SettingsContext, shock: Shock): string {
  if (shock.kind === "industry") return splitIndustryId(shock.source).sector;
  const product = findProduct(ctx, shock.product);
  return product?.sourceSector ?? `HS:${shock.product}`;
}

/** "Aland parts, 180 days, thin stocks" from a shock, its assumptions and the schema. */
export function readableScenarioName(shock: Shock, assumptions: Assumptions, ctx: SettingsContext): string {
  const countryCode = shock.kind === "industry" ? splitIndustryId(shock.source).country : shock.exporter;
  const noun =
    shock.kind === "industry"
      ? supplierShort(ctx, splitIndustryId(shock.source).sector)
      : (findProduct(ctx, shock.product)?.noun ?? shock.product);
  const parts = [`${countryName(ctx, countryCode)} ${noun}`, daysText(durationOf(shock))];
  const stock = stockNameForShock(ctx, shock, assumptions);
  if (stock) parts.push(stock);
  return parts.join(", ");
}

/** Append " (2)", " (3)" once, never stacking suffixes like "-assumptions-assumptions". */
export function uniqueScenarioName(base: string, used: Iterable<string>): string {
  const taken = new Set(used);
  const clean = base.replace(/\s*\(\d+\)\s*$/, "").trim() || "scenario";
  if (!taken.has(clean)) return clean;
  for (let suffix = 2; ; suffix += 1) {
    const candidate = `${clean} (${suffix})`;
    if (!taken.has(candidate)) return candidate;
  }
}

/* ---------------------------------------------------------------- reset */

/** A patch that puts one section back to Ripple's defaults. */
export function resetSectionPatch(ctx: SettingsContext, section: SettingSection): SettingPatch {
  const patch: SettingPatch = {};
  const schema = settingSchema(ctx);
  if (section === "shock") {
    return {
      "shock.cut": ctx.shock.cut,
      "shock.destinations": ctx.shock.destinations,
      "shock.durationDays": durationOf(ctx.shock),
      ...(ctx.shock.kind === "industry"
        ? { "shock.source": ctx.shock.source }
        : { "shock.product": ctx.shock.product, "shock.exporter": ctx.shock.exporter }),
    };
  }
  for (const descriptor of schema) {
    if (descriptor.section !== section) continue;
    if (descriptor.type === "stock") {
      const entry = entryById(stockEntries(ctx), descriptor.id);
      const def = entry?.def;
      if (def?.active) patch[descriptor.id] = def.active;
      else patch[descriptor.id] = def ? def.days : null;
    } else if (descriptor.id.startsWith("critical.")) {
      patch[descriptor.id] = descriptor.default;
    } else if (descriptor.id.startsWith("substitution.")) {
      patch[descriptor.id] = 0;
    } else if (descriptor.id.startsWith("endUse.")) {
      patch[descriptor.id] = null;
    } else if (descriptor.id === "caps.thresholdUsd") {
      patch[descriptor.id] = ctx.defaultCaps.thresholdUsd;
    } else if (descriptor.id === "caps.maxSteps") {
      patch[descriptor.id] = ctx.defaultCaps.maxSteps;
    }
  }
  return patch;
}

/** A patch that puts every section back to Ripple's defaults. */
export function resetAllPatch(ctx: SettingsContext): SettingPatch {
  return {
    ...resetSectionPatch(ctx, "shock"),
    ...resetSectionPatch(ctx, "questions"),
    ...resetSectionPatch(ctx, "advanced"),
  };
}

/**
 * A reset patch built from the schema alone, so the app can reset a section
 * without holding Ripple's default assumptions. Stock choices use the option
 * name whose days match the default, so the tag goes back to "Default".
 */
export function resetPatchForSchema(schema: SettingDescriptor[], section: SettingSection): SettingPatch {
  const patch: SettingPatch = {};
  for (const descriptor of schema) {
    if (descriptor.section !== section || !descriptor.applies) continue;
    if (descriptor.type === "stock") {
      const option = descriptor.stock?.options?.find((entry) => entry.days === descriptor.default);
      patch[descriptor.id] = option ? option.name : descriptor.default;
    } else {
      patch[descriptor.id] = descriptor.default;
    }
  }
  return patch;
}

/** The default caps and a context for a scenario; convenience for callers. */
export function settingsContext(
  scenario: { shock: Shock; assumptions: Assumptions; caps?: RunCaps },
  defaults: { assumptions: Assumptions; caps?: RunCaps },
  sectors: SectorInfo[],
  products: ProductInfo[],
  countries: SettingsContext["countries"],
): SettingsContext {
  return {
    shock: scenario.shock,
    assumptions: scenario.assumptions,
    caps: scenario.caps ?? defaults.caps ?? defaultRunCaps(),
    defaultAssumptions: defaults.assumptions,
    defaultCaps: defaults.caps ?? defaultRunCaps(),
    sectors,
    products,
    countries,
  };
}

/** A short word for a stock basis, for tags and change lists. */
export function basisWord(basis: SettingBasis): string {
  return stockBasisWord(basis);
}

/** "A, B and C" from setting labels (exported so the panel does not rebuild joins). */
export function labelsText(labels: string[]): string {
  return joinList(labels);
}
/* ----------------------------------------------------------------- fixes */

/** The stock question for the shocked input (for example `stock.supplier.C26`), or null when the table has none. */
export function stockQuestionId(ctx: SettingsContext): string | null {
  return stockSettings(ctx).find((descriptor) => descriptor.group === "stock.input")?.id ?? null;
}

/** The one substitution share for every buyer of the shocked input (for example `substitution.C26`). */
export function substitutionQuestionId(ctx: SettingsContext): string {
  return `substitution.${shockedInputKey(ctx.shock)}`;
}

/**
 * What a stock or substitution fix starts from: the parent's days of stock of
 * the shocked input and the share its buyers replace (0 when the buyers
 * differ, which the panel shows as mixed).
 */
export function fixBaseValues(ctx: SettingsContext): { stockDays: { min: number; max: number }; share: number } {
  const input = stockInputKey(ctx);
  const rules = ctx.assumptions.stock ?? [];
  // Days each buyer sector holds of the shocked input, by the engine's order of rules.
  const days = buyersForKey(ctx, input).map((buyer) => stockDaysFor(rules, input, buyer));
  const min = days.length > 0 ? Math.min(...days) : 0;
  const max = days.length > 0 ? Math.max(...days) : 0;
  return { stockDays: { min, max }, share: commonSubstitution(ctx) ?? 0 };
}

/**
 * Days of stock a buyer sector holds of a supplier. Order of rules: exact
 * pair, the supplier into any buyer, a group rule, any supplier into the
 * buyer, any into any. A rule marked `atLeast` gives the larger of its days and
 * what the remaining rules give. Both engines use this lookup
 * (engine/src/stock.ts calls it).
 */
export function stockDaysFor(rules: readonly StockRule[], supplier: string, buyer: string): number {
  let best: { rank: number; days: number; rule: StockRule } | null = null;
  for (const rule of rules) {
    let rank: number;
    if (rule.supplierIn) {
      if (!groupRuleCovers(rule, supplier, buyer)) continue;
      rank = 2;
    } else if (rule.supplier === supplier && rule.buyer === buyer) rank = 0;
    else if (rule.supplier === supplier && rule.buyer === ANY) rank = 1;
    else if (rule.supplier === ANY && rule.buyer === buyer) rank = 3;
    else if (rule.supplier === ANY && rule.buyer === ANY) rank = 4;
    else continue;
    const value = Number.isFinite(rule.days) && rule.days > 0 ? rule.days : 0;
    if (!best || rank < best.rank) best = { rank, days: value, rule };
  }
  if (!best) return 0;
  if (!best.rule.atLeast) return best.days;
  const chosen = best.rule;
  const before =
    chosen.atLeastOverDays !== undefined
      ? Math.max(0, chosen.atLeastOverDays)
      : stockDaysFor(rules.filter((rule) => rule !== chosen), supplier, buyer);
  return Math.max(best.days, before);
}

/**
 * A stock fix's rules become floors (`atLeast`): each buyer keeps the days it
 * held in the baseline (`parent`) where those are higher. A rule that existed
 * in the baseline remembers its old days in `atLeastOverDays`.
 */
export function withStockFloors(assumptions: Assumptions, parent: Assumptions, settingIds: readonly string[]): Assumptions {
  if (!assumptions.stock) return assumptions;
  const ids = new Set(settingIds);
  const before = new Map((parent.stock ?? []).map((rule) => [stockSettingId(rule), rule]));
  return {
    ...assumptions,
    stock: assumptions.stock.map((rule) => {
      const id = stockSettingId(rule);
      if (!ids.has(id)) return rule;
      const old = before.get(id);
      const over = old && Number.isFinite(old.days) ? { atLeastOverDays: Math.max(0, old.days) } : {};
      return { ...rule, atLeast: true, ...over };
    }),
  };
}

/**
 * The settings patch a stock or substitution fix makes on its parent, through
 * the same setting ids as Scenario settings: the stock question for the
 * shocked input, or the one substitution share for every buyer of it. They
 * apply to every industry that buys the input, from any country, at every
 * step. A move fix changes no setting (null).
 */
export function fixSettingPatch(ctx: SettingsContext, fix: Fix): SettingPatch | null {
  if (fix.kind === "move") return null;
  if (fix.kind === "substitution") return { [substitutionQuestionId(ctx)]: fix.share };
  const id = stockQuestionId(ctx) ?? `stock.supplier.${stockInputKey(ctx)}`;
  return { [id]: fix.days };
}
