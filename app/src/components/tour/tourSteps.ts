// The guided tour's fixed route (run B2, T1; run B2.1, T and S): 8 steps over
// the live app on the Taiwan preset. Each step is a list of beats. A reading
// beat lights one area and has a Next button. An action beat has two phases:
// do (the control to use is lit and is the only thing that responds) and
// look (the area where the result shows is lit, with the "after" text and
// Next). The texts come from shared/text.ts (agreed word for word); numbers
// are filled from the results.
import { TOUR_TEXT } from "@ripple/shared";
import { TOUR_WATCH } from "../../content/presets";

/** What the user must do at an action beat; the app reports when it is done. */
export type TourAction = "shock" | "replay" | "country" | "result" | "map" | "cypher" | "cypherRun" | "compare";

/** How far the user got with an action: not yet, started (the look phase opens), done (the after text shows). */
export type TourProgress = "open" | "started" | "done";

/** The panels and view a step starts from ("Back" restores them). */
export interface TourSetup {
  left: boolean;
  right: boolean;
  drawer: boolean;
  /** The headline strip and effect bar. */
  summary: boolean;
  /** The graph shows the shock and the empty rings only. */
  shockOnly: boolean;
  /** The tour's watched industry (China construction) selected, its detail panel open. */
  watch: boolean;
}

export interface TourTexts {
  /** Step 6 after the Run beat, with the query's first row (run B3, F5). */
  cypherAfter: string;
  directHit: string;
  hitCount: string;
  knockOn: string;
  /** Step 3, over the step bar: the share one step away and the amount two or more steps away. */
  steps: string;
  /** Step 4, beat 1: the list sorted by share of output (run B4, T3). */
  resultsShare: string;
  /** Step 4, beat 2: the list sorted by USD lost. */
  resultsUsd: string;
  /** Step 5 after the click: the watched industry's hit. */
  watch: string;
  /** Step 5 after the Map click: the watched industry's loss and its largest route. */
  route: string;
  stock: string;
  compareAction: string;
  thin: string;
}

/** Where the callout should go when it fits (T3 decides otherwise). */
export type TourCalloutHint = "corner" | "center-top-right" | "left" | "right-panel" | "below" | "map-corner";

export interface TourBeat {
  /** Text shown first (do phase, or the whole of a reading beat). */
  text: string;
  /** data-tour name lit in the do phase, or on a reading beat. */
  target?: string;
  /** Set for action beats: what the user does, and the line telling them. */
  action?: TourAction;
  actionText?: string;
  /** Shown in the look phase, once the action is done. */
  after?: string;
  /** data-tour name lit in the look phase (default: the target). */
  look?: string;
  /** data-tour names that still take clicks in the look phase. */
  allow?: string[];
  /** Callout hint in the look phase. */
  callout?: TourCalloutHint;
  /** Callout hint in the do phase. */
  calloutDo?: TourCalloutHint;
  /** The headline strip and effect bar fold away for this beat, so the lit area gets the height (run B3, F4). */
  hideSummary?: boolean;
  /** The tour sorts the results list for this beat (run B4, T3); every step starts from "USD lost". */
  sort?: "share" | "loss";
  /**
   * The beat lights something inside the headline summary: the summary opens
   * for it even if the user folded it, and folds again after the tour.
   */
  openSummary?: boolean;
}

export interface TourStep {
  setup: TourSetup;
  beats: TourBeat[];
  /** Step 8 ends with four choices instead of Next. */
  final?: boolean;
}

const CLOSED: TourSetup = { left: false, right: false, drawer: false, summary: false, shockOnly: true, watch: false };

export const TOUR_STEP_COUNT = 8;

export function tourSteps(t: TourTexts): TourStep[] {
  return [
    {
      setup: CLOSED,
      beats: [{ text: TOUR_TEXT.step1, target: "shock", action: "shock", actionText: TOUR_TEXT.step1Action, after: t.directHit, look: "rings" }],
    },
    {
      setup: CLOSED,
      beats: [
        { text: TOUR_TEXT.step2, target: "replay", action: "replay", actionText: TOUR_TEXT.step2Action, after: t.hitCount, look: "rings", callout: "corner" },
      ],
    },
    {
      setup: { ...CLOSED, summary: true, shockOnly: false },
      // The summary opens for these beats; each callout sits just under its lit area, never over the graph's middle.
      beats: [
        { text: t.knockOn, target: "headline", openSummary: true, callout: "below" },
        { text: t.steps, target: "effect-bar", openSummary: true, callout: "below" },
        { text: TOUR_TEXT.step3Learn, target: "how-link", openSummary: true, callout: "below" },
      ],
    },
    {
      setup: { ...CLOSED, summary: true, shockOnly: false, right: true },
      // The tour sorts the list itself: by share of output, then by USD lost (run B4, T3).
      beats: [
        { text: t.resultsShare, target: "results-list", sort: "share" },
        { text: t.resultsUsd, target: "results-list", sort: "loss" },
      ],
    },
    {
      setup: { ...CLOSED, summary: true, shockOnly: false, right: true },
      beats: [
        { text: TOUR_TEXT.step5Country, target: "results-country", action: "country", actionText: TOUR_TEXT.step5Country },
        // The look phase lights the detail panel's scroll area, above its buttons; the callout goes left, over the graph (F3).
        { text: TOUR_TEXT.step5Industry, target: `result-${TOUR_WATCH.id}`, action: "result", actionText: TOUR_TEXT.step5Industry, after: t.watch, look: "detail-body", callout: "left" },
        // The map beat folds the summary so the map gets the height. Do phase: the callout sits just under the
        // Map tab (run B5); look phase: the route is lit and the callout sits in the map's bottom left corner,
        // off the route and off the detail panel's title.
        {
          text: TOUR_TEXT.step5Map,
          target: "map-tab",
          action: "map",
          actionText: TOUR_TEXT.step5Map,
          after: t.route,
          look: "map-route",
          callout: "map-corner",
          calloutDo: "below",
          hideSummary: true,
        },
      ],
    },
    {
      setup: { ...CLOSED, summary: true, shockOnly: false, right: true, watch: true },
      beats: [
        { text: TOUR_TEXT.step6, target: "view-cypher", action: "cypher", actionText: TOUR_TEXT.step6Action },
        {
          text: TOUR_TEXT.step6Run,
          target: "cypher-run",
          action: "cypherRun",
          actionText: TOUR_TEXT.step6Run,
          after: t.cypherAfter,
          look: "drawer",
          callout: "center-top-right",
        },
      ],
    },
    {
      // The left rail opens so the callout has room beside the lit graph and list.
      setup: { ...CLOSED, summary: true, shockOnly: false, right: true, left: true },
      beats: [{ text: t.stock, target: "compare-button", action: "compare", actionText: t.compareAction, after: t.thin, look: "workspace", allow: ["compare-bound"] }],
    },
    {
      setup: { left: true, right: true, drawer: false, summary: true, shockOnly: false, watch: false },
      beats: [{ text: TOUR_TEXT.step8 }],
      final: true,
    },
  ];
}
