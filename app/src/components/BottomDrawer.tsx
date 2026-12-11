import type { AgentActivity, Comparison, CypherResult, CypherRun, HitDetail, Meta, ScenarioResults } from "@ripple/shared";
import type { RippleClient } from "../api/client";
import { CompareTable } from "./compare/CompareTable";
import { multiCsv } from "../lib/compare";
import { useAppActions, useAppState, type DrawerTab } from "../store/app-store";
import { CypherTab } from "./CypherTab";
import { ExportersTab, productForShock } from "./drawer/ProductTabs";
import { DRAWER_MAX_PCT } from "../lib/layout";
import { AGENT_TEXT, DRAWER_TEXT, FIX_TEXT } from "@ripple/shared";
import { AgentTab } from "./agent/AgentTab";

export interface BottomDrawerProps {
  results: ScenarioResults;
  detail: HitDetail | null;
  /** Last query run by the detail panel (trace upstream); else the detail's path query. */
  lastCypher: CypherRun | null;
  client: RippleClient;
  meta: Meta;
  /** Every comparison of the baseline (fixes and the comparison preset), with their labels and the sentence for the chosen one. */
  compare: { comparisons: Comparison[]; labels: string[]; sentence: string } | null;
  /** Height of the open drawer, percent of the column. */
  heightPct: number;
  onToggleHeight(): void;
  /** False in the guided tour: the Cypher tab waits for a click on Run. */
  cypherAutoRun?: boolean;
  /** A query ran from the Cypher tab's Run button. */
  onCypherRan?(result: CypherResult): void;
  /** The baseline has a fix or a comparison preset: the Compare tab is on (run B2.1, P3). */
  canCompare?: boolean;
  /** Opens Compare when the tab is clicked before a comparison is chosen. */
  onOpenCompare?(): void;
  /** The Agent tab (run B3): the session's agent activity and how to open what an agent made. */
  agent: { activity: AgentActivity | null; canOpen(id: string): boolean; onOpen(id: string): void };
}

export function BottomDrawer({
  results,
  detail,
  lastCypher,
  client,
  meta,
  compare,
  heightPct,
  onToggleHeight,
  cypherAutoRun = true,
  onCypherRan,
  canCompare = false,
  onOpenCompare,
  agent,
}: BottomDrawerProps) {
  const { drawerOpen, drawerTab: chosenTab, compareBound } = useAppState();
  const actions = useAppActions();
  // Other exporters shows only when the scenario's product has exporter data (run B4, G5).
  const product = productForShock(results.scenario.shock, meta);
  const drawerTab: DrawerTab = chosenTab === "exporters" && !product ? "cypher" : chosenTab;

  const tabs: { id: DrawerTab; label: string; disabled?: boolean }[] = [
    { id: "compare", label: FIX_TEXT.compare, disabled: !compare && !canCompare },
    { id: "cypher", label: DRAWER_TEXT.cypher },
    ...(product ? [{ id: "exporters" as const, label: DRAWER_TEXT.exporters }] : []),
    { id: "agent", label: AGENT_TEXT.tab },
  ];

  const exportCsv = (): void => {
    if (!compare) return;
    try {
      const blob = new Blob([multiCsv(compare.comparisons, compare.labels, compareBound)], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "comparison.csv";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      actions.showNotice("Comparison CSV downloaded.");
    } catch {
      actions.showNotice("Could not download the CSV.");
    }
  };

  return (
    <section className="drawer" data-tour="drawer">
      <div className="drawer-tabs" role="tablist" aria-label="Panels">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={drawerOpen && drawerTab === tab.id}
            className={drawerOpen && drawerTab === tab.id ? "drawer-tab active" : "drawer-tab"}
            disabled={tab.disabled}
            onClick={() => (tab.id === "compare" && !compare && onOpenCompare ? onOpenCompare() : actions.setDrawerTab(tab.id))}
          >
            {tab.label}
          </button>
        ))}
        <button
          type="button"
          className="drawer-toggle drawer-height"
          onClick={onToggleHeight}
          aria-label={drawerOpen && heightPct >= DRAWER_MAX_PCT - 2 ? "Make the panel smaller" : "Open the panel to full height"}
        >
          {drawerOpen && heightPct >= DRAWER_MAX_PCT - 2 ? "⤓ Smaller" : "⤒ Full height"}
        </button>
        <button type="button" className="drawer-toggle drawer-open" onClick={actions.toggleDrawer}>
          {drawerOpen ? "▾ Close" : "▴ Open"}
        </button>
      </div>

      {drawerOpen ? (
        <div className="drawer-body">
          {drawerTab === "cypher" ? (
            <CypherTab results={results} cypher={lastCypher ?? detail?.cypher ?? null} client={client} autoRun={cypherAutoRun} onRan={onCypherRan} />
          ) : drawerTab === "compare" && compare ? (
            <div className="compare-tab">
              <CompareTable
                comparisons={compare.comparisons}
                labels={compare.labels}
                bound={compareBound}
                sentence={compare.sentence}
                onExportCsv={exportCsv}
              />
            </div>
          ) : drawerTab === "exporters" && product ? (
            <ExportersTab key={product} client={client} product={product} />
          ) : drawerTab === "agent" ? (
            <AgentTab client={client} activity={agent.activity} canOpen={agent.canOpen} onOpen={agent.onOpen} />
          ) : (
            <div className="placeholder-tab">Run a fix to compare it with the baseline.</div>
          )}
        </div>
      ) : null}
    </section>
  );
}