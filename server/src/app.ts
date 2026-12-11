// HTTP surface. Types come from @ripple/shared so the app and server cannot
// drift apart.
import { existsSync } from "node:fs";
import { join } from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import { AGENT_CLIENT_HEADER, AGENT_CLIENT_MCP, API, DEFAULT_RIPPLE_URL } from "@ripple/shared";
import type { AgentActivityBody, AgentConnect, CreateScenarioBody, FixBody, ScenarioResults, SettingsPatchBody } from "@ripple/shared";
import type { ScenarioService } from "./scenario/service.js";
import { BadRequestError, BusyError, ForbiddenError, NotFoundError } from "./scenario/service.js";
import { AgentLog } from "./agent/activity.js";

type AsyncHandler = (request: Request, response: Response) => Promise<void>;

function asyncRoute(handler: AsyncHandler) {
  return (request: Request, response: Response, next: NextFunction): void => {
    handler(request, response).catch(next);
  };
}

function queryString(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && typeof value[0] === "string") return value[0];
  return null;
}

function paramString(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

/** The service appears once the base store is loaded; until then the API answers 503. */
export interface ServiceHolder {
  current: ScenarioService | null;
  error: string | null;
}

export interface AppOptions {
  holder: ServiceHolder;
  appDist: string;
  /** What agents did in this session; a new log when not given. */
  agentLog?: AgentLog;
  /** For the Agent tab's connect commands: the repository and the app's address. */
  repoPath?: string;
  url?: string;
}

/** True for a request from Ripple's MCP server (run B3, A1). */
function fromAgent(request: Request): boolean {
  return request.get(AGENT_CLIENT_HEADER) === AGENT_CLIENT_MCP;
}

export function createApp(options: AppOptions): express.Express {
  const app = express();
  const { holder, appDist } = options;
  const agentLog = options.agentLog ?? new AgentLog();
  app.use(express.json({ limit: "2mb" }));

  /** A scenario an agent made shows in the app's left rail and toast. */
  const noteCreated = (request: Request, results: ScenarioResults): void => {
    if (fromAgent(request)) agentLog.createdScenario(results.scenario);
  };

  app.use("/api", (_request, response, next) => {
    if (holder.current) {
      next();
      return;
    }
    if (holder.error) response.status(500).json({ error: holder.error });
    else response.status(503).json({ error: "Ripple is loading the base store.", loading: true });
  });
  // Every API route below runs after the gate, so the service is set.
  const svc = (): ScenarioService => holder.current as ScenarioService;

  // Agent activity (run B3, A3): the MCP server posts one entry per tool call; the app polls.
  app.get(API.agentActivity, (_request, response) => {
    response.json(agentLog.snapshot());
  });

  app.post(API.agentActivity, (request, response) => {
    if (!fromAgent(request)) {
      response.status(400).json({ error: "Only Ripple's MCP server posts agent activity." });
      return;
    }
    const entry = agentLog.record((request.body ?? {}) as Partial<AgentActivityBody>);
    if (entry) response.status(201).json(entry);
    else response.status(400).json({ error: "A tool name is required." });
  });

  app.get(API.agentConnect, (_request, response) => {
    const repoPath = options.repoPath ?? process.cwd();
    const mcpEntry = join(repoPath, "mcp", "dist", "index.js");
    const connect: AgentConnect = {
      repoPath,
      platform: process.platform,
      url: options.url ?? DEFAULT_RIPPLE_URL,
      nodePath: process.execPath,
      mcpEntry,
      mcpBuilt: existsSync(mcpEntry),
    };
    response.json(connect);
  });

  app.get(API.meta, (_request, response) => {
    response.json(svc().meta());
  });

  app.get(API.scenarios, (_request, response) => {
    response.json(svc().listScenarios());
  });

  app.post(
    API.scenarios,
    asyncRoute(async (request, response) => {
      const body = request.body as CreateScenarioBody;
      const results = await svc().create(body);
      noteCreated(request, results);
      response.status(201).json(results);
    }),
  );

  app.get(
    "/api/scenarios/:id/results",
    asyncRoute(async (request, response) => {
      response.json(await svc().results(paramString(request.params.id)));
    }),
  );

  // Export: stream the scenario store with its file name. Presets can be
  // exported. The absolute path travels in a header so the app can show it.
  app.get(
    "/api/scenarios/:id/file",
    asyncRoute(async (request, response) => {
      const { absolutePath, filename } = await svc().scenarioFile(paramString(request.params.id));
      response.attachment(filename);
      response.setHeader("X-Ripple-File-Path", encodeURIComponent(absolutePath));
      await new Promise<void>((resolve, reject) => {
        response.sendFile(absolutePath, (error) => (error ? reject(error) : resolve()));
      });
    }),
  );

  // Delete a user scenario. Presets are refused with 403.
  app.delete(
    "/api/scenarios/:id",
    asyncRoute(async (request, response) => {
      const result = await svc().deleteScenario(paramString(request.params.id));
      response.json({ deleted: result.id, file: result.file, path: result.path });
    }),
  );

  // Trace upstream: an industry's three largest suppliers in this scenario (one Cypher query).
  app.get(
    "/api/scenarios/:id/upstream/:industryId",
    asyncRoute(async (request, response) => {
      response.json(await svc().upstream(paramString(request.params.id), paramString(request.params.industryId)));
    }),
  );

  // Rounds and the industries each one reached (REACHED), read from the scenario file.
  app.get(
    "/api/scenarios/:id/rounds",
    asyncRoute(async (request, response) => {
      response.json(await svc().rounds(paramString(request.params.id)));
    }),
  );

  // Country focus: the country's largest hits and their chains to the shock.
  app.get(
    "/api/scenarios/:id/focus/:country",
    asyncRoute(async (request, response) => {
      response.json(await svc().focus(paramString(request.params.id), paramString(request.params.country)));
    }),
  );

  // One industry's main route to the shock, for the map.
  app.get(
    "/api/scenarios/:id/route/:industryId",
    asyncRoute(async (request, response) => {
      response.json(await svc().route(paramString(request.params.id), paramString(request.params.industryId)));
    }),
  );

  // Scenario settings, built from shared/src/settings.ts.
  app.get(API.settingsSchema, (_request, response) => {
    response.json(svc().settingsSchema());
  });

  app.get(
    "/api/scenarios/:id/settings",
    asyncRoute(async (request, response) => {
      response.json(svc().settings(paramString(request.params.id)));
    }),
  );

  app.post(
    "/api/scenarios/:id/settings/preview",
    asyncRoute(async (request, response) => {
      const body = request.body as Partial<SettingsPatchBody>;
      const patch = body?.patch;
      if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
        response.status(400).json({ error: "A patch keyed by setting ids is required." });
        return;
      }
      response.json(svc().previewSettings(paramString(request.params.id), patch));
    }),
  );

  app.post(
    "/api/scenarios/:id/settings/run",
    asyncRoute(async (request, response) => {
      const body = request.body as Partial<SettingsPatchBody>;
      const patch = body?.patch;
      if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
        response.status(400).json({ error: "A patch keyed by setting ids is required." });
        return;
      }
      const results = await svc().runSettings(paramString(request.params.id), {
        patch,
        name: typeof body.name === "string" ? body.name : undefined,
        runId: typeof body.runId === "string" ? body.runId : undefined,
      });
      noteCreated(request, results);
      response.status(201).json(results);
    }),
  );

  app.get(
    "/api/scenarios/:id/hits/:industryId",
    asyncRoute(async (request, response) => {
      response.json(await svc().hit(paramString(request.params.id), paramString(request.params.industryId)));
    }),
  );

  app.post(
    "/api/scenarios/:id/cypher",
    asyncRoute(async (request, response) => {
      const body = request.body as { query?: unknown; params?: unknown };
      const query = typeof body?.query === "string" ? body.query : "";
      const params =
        typeof body?.params === "object" && body.params !== null && !Array.isArray(body.params)
          ? (body.params as Record<string, unknown>)
          : undefined;
      response.json(await svc().cypher(paramString(request.params.id), query, params));
    }),
  );

  app.post(
    "/api/scenarios/:id/fix",
    asyncRoute(async (request, response) => {
      const body = request.body as FixBody;
      const results = await svc().fix(paramString(request.params.id), body);
      noteCreated(request, results);
      response.status(201).json(results);
    }),
  );

  app.get(
    "/api/compare",
    asyncRoute(async (request, response) => {
      const a = queryString(request.query.a);
      const b = queryString(request.query.b);
      if (!a || !b) {
        response.status(400).json({ error: "Both a and b are required." });
        return;
      }
      response.json(await svc().compare(a, b));
    }),
  );

  // Not in the shared API table: exports of an industry (or a product's
  // shipments) by destination, for the Edit scenario form.
  // Progress of a Cypher engine run, one update per round (spec 4.3).
  app.get("/api/runs/:runId/progress", (request, response) => {
    const progress = svc().progress(paramString(request.params.runId));
    if (progress) response.json(progress);
    else response.status(404).json({ error: "No run with this id." });
  });

  app.get(
    "/api/flows",
    asyncRoute(async (request, response) => {
      const source = queryString(request.query.source) ?? undefined;
      const product = queryString(request.query.product) ?? undefined;
      if (!source && !product) {
        response.status(400).json({ error: "A source industry or a product is required." });
        return;
      }
      response.json(svc().flows({ source, product }));
    }),
  );

  app.get(
    "/api/exposure",
    asyncRoute(async (request, response) => {
      const country = queryString(request.query.country) ?? "";
      if (!country) {
        response.status(400).json({ error: "A country is required." });
        return;
      }
      response.json(svc().industryExposure(country));
    }),
  );

  app.get(
    "/api/exporters",
    asyncRoute(async (request, response) => {
      const product = queryString(request.query.product);
      if (!product) {
        response.status(400).json({ error: "A product is required." });
        return;
      }
      response.json(svc().exporters(product));
    }),
  );

  app.get(
    "/api/indicators",
    asyncRoute(async (request, response) => {
      const product = queryString(request.query.product);
      if (!product) {
        response.status(400).json({ error: "A product is required." });
        return;
      }
      response.json(svc().indicators(product));
    }),
  );

  app.use(express.static(appDist));

  app.use((request, response, next) => {
    if (request.method !== "GET" || request.path.startsWith("/api/")) {
      next();
      return;
    }
    const index = join(appDist, "index.html");
    if (existsSync(index)) response.sendFile(index);
    else response.status(404).json({ error: "Frontend build not found. Run npm run build." });
  });

  app.use((request, response) => {
    response.status(404).json({ error: `No route for ${request.method} ${request.path}` });
  });

  app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    const message = error instanceof Error ? error.message : String(error);
    const status =
      error instanceof ForbiddenError
        ? 403
        : error instanceof NotFoundError
          ? 404
          : error instanceof BadRequestError
            ? 400
            : error instanceof BusyError
              ? 409
              : 500;
    response.status(status).json({ error: message });
  });

  return app;
}
