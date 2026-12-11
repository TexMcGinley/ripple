// Filesystem layout. Every path the server uses is resolved from the repo
// root, so `npm run serve -w server` works from any working directory.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export interface Paths {
  root: string;
  baseStore: string;
  scenarios: string;
  registry: string;
  presets: string;
  presetsJson: string;
  model: string;
  exporters: string;
  indicators: string;
  modelMeta: string;
  stockCover: string;
  appDist: string;
}

/**
 * Walk up from this module until a directory holds the workspaces marker.
 * The compiled module sits in server/dist/src, the source in server/src, and
 * both reach the repo root the same way.
 */
export function findRepoRoot(start = dirname(fileURLToPath(import.meta.url))): string {
  let dir = start;
  for (;;) {
    if (existsSync(join(dir, "server", "package.json")) && existsSync(join(dir, "shared", "package.json"))) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) return process.cwd();
    dir = parent;
  }
}

export function pathsFor(root = findRepoRoot()): Paths {
  const model = join(root, "data", "model");
  return {
    root,
    baseStore: join(root, "stores", "base.rl"),
    scenarios: join(root, "scenarios"),
    registry: join(root, "scenarios", "registry.json"),
    presets: join(root, "stores", "presets"),
    presetsJson: join(root, "stores", "presets", "presets.json"),
    model,
    exporters: join(model, "exporters.json"),
    indicators: join(model, "indicators.json"),
    modelMeta: join(model, "meta.json"),
    stockCover: join(model, "stock_cover.json"),
    appDist: join(root, "app", "dist"),
  };
}

/** URL-safe file stem from a scenario name (the app uses the same rule for the next free name). */
export { scenarioSlug as slugify } from "@ripple/shared";