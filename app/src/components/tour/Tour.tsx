import { useEffect, useLayoutEffect, useRef, useState, type JSX, type ReactNode } from "react";
import { TOUR_CODE, TOUR_TEXT, tourStepCount } from "@ripple/shared";
import {
  CALLOUT_WIDTHS,
  clampRadii,
  coversSpot,
  inside,
  parseRadius,
  placeCallout,
  roundedPath,
  type CalloutHint,
  type CalloutPlace,
  type Radii,
  type Spot,
} from "./tourPlacement";
import { TOUR_STEP_COUNT, type TourAction, type TourBeat, type TourCalloutHint, type TourProgress, type TourSetup, type TourStep } from "./tourSteps";

export type TourChoice = "fix" | "settings" | "build" | "explore";

export interface TourProps {
  steps: TourStep[];
  /** How far the user got with an action: open (do phase), started or done (look phase). */
  progressOf(action: TourAction): TourProgress;
  /** Put the app in a step's start state (panels, view, selection). */
  onSetup(setup: TourSetup, step: number): void;
  /** "Show me": perform the action for the user. */
  onShowMe(action: TourAction): void;
  /** The beat on screen changed (the app folds the summary for beats that ask for it). */
  onBeat?(beat: TourBeat): void;
  onEnd(): void;
  onChoice(choice: TourChoice): void;
}

/** "Show me" appears in a do phase after this long (ms). */
const SHOW_ME_MS = 10_000;
/**
 * Moving to a new lit area: the spotlight, the dim and the callout fade out
 * together, and in together at the new area once it is in place (ms; the CSS
 * transition in app.css has the same length).
 */
export const FADE_MS = 200;
/** Events a look phase blocks inside the lit area (scroll, wheel and hover still work). */
const CLICK_EVENTS = ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "dblclick", "auxclick", "contextmenu"] as const;

function reducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

function findTarget(name: string | undefined): Element | null {
  return name ? document.querySelector(`[data-tour="${name}"]`) : null;
}

/** Room between a bare target's content and the ring, and the ring's radius there (run B3, F1). */
export const BARE_ROOM = 4;

function clear(color: string): boolean {
  return color === "transparent" || /^rgba\(.*,\s*0\)$/.test(color.replace(/\s+/g, " "));
}

/**
 * A text link or a bare heading: no border, no background, no shadow, and a
 * text-level element. Panels, cards and buttons with their own border or
 * background are lit exactly (F1).
 */
export function isBare(element: Element, style: CSSStyleDeclaration): boolean {
  if (element instanceof SVGElement) return false;
  const sides = ["Top", "Right", "Bottom", "Left"] as const;
  const noBorder = sides.every((side) => {
    const width = Number.parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) || 0;
    const kind = style.getPropertyValue(`border-${side.toLowerCase()}-style`);
    return width === 0 || kind === "none" || clear(style.getPropertyValue(`border-${side.toLowerCase()}-color`));
  });
  const noFill = clear(style.backgroundColor) && (style.backgroundImage === "none" || style.backgroundImage === "") && (style.boxShadow === "none" || style.boxShadow === "");
  const textLevel = style.display.startsWith("inline") || /^(A|BUTTON|H[1-6]|LABEL|SPAN)$/.test(element.tagName);
  return noBorder && noFill && textLevel;
}

/** The lit area of an element: its box and its own computed corner radii; bare targets get BARE_ROOM around them (T2, F1). */
export function readSpot(element: Element | null): Spot | null {
  if (!element) return null;
  const box = element.getBoundingClientRect();
  if (box.width === 0 && box.height === 0) return null;
  // A drawn shape (the map's route) asks for room around it with data-tour-pad.
  const pad = Number(element.getAttribute("data-tour-pad")) || 0;
  if (pad > 0) {
    return { left: box.left - pad, top: box.top - pad, width: box.width + 2 * pad, height: box.height + 2 * pad, radii: [pad, pad, pad, pad] };
  }
  let radii: Radii;
  if (element instanceof SVGCircleElement) {
    const r = Math.min(box.width, box.height) / 2;
    radii = [r, r, r, r];
  } else {
    const style = window.getComputedStyle(element);
    if (isBare(element, style)) {
      const room = BARE_ROOM;
      return {
        left: box.left - room,
        top: box.top - room,
        width: box.width + 2 * room,
        height: box.height + 2 * room,
        radii: [room, room, room, room],
      };
    }
    const side = Math.min(box.width, box.height);
    radii = [
      parseRadius(style.borderTopLeftRadius, side),
      parseRadius(style.borderTopRightRadius, side),
      parseRadius(style.borderBottomRightRadius, side),
      parseRadius(style.borderBottomLeftRadius, side),
    ];
  }
  return { left: box.left, top: box.top, width: box.width, height: box.height, radii: clampRadii(radii, box.width, box.height) };
}

