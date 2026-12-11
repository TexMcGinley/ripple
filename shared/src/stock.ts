// Days of stock (data/model/stock_cover.json) as assumption rules. Pure, so
// the server's loader and the app's preset check share it.
import type { StockBasis, StockOption, StockRule } from "./types.js";

interface RawRule {
  supplier?: unknown;
  buyer?: unknown;
  days?: unknown;
  source?: unknown;
  year?: unknown;
  placeholder?: unknown;
  note?: unknown;
  basis?: unknown;
  method?: unknown;
  options?: unknown;
  active?: unknown;
  supplierIn?: unknown;
  buyerIn?: unknown;
}

const BASES: readonly StockBasis[] = ["measured", "benchmark", "assumption", "placeholder"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toBasis(value: unknown): StockBasis | null {
  return typeof value === "string" && (BASES as readonly string[]).includes(value) ? (value as StockBasis) : null;
}

function toOption(raw: unknown): StockOption | null {
  if (!isRecord(raw)) return null;
  const days = typeof raw.days === "number" && Number.isFinite(raw.days) ? raw.days : null;
  const basis = toBasis(raw.basis);
  if (typeof raw.name !== "string" || days === null || !basis) return null;
  return {
    name: raw.name,
    label: typeof raw.label === "string" ? raw.label : raw.name,
    days,
    year: typeof raw.year === "number" ? raw.year : null,
    basis,
    source: typeof raw.source === "string" ? raw.source : "",
    method: typeof raw.method === "string" ? raw.method : "",
  };
}

function toCodes(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0 || !value.every((v) => typeof v === "string")) return null;
  return value as string[];
}

function toRule(raw: RawRule, supplierDefault: string): StockRule | null {
  const buyer = typeof raw.buyer === "string" ? raw.buyer : null;
  const supplier = typeof raw.supplier === "string" ? raw.supplier : supplierDefault;
  const days = typeof raw.days === "number" && Number.isFinite(raw.days) ? raw.days : null;
  if (!buyer || days === null) return null;
  const basis = toBasis(raw.basis);
  const rule: StockRule = {
    supplier,
    buyer,
    days,
    source: typeof raw.source === "string" ? raw.source : "",
    year: typeof raw.year === "number" ? raw.year : null,
    // Files written before `basis` existed mark stand-ins with `placeholder`.
    placeholder: basis ? basis === "placeholder" : raw.placeholder !== false,
    setBy: "default",
  };
  const supplierIn = toCodes(raw.supplierIn);
  const buyerIn = toCodes(raw.buyerIn);
  if (supplierIn && buyerIn) {
    rule.supplierIn = supplierIn;
    rule.buyerIn = buyerIn;
  }
  if (typeof raw.note === "string") rule.note = raw.note;
  if (basis) rule.basis = basis;
  if (typeof raw.method === "string") rule.method = raw.method;
  if (Array.isArray(raw.options)) {
    const options = raw.options.map(toOption).filter((o): o is StockOption => o !== null);
    if (options.length > 0) {
      rule.options = options;
      if (typeof raw.active === "string" && options.some((o) => o.name === raw.active)) rule.active = raw.active;
    }
  }
  return rule;
}

/** Overrides first, then the per-buyer defaults; lookup does not depend on order. */
export function parseStockCover(parsed: unknown): StockRule[] {
  if (!isRecord(parsed)) return [];
  const overrides = Array.isArray(parsed.overrides) ? parsed.overrides : [];
  const defaults = Array.isArray(parsed.defaults) ? parsed.defaults : [];
  const rules: StockRule[] = [];
  for (const raw of overrides) if (isRecord(raw)) rules.push(...[toRule(raw, "*")].filter((r): r is StockRule => r !== null));
  for (const raw of defaults) if (isRecord(raw)) rules.push(...[toRule({ ...raw, supplier: "*" }, "*")].filter((r): r is StockRule => r !== null));
  return rules;
}

/** Use one named alternative of a rule (chips: "normal" or "thin"). Rules without it are unchanged. */
export function applyStockOption(rule: StockRule, name: string): StockRule {
  const option = rule.options?.find((o) => o.name === name);
  if (!option) return rule;
  return {
    ...rule,
    days: option.days,
    year: option.year,
    basis: option.basis,
    source: option.source,
    method: option.method,
    placeholder: option.basis === "placeholder",
    setBy: "default",
    active: option.name,
  };
}

/** The rule's named alternative that matches its current days, if any. */
export function activeStockOption(rule: StockRule): StockOption | null {
  if (!rule.options) return null;
  return rule.options.find((o) => o.name === rule.active && o.days === rule.days) ?? rule.options.find((o) => o.days === rule.days) ?? null;
}

/** The rule with named alternatives (chips into every buyer), if the stock table has one. */
export function optionStockRule(stock: readonly StockRule[] | undefined): StockRule | null {
  return (stock ?? []).find((r) => (r.options?.length ?? 0) > 0) ?? null;
}

/** Use a named alternative ("normal", "thin") of the rule that has them. */
export function setStockOption<T extends { stock?: StockRule[] }>(assumptions: T, name: string): T {
  const target = optionStockRule(assumptions.stock);
  if (!target) return assumptions;
  return { ...assumptions, stock: (assumptions.stock ?? []).map((r) => (r === target ? applyStockOption(r, name) : r)) };
}

/** The product key prefix: a product shock's supply is a good. */
const PRODUCT_PREFIX = "HS:";

/** True when a group rule covers this supplier key and buyer sector. */
export function groupRuleCovers(rule: StockRule, supplier: string, buyer: string): boolean {
  if (!rule.supplierIn || !rule.buyerIn) return false;
  return (supplier.startsWith(PRODUCT_PREFIX) || rule.supplierIn.includes(supplier)) && rule.buyerIn.includes(buyer);
}
