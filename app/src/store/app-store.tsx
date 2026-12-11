import {
  createContext,
  useContext,
  useMemo,
  useReducer,
  type ReactNode,
} from "react";
import type { SortMode } from "../lib/results";
import type { LearnSection } from "../components/learn/LearnPanel";

export type { LearnSection };

export type DrawerTab = "compare" | "cypher" | "exporters" | "agent";
export type ViewMode = "graph" | "map";
/** Which scenario in the baseline/fix group is shown. */
export type ScenarioView = "baseline" | "fix" | "compare";
/** What the right panel shows when not overridden by compare mode. */
export type RightView = "results" | "detail" | "fix";
export type ResultsFilter = "all" | "changed";
export type MapBound = "low" | "high";
/** What the map colors countries by: share of output (default) or USD lost. */
export type MapMetric = "share" | "usd";

export interface AppState {
  /** Selected industry id, shared by the results list, graph, map and detail. */
  selectedId: string | null;
  view: ViewMode;
  scenarioView: ScenarioView;
  rightView: RightView;
  sort: SortMode;
  /** Country code filter, or "all". */
  country: string;
  search: string;
  resultsFilter: ResultsFilter;
  mapBound: MapBound;
  mapMetric: MapMetric;
  drawerOpen: boolean;
  drawerTab: DrawerTab;
  /** Transient message for features that arrive in a later milestone. */
  notice: string | null;
  /** Learn overlay section, or null when closed. */
  learn: LearnSection | null;
  /** Scenario settings side sheet. */
  settingsOpen: boolean;
  /** One end for Compare: the compare list, the graph change view and the drawer table. */
  compareBound: MapBound;
}

const initialState: AppState = {
  selectedId: null,
  view: "graph",
  scenarioView: "baseline",
  rightView: "results",
  sort: "loss",
  country: "all",
  search: "",
  resultsFilter: "all",
  mapBound: "low",
  mapMetric: "share",
  drawerOpen: false,
  drawerTab: "cypher",
  notice: null,
  learn: null,
  settingsOpen: false,
  compareBound: "low",
};

type Action =
  | { type: "select"; id: string | null; openDetail: boolean }
  | { type: "view"; view: ViewMode }
  | { type: "scenarioView"; view: ScenarioView }
  | { type: "rightView"; view: RightView }
  | { type: "closeFix" }
  | { type: "sort"; sort: SortMode }
  | { type: "country"; country: string }
  | { type: "search"; search: string }
  | { type: "resultsFilter"; filter: ResultsFilter }
  | { type: "mapBound"; bound: MapBound }
  | { type: "mapMetric"; metric: MapMetric }
  | { type: "drawerOpen"; tab?: DrawerTab }
  | { type: "drawerClose" }
  | { type: "drawerToggle" }
  | { type: "drawerTab"; tab: DrawerTab }
  | { type: "notice"; message: string }
  | { type: "dismissNotice" }
  | { type: "learn"; section: LearnSection | null }
  | { type: "settingsOpen"; open: boolean }
  | { type: "compareBound"; bound: MapBound };

function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case "select": {
      if (action.id === null) {
        return {
          ...state,
          selectedId: null,
          rightView: state.rightView === "detail" ? "results" : state.rightView,
        };
      }
      return {
        ...state,
        selectedId: action.id,
        rightView: action.openDetail ? "detail" : state.rightView,
      };
    }
    case "view":
      return { ...state, view: action.view };
    case "scenarioView":
      return { ...state, scenarioView: action.view, selectedId: null };
    case "rightView":
      return { ...state, rightView: action.view };
    case "closeFix":
      return { ...state, rightView: state.selectedId ? "detail" : "results" };
    case "sort":
      return { ...state, sort: action.sort };
    case "country":
      return { ...state, country: action.country };
    case "search":
      return { ...state, search: action.search };
    case "resultsFilter":
      return { ...state, resultsFilter: action.filter };
    case "mapBound":
      return { ...state, mapBound: action.bound };
    case "mapMetric":
      return { ...state, mapMetric: action.metric };
    case "drawerOpen":
      return { ...state, drawerOpen: true, drawerTab: action.tab ?? state.drawerTab };
    case "drawerClose":
      return { ...state, drawerOpen: false };
    case "drawerToggle":
      return { ...state, drawerOpen: !state.drawerOpen };
    case "drawerTab":
      return { ...state, drawerTab: action.tab, drawerOpen: true };
    case "notice":
      return { ...state, notice: action.message };
    case "dismissNotice":
      return { ...state, notice: null };
    case "learn":
      return { ...state, learn: action.section };
    case "settingsOpen":
      return { ...state, settingsOpen: action.open };
    case "compareBound":
      return { ...state, compareBound: action.bound };
    default:
      return state;
  }
}

