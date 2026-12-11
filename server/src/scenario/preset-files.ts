// Preset stores are committed gzipped: the Taiwan preset is over GitHub's
// 100 MB file limit as a plain .rl. `npm run build:presets` writes the .rl and
// then the .gz; the server unzips a preset at start when its .rl is missing or
// older than its .gz. Uses Node's zlib only (no new dependency).
import { createReadStream, createWriteStream, existsSync, readdirSync, renameSync, rmSync, statSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";

export interface UnzipResult {
  rlPath: string;
  unzipped: boolean;
  ms: number;
}

// Copying a time with utimes can lose sub-millisecond precision, so an .rl
// given its .gz's time may look a fraction older. A second of slack absorbs it.
const MTIME_SLACK_MS = 1000;

/** True when the .rl must be (re)written from its .gz. */
export function needsUnzip(rlPath: string, gzPath = `${rlPath}.gz`): boolean {
  if (!existsSync(gzPath)) return false;
  if (!existsSync(rlPath)) return true;
  return statSync(rlPath).mtimeMs + MTIME_SLACK_MS < statSync(gzPath).mtimeMs;
}

/** Writes `<rl>.gz` next to the .rl, then gives the .rl the .gz's time so a start does not unzip it again. */
export async function gzipPreset(rlPath: string): Promise<string> {
  const gzPath = `${rlPath}.gz`;
  const tmp = `${gzPath}.tmp`;
  await pipeline(createReadStream(rlPath), createGzip({ level: 9 }), createWriteStream(tmp));
  renameSync(tmp, gzPath);
  const { atime, mtime } = statSync(gzPath);
  // Windows file times can round down, so make the .rl a second newer than the
  // .gz. Otherwise needsUnzip says a freshly gzipped preset is stale.
  utimesSync(rlPath, atime, new Date(mtime.getTime() + 1000));
  return gzPath;
}

/** Unzips `<rl>.gz` into the .rl when needed. Writes to a temp file first so a crash never leaves half a store. */
export async function ensurePresetUnzipped(rlPath: string): Promise<UnzipResult> {
  const started = performance.now();
  const gzPath = `${rlPath}.gz`;
  if (!needsUnzip(rlPath, gzPath)) return { rlPath, unzipped: false, ms: 0 };
  const tmp = `${rlPath}.tmp`;
  try {
    await pipeline(createReadStream(gzPath), createGunzip(), createWriteStream(tmp));
    renameSync(tmp, rlPath);
  } catch (error) {
    rmSync(tmp, { force: true });
    throw error;
  }
  return { rlPath, unzipped: true, ms: performance.now() - started };
}

/** Unzips every `*.rl.gz` in the presets folder that needs it. */
export async function ensurePresetsUnzipped(presetsDir: string): Promise<UnzipResult[]> {
  if (!existsSync(presetsDir)) return [];
  const results: UnzipResult[] = [];
  for (const name of readdirSync(presetsDir)) {
    if (!name.endsWith(".rl.gz")) continue;
    results.push(await ensurePresetUnzipped(join(presetsDir, name.slice(0, -".gz".length))));
  }
  return results;
}
