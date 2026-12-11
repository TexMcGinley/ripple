import { useState } from "react";
import type { ScenarioResults } from "@ripple/shared";
import { formatUsd } from "@ripple/shared";
import { useAppActions, useAppState, type LearnSection } from "../store/app-store";
import { LearnPanel } from "./learn/LearnPanel";
import { GLOSSARY, LIMITATIONS, dataAndMethod, howCalculated } from "../content/learn";

const SECTIONS: { id: LearnSection; label: string }[] = [
  { id: "limitations", label: "Limitations" },
  { id: "how", label: "How it's calculated" },
  { id: "data", label: "Data and method" },
  { id: "glossary", label: "Glossary" },
];

/** Learn overlay (S11): the four panels, opened from the left rail or a link. */
export function LearnOverlay({ results }: { results: ScenarioResults }) {
  const { learn } = useAppState();
  const actions = useAppActions();
  const [data] = useState(() => dataAndMethod());
  if (!learn) return null;
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Learn" onClick={() => actions.openLearn(null)}>
      <div className="overlay-panel learn-panel" onClick={(event) => event.stopPropagation()}>
        <div className="overlay-head">
          <div className="learn-tabs" role="tablist" aria-label="Learn sections">
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={learn === s.id}
                className={learn === s.id ? "chip active" : "chip"}
                onClick={() => actions.openLearn(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>
          <button type="button" className="icon-button" aria-label="Close Learn" onClick={() => actions.openLearn(null)}>
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path d="M3 3l8 8M11 3l-8 8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <LearnPanel
          section={learn}
          limitations={LIMITATIONS}
          how={howCalculated(results)}
          data={data}
          glossary={GLOSSARY}
        />
        {learn === "how" ? (
          <div className="overlay-meta">
            Engine time {Math.round(results.engine.ms)} ms · low end after {results.engine.roundsLow} rounds · high end after{" "}
            {results.engine.roundsHigh} rounds.
            {results.engine.rounds.length > 0 ? (
              <div className="mono">
                Added per round, low end:{" "}
                {results.engine.rounds.map((r) => `${r.n}: ${formatUsd(r.addedLowUsd)}`).join(" · ")}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
