// Scenario identity and the plain-language shock sentence.
import type { Assumptions, Fix, Shock } from "@ripple/shared";
import { nextFreeScenarioId, shockSentence, splitIndustryId } from "@ripple/shared";
import type { BaseData } from "../data/types.js";

export function sourceIndustryId(shock: Shock, base: BaseData): string {
  if (shock.kind === "industry") return shock.source;
  const product = base.products.find((p) => p.hs6 === shock.product);
  return product ? `${shock.exporter}_${product.sourceSector}` : shock.exporter;
}

function countryName(code: string, base: BaseData): string {
  return base.countries.find((c) => c.iso3 === code)?.name ?? code;
}

function destinationNames(shock: Shock, base: BaseData): string[] | "all" {
  if (shock.destinations === "all") return "all";
  return shock.destinations.map((code) => countryName(code, base));
}

export function shockSentenceFor(shock: Shock, base: BaseData): string {
  if (shock.kind === "industry") {
    const { country, sector } = splitIndustryId(shock.source);
    const noun = base.sectors.find((s) => s.code === sector)?.exportNoun ?? sector;
    return shockSentence(countryName(country, base), noun, shock.cut, destinationNames(shock, base));
  }
  const product = base.products.find((p) => p.hs6 === shock.product);
  const noun = product?.noun || product?.name || shock.product;
  return shockSentence(countryName(shock.exporter, base), noun, shock.cut, destinationNames(shock, base));
}

export function shockCodeLine(shock: Shock): string {
  const cut = `${Math.round(shock.cut * 100)}%`;
  const destinations = shock.destinations === "all" ? "all countries" : shock.destinations.join(", ");
  if (shock.kind === "industry") {
    const { country, sector } = splitIndustryId(shock.source);
    return `${country} ${sector} \u00b7 -${cut} \u00b7 ${destinations}`;
  }
  return `${shock.product} from ${shock.exporter} \u00b7 -${cut} \u00b7 ${destinations}`;
}

export interface NewScenarioInput {
  name: string;
  shock: Shock;
  assumptions: Assumptions;
  fix: Fix | null;
  parentId: string | null;
  preset: boolean;
  created?: string;
}

export interface ScenarioPaths {
  id: string;
  file: string;
  path: string;
}

export function newScenarioPaths(name: string, used: Set<string>): ScenarioPaths {
  const id = nextFreeScenarioId(name, used);
  return { id, file: `${id}.rl`, path: `scenarios/${id}.rl` };
}

/** Preset metadata already carries its own id and file name. */
export function presetPaths(id: string, file: string): ScenarioPaths {
  return { id, file, path: `stores/presets/${file}` };
}