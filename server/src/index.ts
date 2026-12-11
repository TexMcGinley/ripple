// Server entry point. Opens the base data once, builds the engine model and
// serves the API plus the built app.
import { existsSync, mkdirSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { pathsFor } from "./config.js";
import { ensurePresetsUnzipped } from "./scenario/preset-files.js";
import { loadBaseData } from "./data/load-base.js";
import { loadStaticData } from "./data/static.js";
import { loadStockCover } from "./data/stock-cover.js";
import { ScenarioService } from "./scenario/service.js";
import { createApp, type ServiceHolder } from "./app.js";
import { DEFAULT_PORT, portInUseMessage } from "@ripple/shared";
import { portTaken } from "./port.js";

function portFromEnv(): number {
  const raw = process.env.PORT;
  if (!raw) return DEFAULT_PORT;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_PORT;
}

async function main(): Promise<void> {
  const paths = pathsFor();
  mkdirSync(paths.scenarios, { recursive: true });
  if (!existsSync(paths.baseStore)) {
    console.error("stores/base.rl not found; run npm run build:store");
    process.exit(1);
  }
  // Listen first so the app can show a loading state while the base store loads.
  const holder: ServiceHolder = { current: null, error: null };
  const port = portFromEnv();
  if (await portTaken(port)) {
    console.error(portInUseMessage(port));
    process.exit(1);
  }
  const app = createApp({ holder, appDist: paths.appDist, repoPath: paths.root, url: `http://localhost:${port}` });
  const server = app.listen(port, () => {
    console.log(`Ripple on http://localhost:${port} (loading the base store)`);
  });
  server.on("error", (error: NodeJS.ErrnoException) => {
    console.error(error.code === "EADDRINUSE" ? portInUseMessage(port) : error.message);
    process.exit(1);
  });
  // Let the first page load be served before the long synchronous load starts.
  await new Promise((resolve) => setTimeout(resolve, 200));

  // Presets are committed as .rl.gz (GitHub's file size limit); unzip before opening.
  try {
    for (const result of await ensurePresetsUnzipped(paths.presets)) {
      if (result.unzipped) console.log(`Unzipped ${basename(result.rlPath)} in ${Math.round(result.ms)} ms`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Could not unzip a preset store: ${message}`);
  }

  let base;
  try {
    base = loadBaseData(paths.baseStore);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Could not open stores/base.rl: ${message}`);
    console.error("Run npm run build:store to rebuild the base store.");
    holder.error = `Could not open stores/base.rl: ${message}. Run npm run build:store.`;
    return;
  }
  console.log(`Base data loaded from ${base.baseFile} in ${base.loadMs} ms`);

  const staticData = loadStaticData(paths);
  const service = new ScenarioService({
    root: paths.root,
    base,
    baseStorePath: paths.baseStore,
    scenariosDir: paths.scenarios,
    registryPath: paths.registry,
    presetsPath: paths.presetsJson,
    childScript: fileURLToPath(new URL("./store/child/scenario-child.mjs", import.meta.url)),
    staticData,
    stockRules: loadStockCover(paths.stockCover),
    dataVersion: staticData.modelMeta?.run_date ?? "v1",
  });
  holder.current = service;
  // Open both preset stores and read their results in the background (spec 4.3).
  const warm = performance.now();
  void service.warmPresets().then(() => {
    console.log(`Preset stores open and read in ${Math.round(performance.now() - warm)} ms`);
  });

  const stop = (): void => {
    (holder.current?.closeAll() ?? Promise.resolve())
      .catch(() => undefined)
      .finally(() => {
        server.close(() => process.exit(0));
      });
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});