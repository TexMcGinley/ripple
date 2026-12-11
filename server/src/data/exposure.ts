// How much each industry sells abroad, from the base store's SUPPLIES links.
// A shock cuts exports, so it can only pass on what is sold to buyers in
// another country or region. Computed once per base and cached.
import type { IndustryExposure, Shock, ShockExposure } from "@ripple/shared";
import type { BaseData } from "./types.js";

interface ExposureIndex {
  outputUsd: Map<string, number>;
  abroadUsd: Map<string, number>;
  /** Product hs6 to the exporter's exports of it to other countries. */
  productAbroadUsd: Map<string, { exporter: string; usd: number }>;
}

const cache = new WeakMap<BaseData, ExposureIndex>();

/**
 * Sum of each seller's SUPPLIES value to buyers in another country or region.
 * Industries with no such link are left out (read them as 0).
 */
export function abroadSalesByIndustry(
  industries: { id: string; country: string }[],
  links: { seller: string; buyer: string; valueUsd: number }[],
): Map<string, number> {
  const countryOf = new Map(industries.map((row) => [row.id, row.country]));
  const sums = new Map<string, number>();
  for (const link of links) {
    const from = countryOf.get(link.seller);
    const to = countryOf.get(link.buyer);
    if (from === undefined || to === undefined || from === to) continue;
    sums.set(link.seller, (sums.get(link.seller) ?? 0) + link.valueUsd);
  }
  return sums;
}

function buildIndex(base: BaseData): ExposureIndex {
  const productAbroadUsd = new Map<string, { exporter: string; usd: number }>();
  for (const product of base.input.products) {
    const usd = product.flows.filter((flow) => flow.country !== product.exporter).reduce((sum, flow) => sum + flow.valueUsd, 0);
    productAbroadUsd.set(product.hs6, { exporter: product.exporter, usd });
  }
  return {
    outputUsd: new Map(base.industries.map((row) => [row.id, row.outputUsd])),
    abroadUsd: abroadSalesByIndustry(base.input.industries, base.input.links),
    productAbroadUsd,
  };
}

function indexFor(base: BaseData): ExposureIndex {
  let index = cache.get(base);
  if (!index) {
    index = buildIndex(base);
    cache.set(base, index);
  }
  return index;
}

/** Builds the index now (call at load) so the first settings view is fast. */
export function warmExposure(base: BaseData): void {
  indexFor(base);
}

/**
 * Every industry of one country with its output and its sales to industries
 * abroad, largest sales first (the "Build my own shock" list).
 */
export function countryExposure(country: string, base: BaseData): IndustryExposure[] {
  const index = indexFor(base);
  return base.industries
    .filter((row) => row.country === country)
    .map((row) => ({ id: row.id, outputUsd: row.outputUsd, abroadUsd: index.abroadUsd.get(row.id) ?? 0 }))
    .sort((a, b) => b.abroadUsd - a.abroadUsd || a.id.localeCompare(b.id));
}

/**
 * Trade abroad of a shock's source. Null for an unknown industry, and for a
 * product shock whose flows are not in the data or whose exporter is not the
 * product's own (the trade data holds only that exporter's flows).
 */
export function shockExposure(shock: Shock, base: BaseData): ShockExposure | null {
  const index = indexFor(base);
  if (shock.kind === "industry") {
    const outputUsd = index.outputUsd.get(shock.source);
    if (outputUsd === undefined) return null;
    return { kind: "industry", outputUsd, abroadUsd: index.abroadUsd.get(shock.source) ?? 0 };
  }
  const product = index.productAbroadUsd.get(shock.product);
  if (!product || product.exporter !== shock.exporter) return null;
  return { kind: "product", outputUsd: null, abroadUsd: product.usd };
}