/** True when a click at the element's center reaches it (or a child), with the tour's own layers left out (T4). */
function reachable(element: Element, tourRoot: Element | null): boolean {
  const box = element.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return false;
  const hit = document.elementsFromPoint(x, y).find((node) => !tourRoot?.contains(node));
  return hit !== undefined && (hit === element || element.contains(hit));
}

/** Waits until the element stops moving (a smooth scroll ended), at most `maxMs`. */
async function settle(element: Element, maxMs = 1500): Promise<void> {
  const started = performance.now();
  let last = "";
  let still = 0;
  while (performance.now() - started < maxMs && still < 4) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const box = element.getBoundingClientRect();
    const key = `${Math.round(box.left)},${Math.round(box.top)}`;
    still = key === last ? still + 1 : 0;
    last = key;
  }
}

/** The nearest ancestor that scrolls vertically. */
function scrollParent(element: Element): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const style = window.getComputedStyle(node);
    if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight) return node;
  }
  return null;
}

/**
 * Before the spotlight lands: scroll the target into view inside its scroll
 * area. In a do phase, also check that its center really takes a click; if
 * not, scroll again (T4). Looks for the target every frame, up to 3 s. The scroll is
 * instant: it happens while the spotlight is faded out, so a smooth scroll
 * would only make the wait longer.
 */
async function land(name: string, tourRoot: Element | null, alive: () => boolean, needsClick: boolean): Promise<void> {
  const started = performance.now();
  let element = findTarget(name);
  while (!readSpot(element) && performance.now() - started < 3000 && alive()) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    element = findTarget(name);
  }
  if (!element || !alive()) return;
  const behavior: ScrollBehavior = "auto";
  // An area only to look at (some take no clicks at all, like the rings or the
  // map's route) just needs to be in the window.
  if (!needsClick) {
    const box = element.getBoundingClientRect();
    if (box.bottom <= 0 || box.top >= window.innerHeight || box.right <= 0 || box.left >= window.innerWidth) {
      element.scrollIntoView({ block: "nearest", inline: "nearest", behavior });
    }
    return;
  }
  for (let attempt = 0; attempt < 4 && alive(); attempt += 1) {
    if (reachable(element, tourRoot)) return;
    if (attempt < 2) {
      element.scrollIntoView({ block: "center", inline: "nearest", behavior });
    } else {
      // Something sticky still covers it: move the target up by the covered part.
      const parent = scrollParent(element);
      const box = element.getBoundingClientRect();
      const cover = document.elementsFromPoint(box.left + box.width / 2, box.top + box.height / 2).find((node) => !tourRoot?.contains(node));
      const coverTop = cover ? cover.getBoundingClientRect().top : box.top;
      parent?.scrollBy({ top: Math.max(box.height, box.bottom - coverTop + 8), behavior });
    }
    await settle(element);
  }
}

/** A lit area's box, rounded, as a key: two equal keys in a row mean it did not move. */
function spotKey(name: string): string {
  const spot = readSpot(findTarget(name));
  return spot ? [spot.left, spot.top, spot.width, spot.height].map(Math.round).join(",") : "none";
}

/**
 * Waits until the lit area has kept its place and size for two frames
 * (panels done opening, a list done filtering), at most `maxMs` (run B4, T1).
 */
async function steady(name: string, alive: () => boolean, maxMs = 1500): Promise<void> {
  const started = performance.now();
  let last = spotKey(name);
  let still = 0;
  while (alive() && still < 2 && performance.now() - started < maxMs) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const key = spotKey(name);
    still = key === last ? still + 1 : 0;
    last = key;
  }
}

