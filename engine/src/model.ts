// The graph as flat arrays. Built once from the base store (or from fixtures in
// tests) and shared by every run. No I/O here.

export interface ProductFlow {
  /** Importing country code. */
  country: string;
  /** Exporter's shipments of the product to this country, USD. */
  valueUsd: number;
  /** The country's imports of the product from all sources, USD. */
  importerTotalUsd: number;
}

export interface ProductData {
  hs6: string;
  name: string;
  exporter: string;
  /** ICIO sector the product belongs to (bridge), e.g. "C25". */
  sourceSector: string;
  /** Sectors of the exporter whose sales set the default end-use weights. */
  endUseSourceSectors: string[];
  /** Buyer sectors that use the product (default end use). */
  userSectors: string[];
  flows: ProductFlow[];
}

export interface ModelInput {
  industries: { id: string; country: string; sector: string; outputUsd: number }[];
  links: { seller: string; buyer: string; valueUsd: number; display: boolean }[];
  /** Full-table inputs of each buyer from each supplier sector. */
  sectorInputs: { buyer: string; sector: string; valueUsd: number }[];
  /** Exports of each industry to each foreign country (intermediate plus final). */
  exports: { industry: string; country: string; valueUsd: number }[];
  products: ProductData[];
}

export interface Model {
  n: number;
  ids: string[];
  indexOf: Map<string, number>;
  output: Float64Array;
  countryCodes: string[];
  countryOf: Int32Array;
  sectorCodes: string[];
  sectorIndex: Map<string, number>;
  sectorOf: Int32Array;
  /** Links grouped by seller (CSR): out[i] = linkStart[i] .. linkStart[i+1]-1. */
  linkStart: Int32Array;
  linkBuyer: Int32Array;
  linkSeller: Int32Array;
  linkValue: Float64Array;
  /** value / seller output: share of the seller's output sold on this link. */
  linkAlloc: Float64Array;
  linkDisplay: Uint8Array;
  /** Links except self-loops, grouped by buyer: inStart[k] .. inStart[k+1]-1 index inLinks. */
  inStart: Int32Array;
  inLinks: Int32Array;
  /** sectorInputs[j * S + s]. */
  sectorInputs: Float64Array;
  /** exports[i * C + c]. */
  exports: Float64Array;
  products: Map<string, ProductData>;
}

export function buildModel(input: ModelInput): Model {
  const n = input.industries.length;
  const ids = input.industries.map((d) => d.id);
  const indexOf = new Map(ids.map((id, i) => [id, i]));
  const countryCodes = [...new Set(input.industries.map((d) => d.country))];
  const countryIndex = new Map(countryCodes.map((c, i) => [c, i]));
  const sectorCodes = [...new Set(input.industries.map((d) => d.sector))];
  const sectorIndex = new Map(sectorCodes.map((s, i) => [s, i]));
  const output = new Float64Array(n);
  const countryOf = new Int32Array(n);
  const sectorOf = new Int32Array(n);
  input.industries.forEach((d, i) => {
    output[i] = d.outputUsd;
    countryOf[i] = countryIndex.get(d.country) ?? -1;
    sectorOf[i] = sectorIndex.get(d.sector) ?? -1;
  });

  const m = input.links.length;
  const seller = new Int32Array(m);
  const buyer = new Int32Array(m);
  input.links.forEach((l, k) => {
    seller[k] = mustIndex(indexOf, l.seller);
    buyer[k] = mustIndex(indexOf, l.buyer);
  });
  // Sort links by seller with a counting sort (stable).
  const linkStart = new Int32Array(n + 1);
  for (let k = 0; k < m; k++) linkStart[(seller[k] as number) + 1]! += 1;
  for (let i = 0; i < n; i++) linkStart[i + 1]! += linkStart[i] as number;
  const cursor = linkStart.slice(0, n);
  const linkBuyer = new Int32Array(m);
  const linkSeller = new Int32Array(m);
  const linkValue = new Float64Array(m);
  const linkAlloc = new Float64Array(m);
  const linkDisplay = new Uint8Array(m);
  input.links.forEach((l, k) => {
    const s = seller[k] as number;
    const pos = cursor[s] as number;
    cursor[s] = pos + 1;
    linkBuyer[pos] = buyer[k] as number;
    linkSeller[pos] = s;
    linkValue[pos] = l.valueUsd;
    const xs = output[s] as number;
    linkAlloc[pos] = xs > 0 ? l.valueUsd / xs : 0;
    linkDisplay[pos] = l.display ? 1 : 0;
  });

  // Links by buyer (self-loops left out), for backward path search. Paths use
  // every kept link, not only display links: display-only paths carried 0.2% of
  // Germany motor vehicles' loss against 36% over all links.
  const inStart = new Int32Array(n + 1);
  for (let pos = 0; pos < m; pos++) if (linkBuyer[pos] !== linkSeller[pos]) inStart[(linkBuyer[pos] as number) + 1]! += 1;
  for (let i = 0; i < n; i++) inStart[i + 1]! += inStart[i] as number;
  const inCursor = inStart.slice(0, n);
  const inLinks = new Int32Array(inStart[n] as number);
  for (let pos = 0; pos < m; pos++) {
    if (linkBuyer[pos] === linkSeller[pos]) continue;
    const b = linkBuyer[pos] as number;
    inLinks[inCursor[b] as number] = pos;
    inCursor[b] = (inCursor[b] as number) + 1;
  }

  const S = sectorCodes.length;
  const sectorInputs = new Float64Array(n * S);
  for (const r of input.sectorInputs) {
    const j = indexOf.get(r.buyer);
    const s = sectorIndex.get(r.sector);
    if (j !== undefined && s !== undefined) sectorInputs[j * S + s] = r.valueUsd;
  }
  const C = countryCodes.length;
  const exports = new Float64Array(n * C);
  for (const r of input.exports) {
    const i = indexOf.get(r.industry);
    const c = countryIndex.get(r.country);
    if (i !== undefined && c !== undefined) exports[i * C + c] = r.valueUsd;
  }

  return {
    n, ids, indexOf, output, countryCodes, countryOf, sectorCodes, sectorIndex, sectorOf,
    linkStart, linkBuyer, linkSeller, linkValue, linkAlloc, linkDisplay, inStart, inLinks,
    sectorInputs, exports, products: new Map(input.products.map((p) => [p.hs6, p])),
  };
}

function mustIndex(indexOf: Map<string, number>, id: string): number {
  const i = indexOf.get(id);
  if (i === undefined) throw new Error(`Unknown industry in links: ${id}`);
  return i;
}

/** Industry index of "<country>_<sector>", or -1. */
export function industryIndex(model: Model, country: string, sector: string): number {
  return model.indexOf.get(`${country}_${sector}`) ?? -1;
}
