// User scenarios live in scenarios/registry.json. Presets come from
// stores/presets/presets.json and are never written.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { ScenarioMeta } from "@ripple/shared";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isScenarioMeta(value: unknown): value is ScenarioMeta {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.file === "string" &&
    typeof value.path === "string" &&
    typeof value.shock === "object" &&
    value.shock !== null
  );
}

export function readScenarioArray(path: string): ScenarioMeta[] {
  if (!existsSync(path)) return [];
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    const list = Array.isArray(parsed)
      ? parsed
      : isRecord(parsed) && Array.isArray(parsed.scenarios)
        ? parsed.scenarios
        : [];
    return list.filter(isScenarioMeta);
  } catch {
    return [];
  }
}

export class ScenarioRegistry {
  private readonly filePath: string;
  private entries: ScenarioMeta[];

  constructor(filePath: string) {
    this.filePath = filePath;
    this.entries = readScenarioArray(filePath);
  }

  list(): ScenarioMeta[] {
    return [...this.entries];
  }

  get(id: string): ScenarioMeta | undefined {
    return this.entries.find((entry) => entry.id === id);
  }

  usedIds(): Set<string> {
    return new Set(this.entries.map((entry) => entry.id));
  }

  add(meta: ScenarioMeta): void {
    this.entries.push(meta);
    this.save();
  }

  /** Removes a scenario from the registry file. Returns false when it was not listed. */
  remove(id: string): boolean {
    const before = this.entries.length;
    const remaining = this.entries.filter((entry) => entry.id !== id);
    if (remaining.length === before) return false;
    this.entries = remaining;
    this.save();
    return true;
  }

  private save(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const temp = `${this.filePath}.tmp`;
    writeFileSync(temp, `${JSON.stringify(this.entries, null, 2)}\n`, "utf8");
    renameSync(temp, this.filePath);
  }
}