// Runs started by create_scenario and test_fix. The HTTP request that runs a
// scenario stays open until the run ends (2 to 3 min for exact fixes), so a
// tool waits up to 50 s and hands back a runId; get_run picks it up later.
import type { ScenarioResults } from "@ripple/shared";

export interface TrackedRun {
  runId: string;
  startedMs: number;
  expectedSeconds: number;
  /** Set when the run ended. */
  result?: ScenarioResults;
  error?: Error;
  done: Promise<void>;
}

export class RunTracker {
  private readonly runs = new Map<string, TrackedRun>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  /** A new run id, in the form the app uses. */
  newRunId(): string {
    return `agent-${this.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }

  start(runId: string, expectedSeconds: number, work: Promise<ScenarioResults>): TrackedRun {
    const run: TrackedRun = { runId, startedMs: this.now(), expectedSeconds, done: Promise.resolve() };
    run.done = work.then(
      (result) => {
        run.result = result;
      },
      (error: unknown) => {
        run.error = error instanceof Error ? error : new Error(String(error));
      },
    );
    this.runs.set(runId, run);
    return run;
  }

  get(runId: string): TrackedRun | undefined {
    return this.runs.get(runId);
  }

  /** Waits until the run ends or `ms` pass. True when it ended. */
  async wait(run: TrackedRun, ms: number): Promise<boolean> {
    if (run.result || run.error) return true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), ms);
    });
    const ended = await Promise.race([run.done.then(() => true as const), timeout]);
    if (timer) clearTimeout(timer);
    return ended;
  }

  secondsLeft(run: TrackedRun): number {
    return run.expectedSeconds - (this.now() - run.startedMs) / 1000;
  }

  secondsTaken(run: TrackedRun): number {
    return (this.now() - run.startedMs) / 1000;
  }
}
