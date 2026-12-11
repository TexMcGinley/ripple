// Loads the days of stock (data/model/stock_cover.json) as assumption rules.
import { existsSync, readFileSync } from "node:fs";
import type { StockRule } from "@ripple/shared";
import { parseStockCover } from "@ripple/shared";

export function loadStockCover(path: string): StockRule[] {
  if (!existsSync(path)) return [];
  try {
    return parseStockCover(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    return [];
  }
}
