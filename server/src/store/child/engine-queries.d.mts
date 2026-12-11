// Types for engine-queries.mjs (plain JavaScript, shared with the scenario child).
export interface StockOverrideText {
  supplier: string;
  buyer: string;
  days: number;
  /** Group override: member supplier and buyer sector codes. */
  suppliersIn?: readonly string[];
  buyersIn?: readonly string[];
}

export interface SubstitutionPairText {
  supplier: string;
  buyer: string;
  share: number;
}

export function checkCode(code: string): string;
export function stockExpr(overrides: readonly StockOverrideText[], sellerSector: string, buyer: string): string;
export function stockParts(overrides: readonly StockOverrideText[], sellerSector: string, buyer: string): { seller: string; pair: string | null; group: string | null };
export function linkStockExpr(parts: { pair: string | null; group: string | null }, buyer: string): string;
export function subExpr(pairs: readonly SubstitutionPairText[], sellerSector: string, buyerSector: string): string;
export function pathQuery(overrides: readonly StockOverrideText[]): string;
export function ringQueries(overrides: readonly StockOverrideText[]): { first: string; one: string; two: string };
export const UPSTREAM_MIN_USD: number;
export const UPSTREAM_QUERY: string;
