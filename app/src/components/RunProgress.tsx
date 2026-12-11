// While the Cypher engine computes a new scenario, the ripple plays in the
// graph area (RippleView). This holds clicks elsewhere until the run ends and
// keeps a small status line with the elapsed time; no gray box.
import type { JSX } from "react";
import type { RunProgress as Progress } from "@ripple/shared";
import { RIPPLE_TEXT, runStatusLine } from "@ripple/shared";

export interface RunHoldProps {
  title: string;
  progress: Progress | null;
  elapsedMs: number;
}

export function RunHold({ title, progress, elapsedMs }: RunHoldProps): JSX.Element {
  return (
    <>
      <div className="run-hold" aria-hidden="true" />
      <div className="run-hold-status mono" role="status" aria-live="polite">
        {progress?.stage === "results"
          ? "Writing results and reading them back from the store. "
          : (progress?.round ?? 0) === 0
            ? `${RIPPLE_TEXT.waiting} `
            : ""}
        {runStatusLine(title, progress?.round ?? 0, elapsedMs)}
      </div>
    </>
  );
}
