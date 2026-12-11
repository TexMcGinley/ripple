// Preset metadata. The store track writes stores/presets/presets.json as
// ScenarioMeta entries (plus optional display fields); until then the list is
// empty.
import { existsSync, readFileSync } from "node:fs";
import type { Assumptions, Fix, MoveFix, PresetInfo, ScenarioMeta, Shock } from "@ripple/shared";
import { defaultAssumptions } from "@ripple/shared";
import type { BaseData } from "../data/types.js";
import { shockCodeLine, shockSentenceFor } from "./meta.js";

export interface PresetBundle {
  metas: ScenarioMeta[];
  infos: PresetInfo[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** A preset's default move for the fix form, when it is a well-formed move. */
function asMoveFix(value: unknown): MoveFix | undefined {
  if (!isRecord(value) || value.kind !== "move") return undefined;
  const { from, to, amountUsd } = value;
  if (typeof from !== "string" || typeof to !== "string" || typeof amountUsd !== "number" || !(amountUsd > 0)) return undefined;
  return { kind: "move", from, to, amountUsd };
}

function isShock(value: unknown): value is Shock {
  if (!isRecord(value)) return false;
  return typeof value.cut === "number" && typeof value.kind === "string";
}

function readEntries(path: string): Record<string, unknown>[] {
  if (!existsSync(path)) return [];
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    const list = Array.isArray(parsed)
      ? parsed
      : isRecord(parsed) && Array.isArray(parsed.presets)
        ? parsed.presets
        : [];
    return list.filter(isRecord);
  } catch {
    return [];
  }
}

export function loadPresets(path: string, base: BaseData): PresetBundle {
  const metas: ScenarioMeta[] = [];
  const infos: PresetInfo[] = [];
  for (const entry of readEntries(path)) {
    const shock = entry.shock;
    if (!isShock(shock)) continue;
    const name = asString(entry.name) ?? asString(entry.title) ?? asString(entry.id) ?? "preset";
    const id = asString(entry.id) ?? name;
    const file = asString(entry.file) ?? `${id}.rl`;
    const assumptions = (isRecord(entry.assumptions) ? (entry.assumptions as unknown as Assumptions) : defaultAssumptions());
    const fix = isRecord(entry.fix) ? (entry.fix as unknown as Fix) : null;
    const sentence = asString(entry.sentence) ?? shockSentenceFor(shock, base);
    const meta: ScenarioMeta = {
      id,
      name,
      file,
      path: asString(entry.path) ?? `stores/presets/${file}`,
      parentId: null,
      created: asString(entry.created) ?? "",
      shock,
      assumptions,
      fix,
      preset: true,
      sentence,
    };
    metas.push(meta);
    const defaultFix = asMoveFix(entry.defaultFix);
    infos.push({
      ...(defaultFix ? { defaultFix } : {}),
      id,
      title: asString(entry.title) ?? name,
      sentence,
      file,
      shock,
      codeLine: asString(entry.codeLine) ?? shockCodeLine(shock),
      headline: asString(entry.headline) ?? "",
      factLine: asString(entry.factLine) ?? "",
    });
  }
  return { metas, infos };
}