export interface AppActions {
  /** Select and open the detail panel. */
  select(id: string | null): void;
  /** Select without changing the right panel (used by compare and map). */
  selectOnly(id: string): void;
  clearSelection(): void;
  setView(view: ViewMode): void;
  setScenarioView(view: ScenarioView): void;
  setRightView(view: RightView): void;
  openFix(): void;
  closeFix(): void;
  setSort(sort: SortMode): void;
  setCountry(country: string): void;
  setSearch(search: string): void;
  setResultsFilter(filter: ResultsFilter): void;
  setMapBound(bound: MapBound): void;
  setMapMetric(metric: MapMetric): void;
  openDrawer(tab?: DrawerTab): void;
  closeDrawer(): void;
  toggleDrawer(): void;
  setDrawerTab(tab: DrawerTab): void;
  showNotice(message: string): void;
  dismissNotice(): void;
  /** Open the Learn overlay at a section, or close it with null. */
  openLearn(section: LearnSection | null): void;
  setSettingsOpen(open: boolean): void;
  setCompareBound(bound: MapBound): void;
}

interface AppContextValue {
  state: AppState;
  actions: AppActions;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);

  const actions = useMemo<AppActions>(
    () => ({
      select: (id) => dispatch({ type: "select", id, openDetail: true }),
      selectOnly: (id) => dispatch({ type: "select", id, openDetail: false }),
      clearSelection: () => dispatch({ type: "select", id: null, openDetail: false }),
      setView: (view) => dispatch({ type: "view", view }),
      setScenarioView: (view) => dispatch({ type: "scenarioView", view }),
      setRightView: (view) => dispatch({ type: "rightView", view }),
      openFix: () => dispatch({ type: "rightView", view: "fix" }),
      closeFix: () => dispatch({ type: "closeFix" }),
      setSort: (sort) => dispatch({ type: "sort", sort }),
      setCountry: (country) => dispatch({ type: "country", country }),
      setSearch: (search) => dispatch({ type: "search", search }),
      setResultsFilter: (filter) => dispatch({ type: "resultsFilter", filter }),
      setMapBound: (bound) => dispatch({ type: "mapBound", bound }),
      setMapMetric: (metric) => dispatch({ type: "mapMetric", metric }),
      openDrawer: (tab) => dispatch({ type: "drawerOpen", tab }),
      closeDrawer: () => dispatch({ type: "drawerClose" }),
      toggleDrawer: () => dispatch({ type: "drawerToggle" }),
      setDrawerTab: (tab) => dispatch({ type: "drawerTab", tab }),
      showNotice: (message) => dispatch({ type: "notice", message }),
      dismissNotice: () => dispatch({ type: "dismissNotice" }),
      openLearn: (section) => dispatch({ type: "learn", section }),
      setSettingsOpen: (open) => dispatch({ type: "settingsOpen", open }),
      setCompareBound: (bound) => dispatch({ type: "compareBound", bound }),
    }),
    [],
  );

  const value = useMemo<AppContextValue>(() => ({ state, actions }), [state, actions]);
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

function useAppContext(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp must be used inside <AppProvider>");
  return value;
}

export function useAppState(): AppState {
  return useAppContext().state;
}

export function useAppActions(): AppActions {
  return useAppContext().actions;
}