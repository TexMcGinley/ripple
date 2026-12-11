// Keeps at most N scenario-store children alive. Node cannot close a Relate
// store (issue #1135), so the least recently used child is terminated and the
// store reopened on demand.
import { fork, type ChildProcess } from "node:child_process";
import type {
  ChildMessage,
  EngineProgress,
  EngineRunInput,
  EngineRunStats,
  ParentMessage,
  ScenarioNode,
  ScenarioWrite,
  ScenarioWriteTimings,
} from "./protocol.js";

/** A Cypher engine run: the child copies the base store and computes the ripple in it. */
export interface RunSpec {
  scenario: ScenarioNode;
  input: EngineRunInput;
  onProgress?: (progress: EngineProgress) => void;
}

/** Exact runs on the full graph can take minutes; app runs take seconds. */
const RUN_TIMEOUT_MS = 15 * 60_000;

export type StoreAccess = "create" | "read" | "write";

interface Pending {
  resolve: (message: ChildMessage) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

interface Handle {
  file: string;
  child: ChildProcess;
  access: StoreAccess;
  lastUsed: number;
  nextId: number;
  busy: number;
  pending: Map<number, Pending>;
}

export interface StoreQuery {
  columns: string[];
  rows: Record<string, unknown>[];
  ms: number;
  queryType: string;
}

export interface StoreRegistryOptions {
  childScript: string;
  baseSource: string;
  maxChildren?: number;
  readyTimeoutMs?: number;
  requestTimeoutMs?: number;
}

const DEFAULT_MAX_CHILDREN = 4;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class ScenarioStoreRegistry {
  private readonly childScript: string;
  private readonly baseSource: string;
  private readonly maxChildren: number;
  private readonly readyTimeoutMs: number;
  private readonly requestTimeoutMs: number;
  private readonly handles = new Map<string, Handle>();
  private readonly chains = new Map<string, Promise<unknown>>();
  private lastTimings: ScenarioWriteTimings | null = null;

  constructor(options: StoreRegistryOptions) {
    this.childScript = options.childScript;
    this.baseSource = options.baseSource;
    this.maxChildren = options.maxChildren ?? DEFAULT_MAX_CHILDREN;
    this.readyTimeoutMs = options.readyTimeoutMs ?? 30_000;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 60_000;
  }

  liveCount(): number {
    return this.handles.size;
  }

  liveFiles(): string[] {
    return [...this.handles.keys()];
  }

  /** Timings from the most recent scenario write (measurement only). */
  lastWriteTimings(): ScenarioWriteTimings | null {
    return this.lastTimings;
  }

  /**
   * Run the Cypher engine in a new child for a new scenario file. The child
   * stays open for queries afterwards, like a created store.
   */
  async run(file: string, spec: RunSpec): Promise<EngineRunStats> {
    let stats: EngineRunStats | undefined;
    await this.serial(file, async () => {
      if (this.handles.has(file)) throw new Error(`Scenario store already open: ${file}`);
      await this.makeRoom(file);
      const handle = await this.spawn(file, "create", undefined, spec, (run) => {
        stats = run;
      });
      handle.lastUsed = Date.now();
      this.handles.set(file, handle);
    });
    if (!stats) throw new Error("The scenario run finished without statistics");
    return stats;
  }

  /** Open (or reuse) the child for a file. Requests for one file are serialized. */
  async open(file: string, access: StoreAccess, payload?: ScenarioWrite): Promise<void> {
    await this.serial(file, async () => {
      const existing = this.handles.get(file);
      if (existing) {
        if (access === "create") throw new Error(`Scenario store already open: ${file}`);
        existing.lastUsed = Date.now();
        return;
      }
      if (access === "create") {
        const stale = this.handles.get(file);
        if (stale) await this.terminate(file);
      }
      await this.makeRoom(file);
      const handle = await this.spawn(file, access, payload);
      handle.lastUsed = Date.now();
      this.handles.set(file, handle);
    });
  }

  async query(
    file: string,
    access: StoreAccess,
    query: string,
    params: Record<string, unknown>,
    timeoutMs: number,
    payload?: ScenarioWrite,
  ): Promise<StoreQuery> {
    await this.open(file, access, payload);
    return this.serial(file, async () => {
      const handle = this.mustHandle(file);
      return this.request<StoreQuery>(handle, {
        type: "query",
        id: 0,
        query,
        params,
        timeoutMs,
      });
    });
  }

  async cypher(
    file: string,
    access: StoreAccess,
    query: string,
    timeoutMs: number,
    params?: Record<string, unknown>,
  ): Promise<StoreQuery> {
    await this.open(file, access);
    return this.serial(file, async () => {
      const handle = this.mustHandle(file);
      return this.request<StoreQuery>(handle, { type: "cypher", id: 0, query, params, timeoutMs });
    });
  }

  async closeAll(): Promise<void> {
    for (const file of [...this.handles.keys()]) await this.terminate(file);
  }

  /**
   * Closes the child for one file, if open, and waits for it to exit. Needed
   * before a scenario file is deleted: Node cannot close a Relate store in
   * process (issue #1135), so only the child may hold it.
   */
  async close(file: string): Promise<void> {
    await this.serial(file, () => this.terminate(file));
  }

  private mustHandle(file: string): Handle {
    const handle = this.handles.get(file);
    if (!handle) throw new Error(`Scenario store is not open: ${file}`);
    return handle;
  }

  private serial<T>(file: string, work: () => Promise<T>): Promise<T> {
    const previous = this.chains.get(file) ?? Promise.resolve();
    const next = previous.then(work, work);
    this.chains.set(
      file,
      next.then(
        () => undefined,
        () => undefined,
      ),
    );
    return next;
  }

  private async makeRoom(keep: string): Promise<void> {
    while (this.handles.size >= this.maxChildren) {
      const candidates = [...this.handles.values()].filter((handle) => handle.file !== keep);
      if (candidates.length === 0) break;
      const idle = candidates.filter((handle) => handle.busy === 0).sort((a, b) => a.lastUsed - b.lastUsed);
      const victim = idle[0] ?? candidates.sort((a, b) => a.lastUsed - b.lastUsed)[0];
      if (!victim) break;
      await this.terminate(victim.file);
    }
  }

  private spawn(
    file: string,
    access: StoreAccess,
    payload?: ScenarioWrite,
    runSpec?: RunSpec,
    onRun?: (stats: EngineRunStats) => void,
  ): Promise<Handle> {
    const child = fork(this.childScript, [], { silent: true });
    const handle: Handle = {
      file,
      child,
      access,
      lastUsed: Date.now(),
      nextId: 1,
      busy: 0,
      pending: new Map(),
    };

    return new Promise<Handle>((resolve, reject) => {
      let ready = false;
      let failed = false;
      const fail = (error: Error): void => {
        if (failed) return;
        failed = true;
        for (const pending of handle.pending.values()) {
          clearTimeout(pending.timer);
          pending.reject(error);
        }
        handle.pending.clear();
        if (!ready) {
          reject(error);
          try {
            child.kill();
          } catch {
            // The process may already be gone.
          }
        }
      };
      const readyTimer = setTimeout(
        () => fail(new Error(runSpec ? "Timed out running the scenario" : "Timed out opening the scenario store")),
        runSpec ? Math.max(this.readyTimeoutMs, RUN_TIMEOUT_MS) : this.readyTimeoutMs,
      );
      child.on("message", (message: ChildMessage) => {
        if (message.type === "progress") {
          runSpec?.onProgress?.(message.progress);
          return;
        }
        if (message.type === "ready") {
          ready = true;
          clearTimeout(readyTimer);
          this.lastTimings = message.timings ?? null;
          if (message.run) onRun?.(message.run);
          if (process.env.RIPPLE_STORE_TIMING === "1" && message.timings) {
            console.log(`Scenario store write timings: ${JSON.stringify(message.timings)}`);
          }
          resolve(handle);
          return;
        }
        if (message.type === "init-error") {
          clearTimeout(readyTimer);
          fail(new Error(message.message));
          return;
        }
        if (message.type === "result" || message.type === "error") {
          const pending = handle.pending.get(message.id);
          if (!pending) return;
          handle.pending.delete(message.id);
          clearTimeout(pending.timer);
          pending.resolve(message);
        }
      });
      child.on("error", (error) => {
        clearTimeout(readyTimer);
        fail(error);
      });
      child.on("exit", (code, signal) => {
        clearTimeout(readyTimer);
        if (this.handles.get(file) === handle) this.handles.delete(file);
        fail(new Error(`Scenario store process exited (${code ?? "null"}, ${signal ?? "no signal"})`));
      });

      const init: ParentMessage = runSpec
        ? {
            type: "init",
            mode: "run",
            baseSource: this.baseSource,
            scenarioFile: file,
            scenario: runSpec.scenario,
            run: runSpec.input,
          }
        : access === "create"
          ? {
              type: "init",
              mode: "create",
              baseSource: this.baseSource,
              scenarioFile: file,
              payload: payload ?? missingPayload(),
            }
          : { type: "init", mode: "open", scenarioFile: file, readOnly: access === "read" };
      child.send(init);
    });
  }

  private request<T extends StoreQuery>(handle: Handle, message: ParentMessage): Promise<T> {
    if (message.type !== "query" && message.type !== "cypher") {
      return Promise.reject(new Error("Only query messages are supported"));
    }
    const id = handle.nextId++;
    const outgoing: ParentMessage = { ...message, id };
    handle.busy += 1;
    handle.lastUsed = Date.now();
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        handle.pending.delete(id);
        handle.busy = Math.max(0, handle.busy - 1);
        reject(new Error("Scenario store query timed out"));
      }, this.requestTimeoutMs);
      handle.pending.set(id, {
        resolve: (childMessage) => {
          handle.busy = Math.max(0, handle.busy - 1);
          if (childMessage.type === "result") {
            resolve({
              columns: childMessage.columns,
              rows: childMessage.rows,
              ms: childMessage.ms,
              queryType: childMessage.queryType,
            } as T);
          } else if (childMessage.type === "error") {
            reject(new Error(childMessage.message));
          } else {
            reject(new Error("Unexpected message from the scenario store"));
          }
        },
        reject: (error) => {
          handle.busy = Math.max(0, handle.busy - 1);
          reject(error);
        },
        timer,
      });
      try {
        handle.child.send(outgoing);
      } catch (error) {
        clearTimeout(timer);
        handle.pending.delete(id);
        handle.busy = Math.max(0, handle.busy - 1);
        reject(new Error(errorMessage(error)));
      }
    });
  }

  private async terminate(file: string): Promise<void> {
    const handle = this.handles.get(file);
    if (!handle) return;
    this.handles.delete(file);
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = (): void => {
        if (done) return;
        done = true;
        resolve();
      };
      const timer = setTimeout(() => {
        try {
          handle.child.kill("SIGKILL");
        } catch {
          // The process may already be gone.
        }
        finish();
      }, 2_000);
      handle.child.once("exit", () => {
        clearTimeout(timer);
        finish();
      });
      try {
        handle.child.send({ type: "shutdown" } satisfies ParentMessage);
      } catch {
        try {
          handle.child.kill();
        } catch {
          // The process may already be gone.
        }
        clearTimeout(timer);
        finish();
      }
    });
  }
}

function missingPayload(): ScenarioWrite {
  throw new Error("Scenario creation needs a write payload");
}