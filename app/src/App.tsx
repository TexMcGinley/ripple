import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Group, Panel, Separator, usePanelRef } from "react-resizable-panels";
import type {
  AgentCreated,
  Comparison,
  CypherRun,
  Fix,
  HitDetail,
  IndustryRoute,
  Indicators,
  Meta,
  PresetInfo,
  RoundReach,
  RunProgress,
  ScenarioMeta,
  ScenarioResults,
  SettingPatch,
} from "@ripple/shared";
import { FILE_TEXT, FIX_TEXT, LAYOUT_TEXT, stockCompareHeader, splitIndustryId } from "@ripple/shared";
import { resolveClient, type ResolvedClient } from "./api/client";
import { RunHold } from "./components/RunProgress";
import {
  DRAWER_MAX_PCT,
  DRAWER_MIN_PCT,
  loadDrawerHeight,
  loadLayout,
  nextDrawerHeight,
  saveDrawerHeight,
  saveLayout,
  type LayoutMap,
} from "./lib/layout";
import { changedByEdit } from "./lib/results";
import {
  cleanScenarioName,
  deletedFileSentence,
  exportedFileSentence,
  withScenario,
} from "./lib/scenarios";
import { AppProvider, useAppActions, useAppState, type ScenarioView } from "./store/app-store";
import { TopBar } from "./components/TopBar";
import { LeftRail } from "./components/LeftRail";
import { CenterView, preloadMapTab } from "./components/CenterView";
import { ResultsList } from "./components/ResultsList";
import { DetailPanel } from "./components/DetailPanel";
import { BottomDrawer } from "./components/BottomDrawer";
import { ComparePanel } from "./components/ComparePanel";
import { FixForm } from "./components/fix/FixForm";
import { LearnOverlay } from "./components/HowCalculated";
import { ScenarioSettings } from "./components/settings/ScenarioSettings";
import { productForShock } from "./components/drawer/ProductTabs";
import { PRESET_DEFINITIONS, THIN_PRESET_ID, TAIWAN_PRESET, TOUR_WATCH, presetHeadline } from "./content/presets";
import { Notice } from "./components/Notice";
import { Intro } from "./components/intro/Intro";
import { INTRO_SEEN_KEY, readFlag, writeFlag } from "./lib/storage";
import { MAX_FIXES, compareSubject, compareSummary, compareTargets } from "./lib/compare";
import { Tour, type TourChoice } from "./components/tour/Tour";
import { tourSteps, type TourAction, type TourProgress, type TourSetup } from "./components/tour/tourSteps";
import { buildTourTexts, chipDays } from "./components/tour/tourTexts";
import { topIndustryOf } from "./lib/cypher";
import { BuildShock } from "./components/wizard/BuildShock";
import { AgentToast } from "./components/agent/AgentToast";
import { useAgentActivity } from "./lib/useAgentActivity";

/** Room the tour keeps above the open drawer for its callout (px). */
const TOUR_DRAWER_ROOM = 230;

/** Drawer height in the tour: as tall as it can be with room above it for the callout (run B2.1, S6). */
function tourDrawerPct(): number {
  const column = document.querySelector(".app-body")?.clientHeight ?? window.innerHeight - 56;
  return Math.min(DRAWER_MAX_PCT, Math.max(DRAWER_MIN_PCT, (100 * (column - TOUR_DRAWER_ROOM)) / Math.max(1, column)));
}

/** The graph keeps about this much height when the drawer opens (run B2.1, P9). */
const GRAPH_MIN_PX = 320;

/** The largest drawer height (percent of the column) that leaves the graph GRAPH_MIN_PX, never under the drawer's minimum. */
function graphRoomPct(): number {
  const column = document.querySelector(".app-body")?.clientHeight ?? window.innerHeight - 56;
  const center = document.querySelector('[data-tour="center-column"]')?.getBoundingClientRect().height;
  const hero = document.querySelector('[data-tour="hero"]')?.getBoundingClientRect().height;
  if (!center || !hero) return DRAWER_MAX_PCT;
  // The center column holds the headline, the view bar and the caption besides the graph.
  const keep = center - hero + GRAPH_MIN_PX;
  return Math.min(DRAWER_MAX_PCT, Math.max(DRAWER_MIN_PCT, (100 * (column - keep)) / Math.max(1, column)));
}

const ROOT_KEY = "ripple.layout.root";
const MAIN_KEY = "ripple.layout.main";
const WORKSPACE_KEY = "ripple.layout.workspace";

/**
 * Headline numbers on the preset cards come from the preset results through
 * content/presets.ts, so they always match the numbers on screen.
 */
async function loadPresetText(
  resolved: ResolvedClient,
  meta: Meta,
  list: ScenarioMeta[],
): Promise<Record<string, { headline: string; factLine: string; codeLine: string }>> {
  const out: Record<string, { headline: string; factLine: string; codeLine: string }> = {};
  try {
    for (const def of PRESET_DEFINITIONS) {
      const info = meta.presets.find((p) => p.id === def.id);
      const scenario = list.find((s) => s.id === def.id || s.file === def.file);
      if (!info || !scenario) continue;
      const results = await resolved.client.getResults(scenario.id);
      out[def.id] = { headline: presetHeadline(def, results), factLine: def.factLine, codeLine: def.codeLine };
    }
  } catch {
    // Cards fall back to the server text.
  }
  return out;
}

export function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}

function LoadingScreen({ error, serverLoading = false }: { error?: string | null; serverLoading?: boolean }) {
  const text = serverLoading ? "Loading the base store (about 10 seconds)…" : "Loading results…";
  return (
    <div className="loading-screen">
      <span className="wordmark">Ripple</span>
      {error ? <div className="error-text">{error}</div> : <span>{text}</span>}
    </div>
  );
}

