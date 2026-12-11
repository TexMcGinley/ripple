import type { Comparison } from "@ripple/shared";
import { useAppActions, useAppState } from "../store/app-store";
import { CompareList } from "./compare/CompareList";
import { compareSubject, compareSummary, type CompareTarget } from "../lib/compare";

/** Right panel in Compare: the sentence and the list for the chosen fix, at the chosen end. */
export function ComparePanel({
  comparison,
  target,
  versus = null,
}: {
  comparison: Comparison;
  target: CompareTarget | undefined;
  /** What is compared, when the settings name it ("Normal (40 days) vs Thin (5 days)"). */
  versus?: string | null;
}) {
  const { selectedId, compareBound } = useAppState();
  const actions = useAppActions();
  const label = target?.label ?? "Fix";
  return (
    <div className="right" data-tour="compare-panel">
      <div className="right-header">
        <span className="right-title">Compare</span>
        <span className="right-count">
          {comparison.industries.length.toLocaleString("en-US")} industries · {versus ?? `baseline vs ${label}`}
        </span>
      </div>
      <div className="summary compare-summary">{compareSummary(comparison, compareBound, compareSubject(target))}</div>
      <div className="results-scroll compare-scroll">
        <CompareList
          comparison={comparison}
          bound={compareBound}
          fixLabel={target?.kind === "preset" ? label : label.toLowerCase()}
          selectedId={selectedId}
          onSelect={actions.selectOnly}
        />
      </div>
    </div>
  );
}
