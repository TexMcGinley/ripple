import type { ScenarioMeta } from "@ripple/shared";

/** A typed scenario name without a trailing .rl; the server slugifies it. */
export function cleanScenarioName(name: string): string {
  return name.trim().replace(/\.rl$/i, "").trim();
}

/** Default "new file name" when running edited assumptions. */
export function defaultAssumptionsName(file: string): string {
  return `${file.replace(/\.rl$/i, "")}-assumptions`;
}

/** Append a scenario unless it is already listed. */
export function withScenario(list: ScenarioMeta[], scenario: ScenarioMeta): ScenarioMeta[] {
  return list.some((entry) => entry.id === scenario.id) ? list : [...list, scenario];
}

/** "Deleted aland-parts-40.rl." */
export function deletedFileSentence(file: string): string {
  return `Deleted ${file}.`;
}

/** "Exported aland-parts-40.rl. The store file is at scenarios/aland-parts-40.rl." */
export function exportedFileSentence(file: string, path: string): string {
  return `Exported ${file}. The store file is at ${path}.`;
}