function AppShell() {
  const { selectedId, drawerOpen, drawerTab, scenarioView, rightView, settingsOpen, compareBound, view, country } = useAppState();
  const actions = useAppActions();

  const [resolved, setResolved] = useState<ResolvedClient | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [scenarios, setScenarios] = useState<ScenarioMeta[]>([]);
  const [current, setCurrent] = useState<ScenarioResults | null>(null);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [serverLoading, setServerLoading] = useState(false);
  const [presetText, setPresetText] = useState<Record<string, { headline: string; factLine: string; codeLine: string }>>({});
  const [indicators, setIndicators] = useState<Indicators | null>(null);

  // The baseline of the group in view: the scenario itself, or a fix's parent.
  const [baselineResults, setBaselineResults] = useState<ScenarioResults | null>(null);
  // The fix (or comparison preset) chosen in the Fixes menu, for Fix view and Compare.
  const [chosenId, setChosenId] = useState<string | null>(null);
  const resultsCache = useRef(new Map<string, ScenarioResults>());
  // A scenario's routes never change: each is read once (the query takes about half a second).
  const routeCache = useRef(new Map<string, Promise<IndustryRoute>>());
  const [comparisons, setComparisons] = useState<Record<string, Comparison>>({});
  const [editParent, setEditParent] = useState<ScenarioResults | null>(null);
  const [introOpen, setIntroOpen] = useState<boolean>(() => !readFlag(INTRO_SEEN_KEY));
  // The guided tour: on or off, the current step's start state, and what the user did.
  const [tourOn, setTourOn] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [tourSetup, setTourSetup] = useState<TourSetup | null>(null);
  const [tourFlags, setTourFlags] = useState({ shock: false, replay: false, cypherRan: false });
  // The beat on screen folds the summary when it asks (run B3, F4); the step 6 query's first row names the top answer (F5).
  const [tourBeatHidesSummary, setTourBeatHidesSummary] = useState(false);
  // Step 3's beats light parts of the summary: it opens for them even when the user folded it.
  const [tourBeatOpensSummary, setTourBeatOpensSummary] = useState(false);
  const [tourCypherTop, setTourCypherTop] = useState<string | null>(null);
  const tourOnRef = useRef(false);
  tourOnRef.current = tourOn;
  // The drawer panel's own last open or closed size, so a relayout of other panels never flips the drawer state.
  const drawerShownOpen = useRef<boolean | null>(null);
  const autoSized = useRef(false);
  const drawerOpenRef = useRef(drawerOpen);
  drawerOpenRef.current = drawerOpen;
  const [drawnCount, setDrawnCount] = useState<number | null>(null);
  // Read once when the tour starts: both presets' results and the watched industry's detail (its largest route).
  const [tourResults, setTourResults] = useState<{ normal: ScenarioResults; thin: ScenarioResults | null; watch: HitDetail | null } | null>(null);

  const [fixBusy, setFixBusy] = useState(false);
  const [run, setRun] = useState<{ title: string; runId: string; started: number } | null>(null);
  const [runProgress, setRunProgress] = useState<RunProgress | null>(null);
  const [runNow, setRunNow] = useState(0);
  const runProgressRef = useRef<RunProgress | null>(null);
  // Rounds of the current scenario for the ripple view (REACHED, read from its file).
  const [roundsFor, setRoundsFor] = useState<{ id: string; rounds: RoundReach[] } | null>(null);
  // The last live run's rounds, shown until the same rounds are read back from the file.
  const pendingLive = useRef<RoundReach[] | null>(null);
  // The scenario a live run just made: its ripple replays ring by ring once.
  const [autoplayId, setAutoplayId] = useState<string | null>(null);

  // Agent activity (run B3): polled from the server; a scenario an agent made refreshes the left rail and toasts.
  const [agentToast, setAgentToast] = useState<AgentCreated | null>(null);
  const agentActivity = useAgentActivity(resolved?.client ?? null, drawerOpen && drawerTab === "agent", (fresh) => {
    const latest = fresh[fresh.length - 1];
    if (latest) setAgentToast(latest);
    resolved?.client
      .listScenarios()
      .then(setScenarios)
      .catch(() => undefined);
  });

  const [detail, setDetail] = useState<HitDetail | null>(null);
  // The last trace-upstream query, shown in the Cypher tab until another hit opens.
  const [lastCypher, setLastCypher] = useState<CypherRun | null>(null);
  useEffect(() => setLastCypher(null), [detail]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const lastScenarioId = useRef<string | null>(null);

  const leftRef = usePanelRef();
  const rightRef = usePanelRef();
  const drawerRef = usePanelRef();
  const centerRef = usePanelRef();
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [centerCollapsed, setCenterCollapsed] = useState(false);
  const [rootLayout] = useState<LayoutMap | undefined>(() => loadLayout(ROOT_KEY));
  const [mainLayout] = useState<LayoutMap | undefined>(() => loadLayout(MAIN_KEY));
  const [workspaceLayout] = useState<LayoutMap | undefined>(() => loadLayout(WORKSPACE_KEY));
  // Height of the open drawer (percent of the column), remembered between visits.
  const drawerHeight = useRef<number>(loadDrawerHeight());
  const [drawerPct, setDrawerPct] = useState<number>(drawerHeight.current);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const next = await resolveClient(() => alive && setServerLoading(true));
        if (!alive) return;
        const [nextMeta, list] = await Promise.all([
          next.client.getMeta(),
          next.client.listScenarios(),
        ]);
        if (!alive) return;

        const firstPreset = nextMeta.presets[0];
        const existing = list.find((scenario) => firstPreset && scenario.file === firstPreset.file) ?? list[0];
        let results: ScenarioResults;
        if (existing) {
          results = await next.client.getResults(existing.id);
        } else if (firstPreset) {
          results = await next.client.createScenario({
            name: firstPreset.title,
            shock: firstPreset.shock,
            assumptions:
              firstPreset.shock.kind === "product" ? nextMeta.defaults.product : nextMeta.defaults.industry,
          });
        } else {
          throw new Error("No scenarios or presets are available.");
        }
        if (!alive) return;

        setResolved(next);
        setMeta(nextMeta);
        setScenarios(existing ? list : [results.scenario]);
        setCurrent(results);
        setBaselineResults(results);
        void loadPresetText(next, nextMeta, list).then((text) => alive && setPresetText(text));
      } catch (cause) {
        if (alive) setFatalError(cause instanceof Error ? cause.message : "Could not load Ripple.");
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!resolved || !meta || !current) return undefined;
    const product = productForShock(current.scenario.shock, meta);
    if (!product || current.scenario.shock.kind !== "product") {
      setIndicators(null);
      return undefined;
    }
    let alive = true;
    resolved.client
      .getIndicators(product)
      .then((data) => alive && setIndicators(data))
      .catch(() => alive && setIndicators(null));
    return () => {
      alive = false;
    };
  }, [resolved, meta, current?.scenario.id]);

  useEffect(() => {
    if (!resolved || !current) return undefined;
    const id = current.scenario.id;
    if (roundsFor?.id === id) return undefined;
    const live = pendingLive.current;
    pendingLive.current = null;
    setRoundsFor(live && live.length > 0 ? { id, rounds: live } : null);
    setAutoplayId(live && live.length > 0 ? id : null);
    let alive = true;
    resolved.client
      .getRounds(id)
      .then((rounds) => alive && setRoundsFor({ id, rounds }))
      .catch(() => alive && setRoundsFor({ id, rounds: [] }));
    return () => {
      alive = false;
    };
    // roundsFor is only read to skip a refetch of the same scenario.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolved, current?.scenario.id]);

  // Product shocks are ranked by high end in USD; industry shocks by low end.
  useEffect(() => {
    if (!current) return;
    actions.setSort(current.scenario.shock.kind === "product" ? "high" : "loss");
  }, [current?.scenario.id, current?.scenario.shock.kind, actions]);

  useEffect(() => {
    const id = current?.scenario.id ?? null;
    if (lastScenarioId.current !== null && lastScenarioId.current !== id) {
      actions.clearSelection();
    }
    lastScenarioId.current = id;
  }, [current?.scenario.id, actions]);

  useEffect(() => {
    if (!resolved || !current || !selectedId || scenarioView === "compare") {
      setDetail(null);
      setDetailError(null);
      setDetailLoading(false);
      return undefined;
    }
    let alive = true;
    setDetailLoading(true);
    setDetailError(null);
    resolved.client
      .getHit(current.scenario.id, selectedId)
      .then((next) => {
        if (alive) setDetail(next);
      })
      .catch((cause: unknown) => {
        if (alive) {
          setDetail(null);
          setDetailError(cause instanceof Error ? cause.message : "Could not load this industry.");
        }
      })
      .finally(() => {
        if (alive) setDetailLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [resolved, current, selectedId, scenarioView]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const ref = drawerRef.current;
      if (!ref) return;
      if (drawerOpen) {
        if (ref.isCollapsed()) ref.expand();
        // An automatic size is not the user's height: onResize leaves the saved height alone.
        autoSized.current = true;
        ref.resize(`${tourOn ? tourDrawerPct() : Math.min(drawerHeight.current, graphRoomPct())}%`);
      } else {
        ref.collapse();
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [drawerOpen, drawerRef, tourOn]);

  const resetScenarioGroup = useCallback(() => {
    setBaselineResults(null);
    setChosenId(null);
    setComparisons({});
    setEditParent(null);
    actions.setScenarioView("baseline");
    actions.setResultsFilter("all");
    // Country focus is shared by the graph, the map and the results filter; a new scenario starts with none.
    actions.setCountry("all");
    actions.setRightView("results");
    actions.closeDrawer();
  }, [actions]);

  /** Runs one scenario computation with a progress view (the server reports each round). */
  const withRun = useCallback(async <T,>(title: string, work: (runId: string) => Promise<T>): Promise<T> => {
    const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setRunProgress(null);
    runProgressRef.current = null;
    // The live ripple gets the room: graph view, drawer closed, no old selection.
    actions.setView("graph");
    actions.closeDrawer();
    actions.clearSelection();
    setRun({ title, runId, started: Date.now() });
    try {
      const result = await work(runId);
      // Only a run that succeeded hands its rounds to the next scenario shown.
      // The poll writes the ref while work runs; TypeScript cannot see that.
      const last = runProgressRef.current as RunProgress | null;
      pendingLive.current = last?.rounds ?? null;
      return result;
    } finally {
      setRun(null);
    }
  }, [actions]);

  useEffect(() => {
    if (!run || !resolved) return undefined;
    let alive = true;
    const timer = window.setInterval(() => {
      setRunNow(Date.now());
      void resolved.client.getProgress(run.runId).then((p) => {
        if (alive && p) {
          runProgressRef.current = p;
          setRunProgress(p);
        }
      });
    }, 400);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [run, resolved]);

  const loadPreset = useCallback(
    async (preset: PresetInfo) => {
      if (!resolved || !meta) return;
      const existing = scenarios.find((scenario) => scenario.file === preset.file || scenario.id === preset.id);
      try {
        const results = existing
          ? await resolved.client.getResults(existing.id)
          : await withRun("Running the preset", (runId) =>
              resolved.client.createScenario({
                name: preset.title,
                shock: preset.shock,
                assumptions:
                  preset.shock.kind === "product" ? meta.defaults.product : meta.defaults.industry,
                runId,
              }),
            );
        resetScenarioGroup();
        setCurrent(results);
        setBaselineResults(results);
        if (!existing) setScenarios((prev) => withScenario(prev, results.scenario));
      } catch (cause) {
        actions.showNotice(cause instanceof Error ? cause.message : "Could not load this preset.");
      }
    },
    [resolved, meta, scenarios, actions, resetScenarioGroup, withRun],
  );

  const loadScenario = useCallback(
    async (scenario: ScenarioMeta) => {
      if (!resolved) return;
      try {
        const results = await resolved.client.getResults(scenario.id);
        resetScenarioGroup();
        if (scenario.parentId && scenario.fix) {
          // A fix opens in its baseline's group, chosen in the Fixes menu.
          const parent = await resolved.client.getResults(scenario.parentId);
          resultsCache.current.set(scenario.id, results);
          setBaselineResults(parent);
          setChosenId(scenario.id);
          setCurrent(results);
          actions.setScenarioView("fix");
          return;
        }
        setCurrent(results);
        setBaselineResults(results);
        if (scenario.parentId && !scenario.fix) {
          try {
            const parent = await resolved.client.getResults(scenario.parentId);
            setEditParent(parent);
          } catch {
            // The parent may have been cleaned up; the scenario still loads.
          }
        }
      } catch (cause) {
        actions.showNotice(cause instanceof Error ? cause.message : "Could not load this scenario.");
      }
    },
    [resolved, actions, resetScenarioGroup],
  );

  const deleteScenario = useCallback(
    async (scenario: ScenarioMeta) => {
      if (!resolved) return;
      try {
        await resolved.client.deleteScenario(scenario.id);
        const remaining = scenarios.filter((entry) => entry.id !== scenario.id);
        setScenarios(remaining);
        resultsCache.current.delete(scenario.id);
        setComparisons((prev) => {
          const { [scenario.id]: _gone, ...rest } = prev;
          void _gone;
          return rest;
        });
        if (chosenId === scenario.id) setChosenId(null);
        const inGroup = baselineResults !== null && scenario.parentId === baselineResults.scenario.id;
        if (current?.scenario.id === scenario.id && inGroup && baselineResults) {
          // Deleting the fix in view frees a slot and shows its baseline.
          setCurrent(baselineResults);
          actions.setScenarioView("baseline");
        } else if (current?.scenario.id === scenario.id || baselineResults?.scenario.id === scenario.id) {
          const next = remaining.find((entry) => entry.preset) ?? remaining[0];
          if (next) await loadScenario(next);
        } else if (inGroup && scenarioView !== "baseline") {
          if (baselineResults) setCurrent(baselineResults);
          actions.setScenarioView("baseline");
        }
        actions.showNotice(deletedFileSentence(scenario.file));
      } catch (cause) {
        actions.showNotice(cause instanceof Error ? cause.message : FILE_TEXT.deleteFailed);
      }
    },
    [resolved, scenarios, current?.scenario.id, loadScenario, actions, chosenId, baselineResults, scenarioView],
  );

  const exportScenario = useCallback(
    async (scenario: ScenarioMeta) => {
      if (!resolved) return;
      try {
        const { blob, filename, path } = await resolved.client.exportScenario(scenario.id);
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
        actions.showNotice(exportedFileSentence(filename, path));
      } catch (cause) {
        actions.showNotice(cause instanceof Error ? cause.message : FILE_TEXT.exportFailed);
      }
    },
    [resolved, actions],
  );

  const groupBaseline = baselineResults ?? current;
  const targets = meta && groupBaseline
    ? compareTargets(scenarios, groupBaseline.scenario.id, meta, { forId: TAIWAN_PRESET.id, id: THIN_PRESET_ID })
    : [];
  const fixCount = targets.filter((target) => target.kind === "fix").length;
  const fixesFull = fixCount >= MAX_FIXES;
  const chosenTarget = targets.find((target) => target.id === chosenId);
  const comparison = chosenId ? (comparisons[chosenId] ?? null) : null;

  const routeOf = useCallback(
    (scenarioId: string, industryId: string): Promise<IndustryRoute> => {
      if (!resolved) return Promise.reject(new Error("Not loaded"));
      const key = `${scenarioId}\u0000${industryId}`;
      let route = routeCache.current.get(key);
      if (!route) {
        route = resolved.client.getRoute(scenarioId, industryId);
        routeCache.current.set(key, route);
        // A failed read is tried again next time.
        route.catch(() => routeCache.current.delete(key));
      }
      return route;
    },
    [resolved],
  );

  const resultsOf = useCallback(
    async (id: string): Promise<ScenarioResults> => {
      const cached = resultsCache.current.get(id);
      if (cached) return cached;
      if (!resolved) throw new Error("Not loaded");
      const results = await resolved.client.getResults(id);
      resultsCache.current.set(id, results);
      return results;
    },
    [resolved],
  );

  /** The comparison of the baseline with one fix or comparison preset, read once. */
  const comparisonOf = useCallback(
    async (baseId: string, id: string): Promise<Comparison> => {
      if (!resolved) throw new Error("Not loaded");
      const known = comparisons[id];
      if (known && known.a.id === baseId) return known;
      const next = await resolved.client.compare(baseId, id);
      setComparisons((prev) => ({ ...prev, [id]: next }));
      return next;
    },
    [resolved, comparisons],
  );

  // Compare shows every comparison of the baseline in the drawer table, so read the missing ones.
  useEffect(() => {
    if (scenarioView !== "compare" || !groupBaseline) return;
    for (const target of targets) {
      if (!comparisons[target.id]) void comparisonOf(groupBaseline.scenario.id, target.id).catch(() => undefined);
    }
    // targets is derived from scenarios; its ids are enough here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenarioView, groupBaseline?.scenario.id, targets.map((target) => target.id).join(","), comparisons, comparisonOf]);

  const openFix = useCallback(() => {
    if (fixesFull) {
      actions.showNotice(FIX_TEXT.max);
      return;
    }
    // A fix runs on the baseline: from Fix view or Compare, go back to it first.
    if (scenarioView !== "baseline" && groupBaseline) {
      setCurrent(groupBaseline);
      actions.setScenarioView("baseline");
    }
    actions.openFix();
  }, [fixesFull, actions, scenarioView, groupBaseline]);

  /** Open Compare for one fix or comparison preset of the baseline. */
  const openCompare = useCallback(
    async (id: string, options: { drawer?: boolean } = {}) => {
      if (!groupBaseline) return;
      try {
        await comparisonOf(groupBaseline.scenario.id, id);
        // A comparison preset's own settings name it in the compare header ("Thin (5 days)").
        if (id === THIN_PRESET_ID) await resultsOf(id).catch(() => null);
        setChosenId(id);
        setCurrent(groupBaseline);
        actions.setScenarioView("compare");
        if (options.drawer === true) actions.openDrawer("compare");
      } catch (cause) {
        actions.showNotice(cause instanceof Error ? cause.message : "Could not compare these scenarios.");
      }
    },
    [groupBaseline, comparisonOf, actions, resultsOf],
  );

  const runFix = useCallback(
    async (name: string, fix: Fix) => {
      if (!resolved || !groupBaseline || fixBusy) return;
      if (fixesFull) {
        actions.showNotice(FIX_TEXT.max);
        return;
      }
      const base = groupBaseline;
      setFixBusy(true);
      try {
        const fixResult = await withRun("Running the fix", (runId) =>
          resolved.client.runFix(base.scenario.id, {
            name: cleanScenarioName(name) || `${base.scenario.id}-fix-1`,
            fix,
            runId,
          }),
        );
        resultsCache.current.set(fixResult.scenario.id, fixResult);
        const nextComparison = await resolved.client.compare(base.scenario.id, fixResult.scenario.id);
        setComparisons((prev) => ({ ...prev, [fixResult.scenario.id]: nextComparison }));
        setBaselineResults(base);
        setEditParent(null);
        setScenarios((prev) => withScenario(prev, fixResult.scenario));
        // Land on Compare with the new fix chosen.
        setChosenId(fixResult.scenario.id);
        setCurrent(base);
        actions.setScenarioView("compare");
        actions.setResultsFilter("all");
        actions.setRightView("results");
        actions.closeDrawer();
        actions.showNotice(`Fix created: ${fixResult.scenario.file}`);
      } catch (cause) {
        actions.showNotice(cause instanceof Error ? cause.message : "Could not run this fix.");
      } finally {
        setFixBusy(false);
      }
    },
    [resolved, groupBaseline, fixBusy, fixesFull, actions, withRun],
  );

  /** Show one fix (or the comparison preset) of the baseline. */
  const pickTarget = useCallback(
    async (id: string) => {
      try {
        const results = await resultsOf(id);
        setChosenId(id);
        setCurrent(results);
        actions.setResultsFilter("all");
        actions.setRightView("results");
        actions.setScenarioView("fix");
      } catch (cause) {
        actions.showNotice(cause instanceof Error ? cause.message : "Could not load this fix.");
      }
    },
    [resultsOf, actions],
  );

  const switchView = useCallback(
    (view: ScenarioView) => {
      if (view === "baseline") {
        if (!groupBaseline) return;
        setCurrent(groupBaseline);
        actions.setResultsFilter("all");
        actions.setRightView("results");
        actions.setScenarioView("baseline");
        return;
      }
      const id = chosenId ?? targets[0]?.id ?? null;
      if (!id) {
        actions.showNotice("Run a fix first.");
        return;
      }
      if (view === "fix") void pickTarget(id);
      else void openCompare(id);
    },
    [groupBaseline, chosenId, targets, pickTarget, openCompare, actions],
  );

  const runSettings = useCallback(
    async (name: string, patch: SettingPatch) => {
      if (!resolved || !current) return;
      const parent = current;
      actions.setSettingsOpen(false);
      try {
        const results = await withRun("Running the scenario", (runId) =>
          resolved.client.runSettings(parent.scenario.id, { patch, name: cleanScenarioName(name), runId }),
        );
        setBaselineResults(results);
        setChosenId(null);
        setComparisons({});
        setEditParent(parent);
        setCurrent(results);
        setScenarios((prev) => withScenario(prev, results.scenario));
        actions.setScenarioView("baseline");
        actions.setRightView("results");
        actions.closeDrawer();
        const changes = changedByEdit(results.hits, parent.hits);
        actions.setResultsFilter(changes.size > 0 ? "changed" : "all");
        actions.showNotice(
          changes.size > 0
            ? `${changes.size} industries changed high end.`
            : `Scenario created: ${results.scenario.file}`,
        );
      } catch (cause) {
        actions.showNotice(cause instanceof Error ? cause.message : "Could not run these settings.");
      }
    },
    [resolved, current, actions, withRun],
  );

  /** Opens a scenario or fix an agent made (the toast's and the Agent tab's "Open"). */
  async function openFromAgent(id: string): Promise<void> {
    if (!resolved) return;
    const known = scenarios.find((scenario) => scenario.id === id);
    const list = known ? scenarios : await resolved.client.listScenarios().catch(() => scenarios);
    if (!known) setScenarios(list);
    const target = list.find((scenario) => scenario.id === id);
    if (target) await loadScenario(target);
  }

  function closeIntro(): void {
    writeFlag(INTRO_SEEN_KEY);
    setIntroOpen(false);
  }

  /** Opens the panels as asked; the center always stays open. */
  function setPanels(open: { left: boolean; right: boolean; drawer: boolean }): void {
    if (open.left) leftRef.current?.resize("250px");
    else leftRef.current?.collapse();
    if (open.right) {
      if (rightRef.current?.isCollapsed()) rightRef.current.expand();
      rightRef.current?.resize("420px");
    } else rightRef.current?.collapse();
    if (centerRef.current?.isCollapsed()) centerRef.current.expand();
    if (open.drawer) actions.openDrawer("cypher");
    else actions.closeDrawer();
  }

  /** The Normal Taiwan preset as the baseline in view, with no fix chosen. */
  async function showNormalPreset(): Promise<ScenarioResults | null> {
    const normal = await resultsOf(TAIWAN_PRESET.id).catch(() => null);
    if (!normal) return null;
    if (current?.scenario.id !== normal.scenario.id || baselineResults?.scenario.id !== normal.scenario.id || scenarioView !== "baseline") {
      setComparisons({});
      setChosenId(null);
      setEditParent(null);
      setBaselineResults(normal);
      setCurrent(normal);
      actions.setScenarioView("baseline");
    }
    return normal;
  }

  /** The app in its default layout with the Normal Taiwan preset (after the intro or the tour). */
  async function openDefault(): Promise<void> {
    await showNormalPreset();
    actions.setSettingsOpen(false);
    actions.openLearn(null);
    actions.setView("graph");
    actions.setCountry("all");
    actions.setRightView("results");
    actions.setSort("loss");
    actions.clearSelection();
    setPanels({ left: true, right: true, drawer: false });
  }

  function openBuild(): void {
    actions.setSettingsOpen(false);
    setWizardOpen(true);
  }

  /** Runs a shock built in the wizard: a child of the Taiwan preset, then the default layout with the live ripple. */
  async function runWizard(patch: SettingPatch): Promise<void> {
    if (!resolved) return;
    setWizardOpen(false);
    setPanels({ left: true, right: true, drawer: false });
    try {
      const results = await withRun("Running the scenario", (runId) => resolved.client.runSettings(TAIWAN_PRESET.id, { patch, runId }));
      setComparisons({});
      setChosenId(null);
      setEditParent(null);
      setBaselineResults(results);
      setCurrent(results);
      setScenarios((prev) => withScenario(prev, results.scenario));
      actions.setScenarioView("baseline");
      actions.setResultsFilter("all");
      actions.setRightView("results");
      actions.showNotice(`Scenario created: ${results.scenario.file}`);
    } catch (cause) {
      actions.showNotice(cause instanceof Error ? cause.message : "Could not run this shock.");
    }
  }

  async function startTour(): Promise<void> {
    const normal = await resultsOf(TAIWAN_PRESET.id).catch(() => null);
    if (!normal) return;
    const thin = await resultsOf(THIN_PRESET_ID).catch(() => null);
    const watch = resolved ? await resolved.client.getHit(TAIWAN_PRESET.id, TOUR_WATCH.id).catch(() => null) : null;
    // Step 5's map: its code and the watched industry's route are ready before the Map click.
    preloadMapTab();
    void routeOf(TAIWAN_PRESET.id, TOUR_WATCH.id).catch(() => null);
    setTourResults({ normal, thin, watch });
    setTourOn(true);
  }

  function setupTourStep(setup: TourSetup): void {
    void showNormalPreset();
    actions.setSettingsOpen(false);
    actions.openLearn(null);
    actions.setView("graph");
    actions.setCountry("all");
    actions.setRightView("results");
    // Every step starts with the list sorted by USD lost; step 4 sorts it itself (run B4, T3).
    actions.setSort("loss");
    if (setup.watch) actions.select(TOUR_WATCH.id);
    else actions.clearSelection();
    setPanels(setup);
    setTourFlags({ shock: false, replay: false, cypherRan: false });
    setTourCypherTop(null);
    if (setup.shockOnly) setDrawnCount(null);
    setTourSetup(setup);
  }

  function tourProgress(action: TourAction): TourProgress {
    const done = (value: boolean): TourProgress => (value ? "done" : "open");
    switch (action) {
      case "shock":
        return done(tourFlags.shock);
      case "replay":
        // The look phase opens with the replay; the after text waits for its end (the drawn count).
        return tourFlags.replay ? (drawnCount !== null ? "done" : "started") : "open";
      case "country":
        return done(country === TOUR_WATCH.country);
      case "result":
        return done(selectedId === TOUR_WATCH.id);
      case "map":
        return done(view === "map");
      case "cypher":
        return done(drawerOpen && drawerTab === "cypher");
      case "cypherRun":
        return done(drawerOpen && drawerTab === "cypher" && tourFlags.cypherRan);
      case "compare":
        return done(scenarioView === "compare" && chosenId === THIN_PRESET_ID && comparison !== null);
    }
  }

  function tourShowMe(action: TourAction): void {
    switch (action) {
      case "shock":
        setTourFlags((flags) => ({ ...flags, shock: true }));
        return;
      case "replay":
        document.querySelector<HTMLButtonElement>('[data-tour="replay"]')?.click();
        return;
      case "country":
        actions.setCountry(TOUR_WATCH.country);
        return;
      case "result":
        actions.select(TOUR_WATCH.id);
        return;
      case "map":
        actions.setView("map");
        return;
      case "cypher":
        actions.openDrawer("cypher");
        return;
      case "cypherRun":
        document.querySelector<HTMLButtonElement>('[data-tour="cypher-run"]')?.click();
        return;
      case "compare":
        void openCompare(THIN_PRESET_ID, { drawer: false });
    }
  }

  function endTour(choice?: TourChoice): void {
    setTourOn(false);
    setTourSetup(null);
    setTourBeatHidesSummary(false);
    setTourBeatOpensSummary(false);
    void openDefault().then(() => {
      if (choice === "fix") openFix();
      else if (choice === "settings") actions.setSettingsOpen(true);
      else if (choice === "build") openBuild();
    });
  }

  // The tour's steps and filled texts: built again only when a number they use changes, not on every render.
  const tourStepList = useMemo(
    () => (tourResults && meta ? tourSteps(buildTourTexts(tourResults.normal, tourResults.thin, meta, drawnCount, tourCypherTop, tourResults.watch)) : null),
    [tourResults, meta, drawnCount, tourCypherTop],
  );

  if (fatalError) return <LoadingScreen error={fatalError} />;
  if (!resolved || !meta || !current) return <LoadingScreen serverLoading={serverLoading} />;

  const toggleLeft = () => {
    if (leftCollapsed) leftRef.current?.resize("250px");
    else leftRef.current?.collapse();
  };
  const toggleRight = () => {
    if (rightCollapsed) rightRef.current?.resize("440px");
    else rightRef.current?.collapse();
  };
  const expandRight = () => {
    const ref = rightRef.current;
    if (!ref) return;
    if (ref.isCollapsed()) ref.expand();
    else ref.resize("440px");
  };
  const expandCenter = () => {
    const ref = centerRef.current;
    if (!ref) return;
    if (ref.isCollapsed()) ref.expand();
    else ref.resize("640px");
  };

  const showingCompare = scenarioView === "compare" && comparison !== null;
  // The Thin comparison names both stock settings: "Normal (40 days) vs Thin (5 days)".
  const thinResults = chosenTarget?.kind === "preset" ? resultsCache.current.get(chosenTarget.id) : undefined;
  const shockSector = groupBaseline?.scenario.shock.kind === "industry" ? splitIndustryId(groupBaseline.scenario.shock.source).sector : "";
  const compareVersus =
    thinResults && groupBaseline && chipDays(groupBaseline, shockSector) > 0 && chipDays(thinResults, shockSector) > 0
      ? stockCompareHeader(chipDays(groupBaseline, shockSector), chipDays(thinResults, shockSector))
      : null;
  const rightLabel = showingCompare
    ? "Compare"
    : rightView === "fix"
      ? "Fix"
      : selectedId
        ? "Detail"
        : "Results";

  return (
    <div className="app">
      <TopBar
        meta={meta}
        scenario={current.scenario}
        targets={targets}
        chosenId={chosenId}
        fixesFull={fixesFull}
        onPickTarget={(id) => void pickTarget(id)}
        scenarioView={scenarioView}
        mode={resolved.mode}
        layout={{
          leftCollapsed,
          rightCollapsed,
          drawerOpen,
          onToggleLeft: toggleLeft,
          onToggleRight: toggleRight,
          onToggleDrawer: actions.toggleDrawer,
        }}
        onSettings={() => actions.setSettingsOpen(true)}
        onTestFix={openFix}
        onSwitchView={(next) => {
          // The tour compares the Normal preset with Thin stocks, never with a fix.
          if (tourOn && next === "compare") void openCompare(THIN_PRESET_ID, { drawer: false });
          else switchView(next);
        }}
      />

      <div className="app-body">
        <Group
          className="group-root"
          orientation="horizontal"
          defaultLayout={rootLayout}
          onLayoutChanged={(layout) => saveLayout(ROOT_KEY, layout)}
        >
          <Panel
            id="left"
            panelRef={leftRef}
            collapsible
            collapsedSize="44px"
            minSize="220px"
            maxSize="380px"
            defaultSize="250px"
            onResize={(size) => setLeftCollapsed(size.inPixels < 80)}
          >
            <div className="panel-fill">
              <LeftRail
                meta={meta}
                scenarios={scenarios}
                current={current.scenario}
                presetText={presetText}
                collapsed={leftCollapsed}
                onToggle={toggleLeft}
                onSelectPreset={loadPreset}
                onSelectScenario={loadScenario}
                onDeleteScenario={deleteScenario}
                onExportScenario={exportScenario}
                onNewScenario={openBuild}
                onReplayIntro={() => {
                  setTourOn(false);
                  setTourSetup(null);
                  setIntroOpen(true);
                }}
              />
            </div>
          </Panel>

          <Separator />

          {/* The workspace keeps room for a usable graph (440 px) beside the results (320 px). */}
          <Panel id="main" minSize="760px">
            <div className="panel-fill">
              <Group
                orientation="vertical"
                defaultLayout={mainLayout}
                onLayoutChanged={(layout) => saveLayout(MAIN_KEY, layout)}
              >
                <Panel id="workspace" minSize={`${100 - DRAWER_MAX_PCT}%`}>
                  {/* The graph and the right panel's shared container, lit in the tour's Compare step. */}
                  <div className="panel-fill" data-tour="workspace">
                  <Group
                    orientation="horizontal"
                    defaultLayout={workspaceLayout}
                    onLayoutChanged={(layout) => saveLayout(WORKSPACE_KEY, layout)}
                  >
                    <Panel
                      id="center"
                      panelRef={centerRef}
                      collapsible
                      collapsedSize="44px"
                      minSize="440px"
                      onResize={(size) => setCenterCollapsed(size.inPixels < 80)}
                    >
                      <div className="panel-fill">
                        {centerCollapsed ? (
                          <div className="rail-collapsed">
                            <button
                              type="button"
                              className="icon-button"
                              onClick={expandCenter}
                              aria-label="Expand workspace"
                            >
                              ›
                            </button>
                            <span className="rail-collapsed-label">Workspace</span>
                          </div>
                        ) : (
                          <CenterView
                            results={current}
                            meta={meta}
                            mode={resolved.mode}
                            indicators={indicators}
                            rounds={roundsFor?.id === current.scenario.id ? roundsFor.rounds : null}
                            loadFocus={resolved.client.getFocus}
                            loadRoute={routeOf}
                            compare={
                              showingCompare && comparison
                                ? {
                                    comparison,
                                    target: chosenTarget,
                                    targets: targets.filter((target) => comparisons[target.id] !== undefined),
                                    onPick: (id) => void openCompare(id, { drawer: false }),
                                  }
                                : null
                            }
                            tour={
                              tourSetup
                                ? {
                                    hideSummary: !tourSetup.summary || tourBeatHidesSummary,
                                    openSummary: tourBeatOpensSummary,
                                    startAtShock: tourSetup.shockOnly,
                                    shockLit: tourFlags.shock && tourSetup.shockOnly,
                                    onShockClick: () => setTourFlags((flags) => ({ ...flags, shock: true })),
                                    onReplay: () => {
                                      setDrawnCount(null);
                                      setTourFlags((flags) => ({ ...flags, replay: true }));
                                    },
                                    onDrawnCount: setDrawnCount,
                                  }
                                : null
                            }
                            autoplay={autoplayId === current.scenario.id}
                            onAutoplayed={() => setAutoplayId(null)}
                            live={
                              run
                                ? {
                                    title: run.title,
                                    rounds: runProgress?.rounds ?? [],
                                    elapsedMs: Math.max(0, runNow - run.started),
                                    waiting: (runProgress?.round ?? 0) === 0,
                                  }
                                : null
                            }
                          />
                        )}
                      </div>
                    </Panel>

                    <Separator />

                    <Panel
                      id="right"
                      panelRef={rightRef}
                      collapsible
                      collapsedSize="44px"
                      minSize="320px"
                      maxSize="600px"
                      defaultSize="420px"
                      onResize={(size) => setRightCollapsed(size.inPixels < 80)}
                    >
                      <div className="panel-fill" data-tour="results-panel">
                        {rightCollapsed ? (
                          <div className="rail-collapsed">
                            <button
                              type="button"
                              className="icon-button"
                              onClick={expandRight}
                              aria-label="Expand results"
                            >
                              ‹
                            </button>
                            <span className="rail-collapsed-label">{rightLabel}</span>
                          </div>
                        ) : (
                          <>
                          {/* The left panel's heading, mirrored (run B5). */}
                          <div className="rail-heading right-rail-heading">
                            <button type="button" className="icon-button" onClick={toggleRight} aria-label={LAYOUT_TEXT.collapseRight} title={LAYOUT_TEXT.collapseRight}>
                              ›
                            </button>
                            <span className="section-title">{rightLabel}</span>
                          </div>
                          <div className="right-panel-body">
                        {showingCompare && comparison ? (
                          <ComparePanel comparison={comparison} target={chosenTarget} versus={compareVersus} />
                        ) : rightView === "fix" ? (
                          <div className="fix-panel">
                            <FixForm
                              results={groupBaseline ?? current}
                              meta={meta}
                              fixCount={fixCount}
                              presetDefault={meta.presets.find((p) => p.id === (groupBaseline ?? current).scenario.id)?.defaultFix}
                              industries={current.hits.map((hit) => ({
                                id: hit.industryId,
                                label: `${hit.countryName} ${hit.name}`,
                              }))}
                              usedIds={scenarios.map((scenario) => scenario.id)}
                              initialTo={current.firstHop.some((row) => row.industryId === selectedId) ? (selectedId ?? undefined) : undefined}
                              onRun={runFix}
                              onCancel={actions.closeFix}
                            />
                            {fixBusy ? <div className="stat-note fix-running">Running the fix…</div> : null}
                          </div>
                        ) : rightView === "detail" && selectedId ? (
                          <DetailPanel
                            detail={detail}
                            loading={detailLoading}
                            error={detailError}
                            totalHits={current.totals.hitIndustries}
                            canSendSupply={current.firstHop.some((row) => row.industryId === selectedId)}
                            client={resolved.client}
                            scenarioId={current.scenario.id}
                            onCypher={setLastCypher}
                          />
                        ) : (
                          <ResultsList results={current} editParent={editParent} />
                        )}
                          </div>
                          </>
                        )}
                      </div>
                    </Panel>
                  </Group>
                  </div>
                </Panel>

                <Separator />

                <Panel
                  id="drawer"
                  panelRef={drawerRef}
                  collapsible
                  collapsedSize="44px"
                  minSize={`${DRAWER_MIN_PCT}%`}
                  maxSize={`${DRAWER_MAX_PCT}%`}
                  defaultSize="44px"
                  onResize={(size) => {
                    const open = size.inPixels > 100;
                    // The tour sizes the drawer for its own room; the user's height is kept.
                    const auto = autoSized.current;
                    autoSized.current = false;
                    if (open) setDrawerPct(size.asPercentage);
                    if (open && !tourOnRef.current && !auto) {
                      drawerHeight.current = size.asPercentage;
                      saveDrawerHeight(size.asPercentage);
                    }
                    // Only a change of the drawer's own size (a drag) updates the state.
                    const flipped = drawerShownOpen.current !== null && drawerShownOpen.current !== open;
                    drawerShownOpen.current = open;
                    if (flipped && open !== drawerOpenRef.current) {
                      if (open) actions.openDrawer();
                      else actions.closeDrawer();
                    }
                  }}
                >
                  <div className="panel-fill">
                    <BottomDrawer
                      results={current}
                      detail={detail}
                      lastCypher={lastCypher}
                      client={resolved.client}
                      meta={meta}
                      compare={
                        groupBaseline && comparison
                          ? {
                              comparisons: targets.map((t) => comparisons[t.id]).filter((c): c is Comparison => c !== undefined),
                              labels: targets.filter((t) => comparisons[t.id] !== undefined).map((t) => t.label),
                              sentence: compareSummary(comparison, compareBound, compareSubject(chosenTarget)),
                            }
                          : null
                      }
                      heightPct={drawerPct}
                      cypherAutoRun={!tourOn}
                      canCompare={targets.length > 0}
                      onOpenCompare={() => {
                        const id = chosenId ?? targets[0]?.id;
                        if (id) void openCompare(id, { drawer: true });
                      }}
                      onCypherRan={(result) => {
                        setTourFlags((flags) => ({ ...flags, cypherRan: true }));
                        if (tourOnRef.current) setTourCypherTop(topIndustryOf(result.rows));
                      }}
                      agent={{
                        activity: agentActivity,
                        canOpen: (id) => scenarios.some((scenario) => scenario.id === id),
                        onOpen: (id) => void openFromAgent(id),
                      }}
                      onToggleHeight={() => {
                        const next = nextDrawerHeight(drawerHeight.current);
                        drawerHeight.current = next;
                        saveDrawerHeight(next);
                        const ref = drawerRef.current;
                        if (!ref) return;
                        if (!drawerOpen) actions.openDrawer();
                        else ref.resize(`${next}%`);
                      }}
                    />
                  </div>
                </Panel>
              </Group>
            </div>
          </Panel>
        </Group>
      </div>

      <LearnOverlay results={current} />
      {settingsOpen ? (
        <ScenarioSettings
          meta={meta}
          scenario={current.scenario}
          client={resolved.client}
          onRun={(name, patch) => runSettings(name, patch)}
          onClose={() => actions.setSettingsOpen(false)}
          busy={run !== null}
        />
      ) : null}
      {run ? (
        <RunHold title={run.title} progress={runProgress} elapsedMs={Math.max(0, runNow - run.started)} />
      ) : null}
      {introOpen ? (
        <Intro
          onTour={() => {
            closeIntro();
            void startTour();
          }}
          onBuild={() => {
            closeIntro();
            void openDefault().then(openBuild);
          }}
          onSkip={() => {
            closeIntro();
            void openDefault();
          }}
        />
      ) : null}
      {wizardOpen ? (
        <BuildShock
          meta={meta}
          base={scenarios.find((scenario) => scenario.id === TAIWAN_PRESET.id) ?? current.scenario}
          client={resolved.client}
          onRun={(patch) => void runWizard(patch)}
          onClose={() => setWizardOpen(false)}
        />
      ) : null}
      {tourOn && tourResults && meta ? (
        <Tour
          steps={tourStepList ?? []}
          progressOf={tourProgress}
          onSetup={setupTourStep}
          onBeat={(beat) => {
            setTourBeatHidesSummary(beat.hideSummary === true);
            setTourBeatOpensSummary(beat.openSummary === true);
            if (beat.sort) actions.setSort(beat.sort);
          }}
          onShowMe={tourShowMe}
          onEnd={() => endTour()}
          onChoice={(choice) => endTour(choice)}
        />
      ) : null}
      {agentToast ? (
        <AgentToast
          created={agentToast}
          onOpen={() => {
            const id = agentToast.id;
            setAgentToast(null);
            void openFromAgent(id);
          }}
          onDismiss={() => setAgentToast(null)}
        />
      ) : null}
      <Notice />
    </div>
  );
}