/** Keys that scroll a page or a list when the focus is not in a field. */
const SCROLL_KEYS = new Set([" ", "PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

/** True for an element that uses arrow keys or Space itself (fields, menus, buttons). */
function ownsKeys(node: EventTarget | null): boolean {
  return node instanceof HTMLElement && (node.isContentEditable || /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(node.tagName));
}

/**
 * Locks every scroll in the app while a do phase waits for its click (run B4,
 * T2): wheel and touch moves are stopped, scroll keys outside fields are
 * stopped, and a scroll that still happens (a dragged scrollbar) is put back.
 * Returns the unlock.
 */
function lockScroll(tourRoot: Element | null): () => void {
  const pinned = new Map<Element, [number, number]>();
  const all = [document.scrollingElement, ...Array.from(document.querySelectorAll("body *"))];
  for (const node of all) {
    if (!node || tourRoot?.contains(node)) continue;
    if (node.scrollHeight > node.clientHeight || node.scrollWidth > node.clientWidth) pinned.set(node, [node.scrollTop, node.scrollLeft]);
  }
  const stop = (event: Event) => {
    if (event.target instanceof Node && tourRoot?.contains(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const keys = (event: KeyboardEvent) => {
    if (!SCROLL_KEYS.has(event.key) || ownsKeys(event.target)) return;
    if (event.target instanceof Node && tourRoot?.contains(event.target)) return;
    event.preventDefault();
  };
  const putBack = (event: Event) => {
    const node = event.target === document ? document.scrollingElement : event.target instanceof Element ? event.target : null;
    const at = node ? pinned.get(node) : undefined;
    if (!node || !at) return;
    if (node.scrollTop !== at[0]) node.scrollTop = at[0];
    if (node.scrollLeft !== at[1]) node.scrollLeft = at[1];
  };
  const options = { capture: true, passive: false } as const;
  window.addEventListener("wheel", stop, options);
  window.addEventListener("touchmove", stop, options);
  window.addEventListener("keydown", keys, true);
  document.addEventListener("scroll", putBack, true);
  return () => {
    window.removeEventListener("wheel", stop, options);
    window.removeEventListener("touchmove", stop, options);
    window.removeEventListener("keydown", keys, true);
    document.removeEventListener("scroll", putBack, true);
  };
}

/** Renders the command in a tour text in monospace (its two hyphens stay two). */
function withCode(text: string): ReactNode {
  const at = text.indexOf(TOUR_CODE);
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <code className="tour-code">{TOUR_CODE}</code>
      {text.slice(at + TOUR_CODE.length)}
    </>
  );
}

/**
 * The guided tour over the live app. An action beat starts in its do phase:
 * the control to use is lit and is the only thing that responds. Once the
 * action is done the look phase lights the area where the result shows; there
 * scroll, wheel and hover work and clicks are blocked, except on the controls
 * the beat allows. Reading beats work like look phases. Back, End tour and
 * "Step n of 8" are always shown.
 */
/** The callout hint for a beat's phase, turned into a placement hint with live boxes. */
function calloutHint(name: TourCalloutHint | undefined): CalloutHint {
  if (name === "corner") return { kind: "corner" };
  if (name === "left") return { kind: "left" };
  if (name === "below") return { kind: "below" };
  if (name === "map-corner") {
    const hero = findTarget("hero")?.getBoundingClientRect();
    return hero ? { kind: "bottom-left", box: { left: hero.left, top: hero.top, width: hero.width, height: hero.height } } : null;
  }
  const anchorName = name === "center-top-right" ? "center-column" : name === "right-panel" ? "results-panel" : null;
  const anchor = anchorName ? findTarget(anchorName)?.getBoundingClientRect() : undefined;
  return anchor ? { kind: "anchor", box: { left: anchor.left, top: anchor.top, width: anchor.width, height: anchor.height } } : null;
}

export function Tour({ steps, progressOf, onSetup, onShowMe, onBeat, onEnd, onChoice }: TourProps): JSX.Element | null {
  const [step, setStep] = useState(0);
  const [beat, setBeat] = useState(0);
  const [showMe, setShowMe] = useState(false);
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  const rootRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [calloutSize, setCalloutSize] = useState({ width: 340, height: 170 });

  const current = steps[step];
  const entry = current?.beats[beat];
  const action = entry?.action;
  const progress: TourProgress = action ? progressOf(action) : "done";
  const phase: "do" | "look" = action && progress === "open" ? "do" : "look";
  const litName = phase === "do" ? entry?.target : (entry?.look ?? entry?.target);
  const landKey = `${step}:${beat}:${phase}:${litName ?? ""}`;
  // The lit area of a step. A new area fades out and in; a new beat on the same
  // area (a new text, a new sort, the replay's end) stays on screen.
  const area = `${step}:${litName ?? ""}`;

  // The lit area: where it is now (target), and where the spotlight is drawn.
  const [landed, setLanded] = useState<string | null>(null);
  const [target, setTarget] = useState<{ key: string; spot: Spot | null } | null>(null);
  const [drawn, setDrawn] = useState<Spot | null>(null);
  const targetRef = useRef(target);
  targetRef.current = target;

  // Each step starts from its own state; Back returns to the previous step's.
  const setupRef = useRef(onSetup);
  setupRef.current = onSetup;
  useEffect(() => {
    const next = steps[step];
    if (next) setupRef.current(next.setup, step + 1);
    // Only a step change sets the app up; the step list is rebuilt when numbers arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  // The app hears which beat is on screen (F4 folds the summary for the map beat; step 3 opens it).
  const beatRef = useRef(onBeat);
  beatRef.current = onBeat;
  useEffect(() => {
    const shown = steps[step]?.beats[beat];
    if (shown) beatRef.current?.(shown);
    // Only a change of step or beat counts; the step list is rebuilt when numbers arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, beat]);

  // A done action with no "after" text moves on to the next beat by itself.
  useEffect(() => {
    if (action && progress === "done" && !entry?.after && current && beat < current.beats.length - 1) setBeat(beat + 1);
  }, [action, progress, entry?.after, current, beat]);

  // "Show me" only in a do phase.
  useEffect(() => {
    setShowMe(false);
    if (phase !== "do") return undefined;
    const timer = window.setTimeout(() => setShowMe(true), SHOW_ME_MS);
    return () => window.clearTimeout(timer);
  }, [step, beat, phase]);

  // T4: scroll the next lit area into view before the spotlight lands on it.
  useEffect(() => {
    let alive = true;
    if (!litName) {
      setLanded(landKey);
      return undefined;
    }
    // The lit area is measured only once the scroll has ended and it has stopped moving (run B4, T1).
    void land(litName, rootRef.current, () => alive, phase === "do")
      .then(() => steady(litName, () => alive))
      .then(() => {
        if (alive) setLanded(landKey);
      });
    return () => {
      alive = false;
    };
    // landKey holds the phase.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [landKey, litName]);

  // Follow the lit area while panels open, lists scroll and the window resizes.
  const isLanded = landed === landKey;
  useEffect(() => {
    if (!isLanded) return undefined;
    const update = () => {
      const next = { key: landKey, spot: litName ? readSpot(findTarget(litName)) : null };
      setTarget((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
      setSize((prev) => (prev.width === window.innerWidth && prev.height === window.innerHeight ? prev : { width: window.innerWidth, height: window.innerHeight }));
    };
    update();
    const timer = window.setInterval(update, 120);
    window.addEventListener("resize", update);
    document.addEventListener("scroll", update, true);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("resize", update);
      document.removeEventListener("scroll", update, true);
    };
  }, [isLanded, landKey, litName]);

  // The area on screen. While it differs from `area`, the old spotlight and
  // callout fade out (they keep their place and text), then the new ones fade
  // in together once the new area has landed and the callout has its place.
  const [shownArea, setShownArea] = useState<string | null>(null);
  const live = shownArea === area;
  const leftAt = useRef(Number.NEGATIVE_INFINITY);
  useLayoutEffect(() => {
    leftAt.current = performance.now();
  }, [area]);

  // While on screen, the spotlight follows its area at once.
  useEffect(() => {
    if (live && target && target.key === landKey) setDrawn(target.spot);
  }, [live, target, landKey]);

  // T1: in a look phase (and on reading beats) the lit area takes no clicks,
  // except on the controls the beat allows. A capture-phase handler runs
  // before the app's own handlers. Nothing takes clicks while the spotlight fades.
  const mode = useRef({ phase, allow: entry?.allow ?? [], live });
  mode.current = { phase, allow: entry?.allow ?? [], live };
  useEffect(() => {
    const block = (event: Event) => {
      const node = event.target;
      if (!(node instanceof Node) || rootRef.current?.contains(node)) return;
      const { phase: now, allow, live: onScreen } = mode.current;
      if (now === "do" && onScreen) return;
      if (now === "look" && onScreen && allow.some((name) => findTarget(name)?.contains(node))) return;
      event.preventDefault();
      event.stopPropagation();
    };
    for (const type of CLICK_EVENTS) window.addEventListener(type, block, true);
    return () => {
      for (const type of CLICK_EVENTS) window.removeEventListener(type, block, true);
    };
  }, []);

  // T2 (run B4): while a do phase waits for its click, nothing in the app scrolls.
  const locked = phase === "do" && live;
  useEffect(() => (locked ? lockScroll(rootRef.current) : undefined), [locked, landKey]);

  // The callout's size, measured on a hidden copy with the current text (the
  // shown one may still hold the previous beat's text while it fades out).
  useLayoutEffect(() => {
    const element = measureRef.current;
    if (!element) return;
    const next = { width: element.offsetWidth, height: element.offsetHeight };
    setCalloutSize((prev) => (prev.width === next.width && prev.height === next.height ? prev : next));
  });

  // The callout narrows only when no side has room, and never widens again within one phase.
  const narrowest = useRef<{ key: string; index: number }>({ key: "", index: 0 });
  if (narrowest.current.key !== landKey) narrowest.current = { key: landKey, index: 0 };

  // T1 (run B4): the callout is placed once per beat, against the area this
  // phase landed on, after it stopped moving. Within the beat it keeps its
  // place while that place still fits (a longer text, a resize).
  const hint = calloutHint(phase === "look" ? entry?.callout : entry?.calloutDo);
  const heightAt = (width: number) => (width === calloutSize.width ? calloutSize.height : Math.ceil((calloutSize.height * calloutSize.width) / width));
  const ready = isLanded && target?.key === landKey;
  const fresh = ready ? placeCallout(target.spot, heightAt, size, hint, narrowest.current.index) : null;
  if (fresh && fresh.index > narrowest.current.index) narrowest.current.index = fresh.index;
  const [placed, setPlaced] = useState<(CalloutPlace & { key: string }) | null>(null);
  const keepPlace =
    placed !== null &&
    placed.key === landKey &&
    inside({ left: placed.left, top: placed.top, width: placed.width, height: heightAt(placed.width) }, size) &&
    (!target?.spot || !coversSpot({ left: placed.left, top: placed.top, width: placed.width, height: heightAt(placed.width) }, target.spot));
  const nextPlace = fresh && !keepPlace ? { key: landKey, left: fresh.left, top: fresh.top, width: fresh.width } : null;
  useLayoutEffect(() => {
    if (nextPlace) setPlaced(nextPlace);
    // nextPlace is new on every render; its values decide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextPlace?.key, nextPlace?.left, nextPlace?.top, nextPlace?.width]);

  // Fade in at the new area once it landed and the callout is placed, and no
  // sooner than the fade out of the old one has ended.
  const placedNow = placed !== null && placed.key === landKey;
  useEffect(() => {
    if (live || !ready || !placedNow) return undefined;
    const wait = reducedMotion() ? 0 : Math.max(0, FADE_MS - (performance.now() - leftAt.current));
    const show = () => {
      setDrawn(targetRef.current?.key === landKey ? (targetRef.current.spot ?? null) : null);
      setShownArea(area);
    };
    if (wait === 0) {
      show();
      return undefined;
    }
    const timer = window.setTimeout(show, wait);
    return () => window.clearTimeout(timer);
  }, [live, ready, placedNow, area, landKey]);

  // What the callout showed last while on screen: it keeps that text and place while it fades out.
  const frozen = useRef<{ body: ReactNode; place: CalloutPlace } | null>(null);

  if (!current || !entry) return null;

  const next = (): void => {
    if (beat < current.beats.length - 1) setBeat(beat + 1);
    else if (step < steps.length - 1) {
      setStep(step + 1);
      setBeat(0);
    }
  };
  const back = (): void => {
    // Back restores the start state of the previous step.
    if (step === 0) {
      setBeat(0);
      onSetup(current.setup, 1);
      return;
    }
    setStep(step - 1);
    setBeat(0);
  };

  const spot = drawn;
  const place = placed ?? fresh ?? { left: -10_000, top: 0, width: CALLOUT_WIDTHS[0] };

  // Nothing outside the lit area responds; while the spotlight fades, nothing at all.
  const blockers =
    spot && live
      ? [
          { left: 0, top: 0, width: size.width, height: Math.max(0, spot.top) },
          { left: 0, top: spot.top + spot.height, width: size.width, height: Math.max(0, size.height - spot.top - spot.height) },
          { left: 0, top: spot.top, width: Math.max(0, spot.left), height: spot.height },
          { left: spot.left + spot.width, top: spot.top, width: Math.max(0, size.width - spot.left - spot.width), height: spot.height },
        ]
      : [{ left: 0, top: 0, width: size.width, height: size.height }];

  const waiting = action !== undefined && progress === "started";
  const showAfter = action !== undefined && progress === "done" && entry.after;
  const canNext = phase === "look" && !waiting && !current.final;
  const path = spot ? roundedPath(spot) : null;

  // The callout's content; the measuring copy has no test ids.
  const bodyFor = (measure: boolean) => (
    <>
      <div className="tour-count">{tourStepCount(step + 1, TOUR_STEP_COUNT)}</div>
      {showAfter ? (
        <p className="tour-after">{withCode(entry.after ?? "")}</p>
      ) : (
        <>
          <p className="tour-text">{withCode(entry.text)}</p>
          {phase === "do" && entry.actionText && entry.actionText !== entry.text ? <p className="tour-action">{entry.actionText}</p> : null}
        </>
      )}
      {current.final ? (
        <div className="tour-choices">
          <button type="button" className="primary-button" onClick={() => onChoice("fix")}>
            {TOUR_TEXT.step8Buttons.fix}
          </button>
          <button type="button" className="secondary-button" onClick={() => onChoice("settings")}>
            {TOUR_TEXT.step8Buttons.settings}
          </button>
          <button type="button" className="secondary-button" onClick={() => onChoice("build")}>
            {TOUR_TEXT.step8Buttons.build}
          </button>
          <button type="button" className="secondary-button" onClick={() => onChoice("explore")}>
            {TOUR_TEXT.step8Buttons.explore}
          </button>
        </div>
      ) : null}
      <div className="tour-buttons">
        <button type="button" className="link-button" onClick={back} disabled={step === 0 && beat === 0}>
          {TOUR_TEXT.back}
        </button>
        <button type="button" className="link-button" onClick={onEnd}>
          {TOUR_TEXT.end}
        </button>
        <span className="tour-spacer" />
        {phase === "do" && showMe && action ? (
          <button type="button" className="link-button" onClick={() => onShowMe(action)} data-testid={measure ? undefined : "tour-show-me"}>
            {TOUR_TEXT.showMe}
          </button>
        ) : null}
        {canNext ? (
          <button type="button" className="primary-button" onClick={next} data-testid={measure ? undefined : "tour-next"}>
            {TOUR_TEXT.next}
          </button>
        ) : null}
      </div>
    </>
  );
  const body = bodyFor(false);
  if (live) frozen.current = { body, place };
  const shownBody = live ? body : (frozen.current?.body ?? null);
  const shownPlace = live ? place : (frozen.current?.place ?? place);

  return (
    <div
      className={live ? "tour tour-live" : "tour"}
      data-testid="tour"
      data-phase={phase}
      data-lit={isLanded ? (litName ?? "") : ""}
      data-live={live ? "true" : "false"}
      data-step={step + 1}
      data-beat={beat + 1}
      ref={rootRef}
    >
      <svg className="tour-dim" width={size.width} height={size.height} aria-hidden="true">
        <defs>
          <mask id="tour-cutout" maskUnits="userSpaceOnUse" x={0} y={0} width={size.width} height={size.height}>
            <rect x={0} y={0} width={size.width} height={size.height} fill="#fff" />
            {path ? <path d={path} fill="#000" /> : null}
          </mask>
        </defs>
        {/* A beat with nothing to light (the last step's choices) does not dim the app: never a dim without a spotlight. */}
        {path ? <rect x={0} y={0} width={size.width} height={size.height} className="tour-shade" mask="url(#tour-cutout)" /> : null}
        {path && spot ? (
          <path
            d={path}
            className="tour-ring"
            data-testid="tour-ring"
            data-left={spot.left}
            data-top={spot.top}
            data-width={spot.width}
            data-height={spot.height}
            data-radii={spot.radii.join(",")}
          />
        ) : null}
      </svg>
      {blockers.map((box, index) => (
        <div key={index} className="tour-block" style={box} />
      ))}
      <div
        className="tour-callout"
        role="dialog"
        aria-modal="false"
        aria-label={tourStepCount(step + 1, TOUR_STEP_COUNT)}
        aria-hidden={live ? undefined : true}
        style={{ left: shownPlace.left, top: shownPlace.top, width: shownPlace.width }}
        data-testid="tour-callout"
        data-shown={live ? "true" : "false"}
      >
        {shownBody}
      </div>
      {/* A hidden copy with the current text, for the callout's height before it is placed. */}
      <div ref={measureRef} className="tour-callout tour-callout-measure" aria-hidden="true" inert style={{ width: place.width }}>
        {bodyFor(true)}
      </div>
    </div>
  );
}
