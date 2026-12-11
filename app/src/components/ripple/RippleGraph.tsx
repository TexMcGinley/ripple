// Draws the ripple: a radial tree where the ring counts supplier links from
// the shock along each industry's main supplier, so every line spans one ring.
// The replay grows ring by ring; a pulse marks the ring that just appeared.
// Hovering an industry lights its chain back to the shock; the wheel, drag
// and pinch zoom and pan; a country can be focused, which adds its largest
// hits with their chains and fades the rest.
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import type { CountryLike, ReachedIndustry, RoundReach } from "@ripple/shared";
import {
  FIX_TEXT,
  RIPPLE_TEXT,
  changeCard,
  changeLabel,
  focusOptionText,
  formatUsd,
  formatUsdRange,
  rippleNodeCard,
  rippleNodeTitle,
  rippleShockCard,
  type RippleNodeCard,
} from "@ripple/shared";
import { CountryOptions } from "../CountryOptions";
import {
  MAX_NODE_PX,
  labelsForZoom,
  nodeScreenRadius,
  placeLabels,
  rippleLayout,
  screenRadius,
  type Box,
  type LabelCandidate,
  type RippleNode,
  type RippleSource,
} from "./rippleLayout.js";
import { chainToSource, nodesAtFrame } from "./playback.js";
import { ringColor } from "../../lib/ringColors";
import { CHANGE_COLORS, changeKind, changeRoots, deltaOf, worstIds, type ChangeInfo } from "./change.js";

const COLORS = {
  ink: "#171923",
  graphite: "#5C5E6B",
  silver: "#D9D8DE",
  line: "#B9B8C2",
  paper: "#F5F3EF",
};

export { RING_COLORS } from "../../lib/ringColors";

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 16;
/** A pointer that moved less than this between down and up is a click, not a drag. */
const CLICK_SLOP = 4;
const CARD_GAP = 14;
const CARD_MARGIN = 8;
/** Hover and click pick the nearest node within this distance of the pointer (px). */
export const PICK_PX = 12;
/** Invisible hit circle of a node: at least this screen radius (px). */
const HIT_PX = 9;
/** Margin around the shock dot that labels keep clear of (px). */
const SHOCK_MARGIN = 6;

/** Ring 1, ring 2, ring 3 and further. */
export const nodeColor = ringColor;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function useSize(): { ref: RefObject<HTMLDivElement | null>; width: number; height: number } {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(element);
    setSize({ width: element.clientWidth, height: element.clientHeight });
    return () => observer.disconnect();
  }, []);
  return { ref, width: size.width, height: size.height };
}

/**
 * The guided tour's ring frame on screen: a circle round the outer ring, in
 * the current zoom and pan, kept inside the graph area (a clipped frame keeps
 * round ends). At fit it is the rings plus RING_FRAME_PAD.
 */
export function ringFrameBox(
  layout: { center: { x: number; y: number }; outerRadius: number },
  view: { tx: number; ty: number },
  k: number,
  width: number,
  height: number,
): { left: number; top: number; width: number; height: number } {
  const cx = view.tx + k * layout.center.x;
  const cy = view.ty + k * layout.center.y;
  const r = k * layout.outerRadius + RING_FRAME_PAD;
  const left = Math.max(0, cx - r);
  const top = Math.max(0, cy - r);
  return { left, top, width: Math.max(0, Math.min(width, cx + r) - left), height: Math.max(0, Math.min(height, cy + r) - top) };
}

/**
 * Where the hover card goes: right of and below the node when it fits, else
 * flipped left or up, always inside the graph area.
 */
export function cardPosition(
  point: { x: number; y: number },
  card: { width: number; height: number },
  area: { width: number; height: number },
): { left: number; top: number } {
  let left = point.x + CARD_GAP;
  if (left + card.width > area.width - CARD_MARGIN) left = point.x - CARD_GAP - card.width;
  let top = point.y - 10;
  if (top + card.height > area.height - CARD_MARGIN) top = point.y + 10 - card.height;
  return {
    left: clamp(left, CARD_MARGIN, Math.max(CARD_MARGIN, area.width - card.width - CARD_MARGIN)),
    top: clamp(top, CARD_MARGIN, Math.max(CARD_MARGIN, area.height - card.height - CARD_MARGIN)),
  };
}

/**
 * The node nearest to a screen point within `maxPx`, or null. Overlapping hit
 * circles therefore never pick the wrong node.
 */
export function pickNearest<T extends { id: string; x: number; y: number }>(
  points: readonly T[],
  pointer: { x: number; y: number },
  maxPx = PICK_PX,
): T | null {
  let best: T | null = null;
  let bestDistance = maxPx;
  for (const point of points) {
    const distance = Math.hypot(point.x - pointer.x, point.y - pointer.y);
    if (distance <= bestDistance) {
      best = point;
      bestDistance = distance;
    }
  }
  return best;
}

/** One entry of the country focus list. */
export interface FocusOption extends CountryLike {
  lossLowUsd: number;
  lossHighUsd: number;
}

export interface RippleGraphProps {
  rounds: RoundReach[];
  source: RippleSource;
  /** Replay frame: 0 shows the shock and the empty rings, k adds ring k. Infinity shows every ring. */
  frame: number;
  /** What the shock's hover card shows: the cut and the direct hit. */
  shockInfo?: { cut: number; directHitUsd: number } | null;
  selectedId: string | null;
  onSelect(id: string): void;
  /** Clear the selection (click it again, click the background, or Esc). */
  onDeselect?(): void;
  /** Industries that open a detail when clicked. */
  canOpen(id: string): boolean;
  /** No pulses or drawn lines (prefers-reduced-motion, or the still final picture). */
  still: boolean;
  /** Rounds are still arriving. */
  live?: boolean;
  /** Country code to focus, or null for all countries. */
  focusCountry?: string | null;
  onFocusCountry?(country: string | null): void;
  /** Every country with a loss, largest first. */
  focusOptions?: FocusOption[];
  /** Chains added for the focused country, each from the industry up to the shock. */
  focusChains?: ReachedIndustry[][];
  /** One line under the focus list, for example when nothing can be drawn. */
  focusNote?: string | null;
  /** Industries drawn at this frame (the shock left out) and the number of rings. */
  onShownChange?(shown: number, rings: number): void;
  fullscreen?: boolean;
  onToggleFullscreen?(): void;
  /** Compare: color and size nodes by the change at one end (ring colors off, positions kept). */
  change?: ChangeInfo | null;
  /** Compare: "Showing: Fix 2 ▾", to pick the fix the change view shows. */
  changePicker?: { options: { id: string; label: string }[]; value: string; onChange(id: string): void } | null;
  /** A click on the shock (the guided tour waits for it). */
  onShockClick?(): void;
  /** The guided tour's step 1: every drawn direct buyer gets its line from the shock. */
  shockLines?: boolean;
}

interface ViewTransform {
  k: number;
  tx: number;
  ty: number;
}

const FIT: ViewTransform = { k: 1, tx: 0, ty: 0 };
/** Change view: the smallest radius of a node that changed by over USD 1M (px). */
const CHANGED_MIN_PX = 4;
/** Room around the outer ring in the tour's ring frame, for the outer nodes (px). */
const RING_FRAME_PAD = 16;
/** Labels in focus: the country's largest industries only; others show on hover. */
export const FOCUS_LABELS = 12;

/** Measures label text in the label font, with a little room for the halo. */
function makeMeasure(): (text: string) => number {
  const context = typeof document !== "undefined" ? document.createElement("canvas").getContext("2d") : null;
  if (!context) return (text) => text.length * 7;
  context.font = "12.5px Manrope, system-ui, sans-serif";
  const cache = new Map<string, number>();
  return (text) => {
    let width = cache.get(text);
    if (width === undefined) {
      width = Math.ceil(context.measureText(text).width) + 4;
      cache.set(text, width);
    }
    return width;
  };
}

function nodeSize(node: RippleNode): number {
  return node.lossLowUsd ?? node.usdLow;
}

/** The hover card of one node. */
function cardFor(node: RippleNode, sourceId: string, shockInfo: RippleGraphProps["shockInfo"]): RippleNodeCard | null {
  const [countryName, label] = node.label.includes(" · ") ? node.label.split(" · ") : [node.countryName, node.label];
  if (node.id === sourceId) {
    if (!shockInfo) return null;
    return rippleShockCard(label ?? node.label, countryName || node.country, shockInfo.cut, shockInfo.directHitUsd);
  }
  return rippleNodeCard({
    label: label ?? node.label,
    countryName: node.countryName || node.country,
    lossLowUsd: node.lossLowUsd ?? node.usdLow,
    lossHighUsd: node.lossHighUsd ?? node.usdHigh,
    lossLowPct: node.lossLowPct,
    lossHighPct: node.lossHighPct,
    links: node.ring,
    step: node.round,
    stepOrLater: node.roundOrLater,
    firstShortDay: node.firstShortDay,
    added: node.added,
    addedForCountry: node.focus,
  });
}

export function RippleGraph({
  rounds,
  source,
  frame,
  shockInfo = null,
  selectedId,
  onSelect,
  onDeselect,
  canOpen,
  still,
  live = false,
  focusCountry = null,
  onFocusCountry,
  focusOptions = [],
  focusChains,
  focusNote = null,
  onShownChange,
  fullscreen = false,
  onToggleFullscreen,
  change = null,
  changePicker = null,
  onShockClick,
  shockLines = false,
}: RippleGraphProps): JSX.Element {
  const { ref, width, height } = useSize();
  const layout = useMemo(
    () => rippleLayout(rounds, source, width, height, { live, extra: focusChains }),
    [rounds, source, width, height, live, focusChains],
  );
  const nodeById = useMemo(() => new Map(layout.nodes.map((node) => [node.id, node])), [layout.nodes]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [view, setView] = useState<ViewTransform>(FIT);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ distance: number; mid: { x: number; y: number }; view: ViewTransform } | null>(null);
  const dragging = useRef<{ x: number; y: number; view: ViewTransform } | null>(null);
  const pressed = useRef<{ x: number; y: number } | null>(null);
  const [panning, setPanning] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardSize, setCardSize] = useState({ width: 240, height: 150 });
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [blockedBoxes, setBlockedBoxes] = useState<Box[]>([]);
  const measure = useMemo(makeMeasure, []);

  // A new scenario starts fitted.
  useEffect(() => {
    setView(FIT);
    setHoveredId(null);
  }, [source.id]);

  // Esc clears the selection, unless a dialog or a field already used it.
  useEffect(() => {
    if (!selectedId || !onDeselect) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.closest("[role='dialog']") || /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName))) return;
      onDeselect();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId, onDeselect]);

  const activeId = hoveredId ?? selectedId;
  const chain = useMemo(() => chainToSource(nodeById, activeId), [nodeById, activeId]);
  const selecting = chain.size > 0 && activeId !== source.id;
  const k = view.k;
  const toScreen = (x: number, y: number): { x: number; y: number } => ({ x: x * k + view.tx, y: y * k + view.ty });

  const zoomAt = (factor: number, point: { x: number; y: number }): void => {
    setView((current) => {
      const next = clamp(current.k * factor, MIN_ZOOM, MAX_ZOOM);
      const ratio = next / current.k;
      return { k: next, tx: point.x - (point.x - current.tx) * ratio, ty: point.y - (point.y - current.ty) * ratio };
    });
  };

  const zoomFromCenter = (factor: number): void => zoomAt(factor, { x: width / 2, y: height / 2 });

  const visible = useMemo(() => nodesAtFrame(layout.nodes, frame), [layout.nodes, frame]);
  const shown = visible.length > 0 ? visible.length - (visible.some((node) => node.id === source.id) ? 1 : 0) : 0;
  useEffect(() => onShownChange?.(shown, layout.maxRing), [shown, layout.maxRing, onShownChange]);
  const visibleIds = useMemo(() => new Set(visible.map((node) => node.id)), [visible]);
  const visibleRings = Math.max(0, ...visible.map((node) => node.ring));

  const focusSet = useMemo(
    () => (focusCountry ? new Set(visible.filter((node) => node.country === focusCountry).map((node) => node.id)) : null),
    [focusCountry, visible],
  );
  // Every focused node's main route back to the shock.
  const focusChain = useMemo(() => {
    const ids = new Set<string>();
    if (!focusSet) return ids;
    for (const id of focusSet) for (const at of chainToSource(nodeById, id)) ids.add(at);
    return ids;
  }, [focusSet, nodeById]);

  // Change view: sizes by the change, and dashed routes to the three nodes that get worse the most.
  const changeRoot = useMemo(
    () => (change ? changeRoots(visible.filter((node) => node.id !== source.id).map((node) => node.id), change) : null),
    [change, visible, source.id],
  );
  const worseRoutes = useMemo(() => {
    const ids = new Set<string>();
    if (!change) return ids;
    for (const id of worstIds(visible.filter((node) => node.id !== source.id).map((node) => node.id), change)) {
      for (const at of chainToSource(nodeById, id)) ids.add(at);
    }
    return ids;
  }, [change, visible, nodeById, source.id]);

  /** Screen radius of a node: loss-based, capped by its slot; focused ones twice as large, under the ceiling. */
  const radiusOf = (node: RippleNode): number => {
    // Change view: a node that changed by over USD 1M is never smaller than CHANGED_MIN_PX, so a lone gainer shows (run B2.1, C4).
    const r = changeRoot
      ? Math.max(
          nodeScreenRadius({ lossRoot: changeRoot.get(node.id) ?? 0, slot: node.slot }, k),
          change && changeKind(deltaOf(change, node.id)) !== "same" ? CHANGED_MIN_PX : 0,
        )
      : nodeScreenRadius(node, k);
    return focusSet?.has(node.id) ? Math.min(MAX_NODE_PX, r * 2) : r;
  };

  // Screen positions of the nodes that can be picked (the shock too, for its card).
  const pickable = useMemo(
    () => visible.map((node) => ({ id: node.id, ...toScreen(node.x, node.y) })),
    // toScreen follows view, which is listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visible, view],
  );

  const pointerAt = (event: { clientX: number; clientY: number; currentTarget: Element }): { x: number; y: number } => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  // The wheel zooms around the pointer. React adds wheel listeners as passive,
  // which cannot stop the page from scrolling, so this one is added by hand.
  const svgRef = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return undefined;
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const rect = svg.getBoundingClientRect();
      const factor = Math.pow(1.0016, -event.deltaY);
      const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      setView((current) => {
        const next = clamp(current.k * factor, MIN_ZOOM, MAX_ZOOM);
        const ratio = next / current.k;
        return { k: next, tx: point.x - (point.x - current.tx) * ratio, ty: point.y - (point.y - current.ty) * ratio };
      });
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [width, height]);

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>): void => {
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 1) pressed.current = { x: event.clientX, y: event.clientY };
    else pressed.current = null;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      if (a && b) {
        gesture.current = {
          distance: Math.hypot(a.x - b.x, a.y - b.y),
          mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
          view,
        };
      }
      dragging.current = null;
      setPanning(false);
    } else if (pointers.current.size === 1) {
      dragging.current = { x: event.clientX, y: event.clientY, view };
    }
  };

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>): void => {
    if (!pointers.current.has(event.pointerId)) {
      // Plain hover: the nearest node within reach.
      const near = pickNearest(pickable, pointerAt(event));
      setHoveredId(near ? near.id : null);
      return;
    }
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const rect = event.currentTarget.getBoundingClientRect();
    if (pointers.current.size === 2 && gesture.current) {
      const [a, b] = [...pointers.current.values()];
      if (!a || !b) return;
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top };
      const start = gesture.current;
      const factor = start.distance > 0 ? distance / start.distance : 1;
      const next = clamp(start.view.k * factor, MIN_ZOOM, MAX_ZOOM);
      const ratio = next / start.view.k;
      setView({
        k: next,
        tx: mid.x - (start.mid.x - rect.left - start.view.tx) * ratio,
        ty: mid.y - (start.mid.y - rect.top - start.view.ty) * ratio,
      });
      return;
    }
    const drag = dragging.current;
    if (!drag) return;
    if (!panning && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > CLICK_SLOP) {
      setPanning(true);
      setHoveredId(null);
    }
    setView({ ...drag.view, tx: drag.view.tx + event.clientX - drag.x, ty: drag.view.ty + event.clientY - drag.y });
  };

  const endPointer = (event: ReactPointerEvent<SVGSVGElement>): void => {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) gesture.current = null;
    if (pointers.current.size === 0) {
      dragging.current = null;
      setPanning(false);
    }
  };

  const toggle = (id: string): void => {
    if (id === selectedId && onDeselect) onDeselect();
    else onSelect(id);
  };

  // A click (not a drag) opens the nearest node, or clears the selection on the background.
  const onClick = (event: ReactMouseEvent<SVGSVGElement>): void => {
    const start = pressed.current;
    pressed.current = null;
    if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > CLICK_SLOP) return;
    const near = pickNearest(pickable, pointerAt(event));
    if (near && near.id === source.id) {
      onShockClick?.();
      return;
    }
    if (near && near.id !== source.id && canOpen(near.id)) {
      toggle(near.id);
      return;
    }
    if (!near && onDeselect && selectedId) onDeselect();
  };

  // The toolbar and the overlays around the graph (counters, legend, replay
  // buttons, marked data-label-block) are parts of the picture labels must not cover.
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host) return;
    const b = host.getBoundingClientRect();
    const scope = host.parentElement ?? host;
    const elements = [toolbarRef.current, ...scope.querySelectorAll<HTMLElement>("[data-label-block]")].filter(
      (element): element is HTMLElement => element !== null,
    );
    const next = elements.map((element) => {
      const a = element.getBoundingClientRect();
      return { x: Math.round(a.left - b.left - 4), y: Math.round(a.top - b.top - 4), w: Math.round(a.width + 8), h: Math.round(a.height + 8) };
    });
    setBlockedBoxes((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
  });

  // Ring numbers at a fixed size, inner rings first; one that would touch the
  // number before it is left out.
  const ringLabels: { ring: number; text: string; x: number; y: number; box: Box }[] = [];
  for (const label of layout.ringLabels) {
    if (label.ring > visibleRings) continue;
    const point = toScreen(label.x, label.y);
    if (point.x <= 0 || point.x >= width || point.y <= 6 || point.y >= height - 6) continue;
    const text = String(label.ring);
    const w = text.length * 6.5 + 6;
    const box = { x: point.x - w / 2, y: point.y - 7, w, h: 14 };
    const last = ringLabels[ringLabels.length - 1];
    if (last && last.box.y - (box.y + box.h) < 1) continue;
    ringLabels.push({ ring: label.ring, text, x: point.x, y: point.y, box });
  }

  const shockR = screenRadius(layout.sourceR, k);
  const shockPoint = toScreen(layout.center.x, layout.center.y);

  // Labels: the selected and hovered nodes first, then (in focus) the
  // country's largest, else the largest by loss; at most MAX_LABELS. The shock
  // dot with a margin is blocked, so no label covers it.
  const nodeLabels = useMemo(() => {
    const always = new Set([selectedId, hoveredId].filter((id): id is string => id !== null && id !== source.id && visibleIds.has(id)));
    const pool = visible.filter(
      (node) =>
        node.id !== source.id &&
        (!focusSet || focusSet.has(node.id) || always.has(node.id)) &&
        // In the change view only industries that changed compete for a label.
        (!change || always.has(node.id) || changeKind(deltaOf(change, node.id)) !== "same"),
    );
    const candidates: LabelCandidate[] = pool.map((node) => {
      const point = toScreen(node.x, node.y);
      return change
        ? { id: node.id, text: changeLabel(node.label, deltaOf(change, node.id)), x: point.x, y: point.y, r: radiusOf(node), priority: Math.abs(deltaOf(change, node.id)) }
        : { id: node.id, text: node.label, x: point.x, y: point.y, r: radiusOf(node), priority: nodeSize(node) };
    });
    const base = focusSet ? Math.min(FOCUS_LABELS, focusSet.size) : labelsForZoom(k, candidates.length);
    const max = Math.max(base, always.size);
    const shockBox = { x: shockPoint.x - shockR - SHOCK_MARGIN, y: shockPoint.y - shockR - SHOCK_MARGIN, w: 2 * (shockR + SHOCK_MARGIN), h: 2 * (shockR + SHOCK_MARGIN) };
    const blocked = [shockBox, ...ringLabels.map((label) => label.box), ...blockedBoxes];
    return placeLabels(candidates, shockPoint, { max, width, height, blocked, always, measure });
    // toScreen, radiusOf, ringLabels and the shock box follow view, layout and size, which are listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, focusSet, view, width, height, blockedBoxes, selectedId, hoveredId, visibleIds, source.id, layout, measure, change, changeRoot]);

  const hoverNode = hoveredId ? (nodeById.get(hoveredId) ?? null) : null;
  const card = hoverNode
    ? change && hoverNode.id !== source.id
      ? changeCard(
          hoverNode.label,
          { baseUsd: change.byId.get(hoverNode.id)?.base ?? 0, fixUsd: change.byId.get(hoverNode.id)?.fix ?? 0 },
          change.labels,
        )
      : cardFor(hoverNode, source.id, shockInfo)
    : null;
  const cardPoint = hoverNode ? toScreen(hoverNode.x, hoverNode.y) : null;

  useLayoutEffect(() => {
    const element = cardRef.current;
    if (!element) return;
    const next = { width: element.offsetWidth, height: element.offsetHeight };
    setCardSize((current) => (current.width === next.width && current.height === next.height ? current : next));
  }, [hoveredId]);

  const cardAt = cardPoint ? cardPosition(cardPoint, cardSize, { width, height }) : null;
  // The card sits on the page (fixed), so it needs the graph's place on screen.
  const hostBox = cardAt ? ref.current?.getBoundingClientRect() : undefined;
  const host = hostBox ? { left: hostBox.left, top: hostBox.top } : null;

  // Lines: the shock to ring 1 is drawn only for the hovered or selected
  // chain and the focused country's chains (a ring-1 node already means "buys
  // straight from the shock").
  const visibleEdges = layout.edges.filter((edge) => {
    if (edge.ring > frame || !visibleIds.has(edge.to)) return false;
    if (edge.from !== source.id) return true;
    return shockLines || (selecting && chain.has(edge.to)) || focusChain.has(edge.to);
  });
  // Larger nodes first, so small ones are drawn on top.
  const drawable = visible.filter((node) => node.id !== source.id).sort((a, b) => radiusOf(b) - radiusOf(a));
  const hoverClickable = hoveredId !== null && hoveredId !== source.id && canOpen(hoveredId);

  return (
    <div ref={ref} className="ripple-graph" role="group" aria-label="The ripple, ring by ring">
      {width > 0 && height > 0 ? (
        <>
          <svg
            ref={svgRef}
            width={width}
            height={height}
            className="ripple-svg"
            style={{ display: "block", touchAction: "none", cursor: panning ? "grabbing" : hoverClickable ? "pointer" : "grab" }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endPointer}
            onPointerCancel={endPointer}
            onPointerLeave={() => setHoveredId(null)}
            onClick={onClick}
          >
            <g transform={`translate(${view.tx} ${view.ty}) scale(${k})`}>
              {layout.ringRadii.slice(1).map((radius, index) => {
                const ring = index + 1;
                const reached = ring <= visibleRings;
                return (
                  <circle
                    key={ring}
                    cx={layout.center.x}
                    cy={layout.center.y}
                    r={radius}
                    fill="none"
                    stroke={reached ? COLORS.line : COLORS.silver}
                    strokeWidth={1}
                    strokeDasharray="3 5"
                    vectorEffect="non-scaling-stroke"
                    opacity={focusSet ? 0.5 : 1}
                  />
                );
              })}

              <g>
                {visibleEdges.map((edge) => {
                  const fresh = edge.ring === frame && !still;
                  const inChain = selecting && chain.has(edge.to) && chain.has(edge.from);
                  // Tour step 1: every line from the shock to a direct buyer, thin, so ring 1 stays readable.
                  const fromShock = shockLines && !selecting && edge.from === source.id;
                  const inFocus = !inChain && (fromShock || (focusChain.has(edge.to) && focusChain.has(edge.from)));
                  const faded = (selecting && !inChain) || (focusSet !== null && !inChain && !inFocus);
                  const stroke = inChain || inFocus ? COLORS.ink : fresh ? nodeColor(edge.ring) : COLORS.line;
                  return (
                    <line
                      key={`${edge.from}->${edge.to}`}
                      x1={edge.x1}
                      y1={edge.y1}
                      x2={edge.x2}
                      y2={edge.y2}
                      className={fresh ? "ripple-edge ripple-edge-new" : "ripple-edge"}
                      stroke={stroke}
                      strokeWidth={inChain ? 2.2 : fromShock ? 0.8 : inFocus ? 1.6 : fresh ? 1.4 : 0.9}
                      strokeLinecap="round"
                      vectorEffect="non-scaling-stroke"
                      opacity={faded ? 0.08 : fromShock ? 0.35 : inChain || inFocus ? 0.9 : fresh ? 0.8 : 0.45}
                    />
                  );
                })}
              </g>

              {change ? (
                <g aria-hidden="true">
                  {layout.edges
                    .filter((edge) => worseRoutes.has(edge.to) && worseRoutes.has(edge.from) && visibleIds.has(edge.to))
                    .map((edge) => (
                      <line
                        key={`worse-${edge.from}->${edge.to}`}
                        x1={edge.x1}
                        y1={edge.y1}
                        x2={edge.x2}
                        y2={edge.y2}
                        stroke={CHANGE_COLORS.worse}
                        strokeWidth={1.6}
                        strokeDasharray="4 3"
                        vectorEffect="non-scaling-stroke"
                        opacity={0.9}
                      />
                    ))}
                </g>
              ) : null}

              <g>
                {drawable.map((node) => (
                  <NodeMark
                    key={node.id}
                    node={node}
                    zoom={k}
                    screenR={radiusOf(node)}
                    pulse={!still && node.ring === frame}
                    focused={focusSet?.has(node.id) === true}
                    faded={
                      (selecting && !chain.has(node.id)) ||
                      (focusSet !== null && !focusSet.has(node.id) && !focusChain.has(node.id) && !(selecting && chain.has(node.id)))
                    }
                    selected={node.id === selectedId}
                    clickable={canOpen(node.id)}
                    onSelect={toggle}
                    color={change ? CHANGE_COLORS[changeKind(deltaOf(change, node.id))] : undefined}
                    dim={change !== null && changeKind(deltaOf(change, node.id)) === "same"}
                  />
                ))}
                <circle
                  cx={layout.center.x}
                  cy={layout.center.y}
                  r={shockR / k}
                  fill={COLORS.ink}
                  stroke={COLORS.paper}
                  strokeWidth={1.5}
                  vectorEffect="non-scaling-stroke"
                  aria-label={`${source.label}: ${RIPPLE_TEXT.shockCardNote.toLowerCase()}`}
                  role="img"
                  data-tour="shock"
                />
              </g>
            </g>

            {/* Ring numbers along the vertical axis, at a fixed size. */}
            <g pointerEvents="none" aria-hidden="true">
              {ringLabels.map((label) => (
                <text
                  key={label.ring}
                  x={label.x}
                  y={label.y}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  className="ripple-ring-label"
                  fill={COLORS.graphite}
                  stroke={COLORS.paper}
                  strokeWidth={3}
                  paintOrder="stroke"
                >
                  {label.text}
                </text>
              ))}
            </g>

            {/* Labels stay at a readable size and follow the zoomed positions. */}
            <g pointerEvents="none">
              {nodeLabels.map((label) => (
                <text
                  key={label.id}
                  x={label.x}
                  y={label.y}
                  textAnchor={label.anchor}
                  dominantBaseline="middle"
                  className={label.id === selectedId ? "ripple-label ripple-label-selected" : "ripple-label"}
                  fill={label.id === selectedId || label.id === hoveredId ? COLORS.ink : COLORS.graphite}
                  stroke={COLORS.paper}
                  strokeWidth={3}
                  paintOrder="stroke"
                >
                  {label.text}
                </text>
              ))}
            </g>
          </svg>

          <div ref={toolbarRef} className="ripple-toolbar" role="toolbar" aria-label="Graph controls">
            <div className="ripple-zoom">
              <button type="button" onClick={() => zoomFromCenter(1.3)} aria-label={RIPPLE_TEXT.zoomIn} title={RIPPLE_TEXT.zoomIn}>
                +
              </button>
              <button type="button" onClick={() => zoomFromCenter(1 / 1.3)} aria-label={RIPPLE_TEXT.zoomOut} title={RIPPLE_TEXT.zoomOut}>
                {"−"}
              </button>
              <button type="button" onClick={() => setView(FIT)} aria-label={RIPPLE_TEXT.fit} title={RIPPLE_TEXT.fit}>
                Fit
              </button>
              {onToggleFullscreen ? (
                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  aria-label={fullscreen ? RIPPLE_TEXT.exitFullscreen : RIPPLE_TEXT.fullscreen}
                  title={fullscreen ? RIPPLE_TEXT.exitFullscreen : RIPPLE_TEXT.fullscreen}
                >
                  {fullscreen ? "✕" : "⛶"}
                </button>
              ) : null}
            </div>
            {changePicker && changePicker.options.length > 0 ? (
              <label className="ripple-focus ripple-change-picker">
                <span>{FIX_TEXT.showing}</span>
                <select aria-label={FIX_TEXT.showing} value={changePicker.value} onChange={(event) => changePicker.onChange(event.target.value)}>
                  {changePicker.options.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {focusOptions.length > 0 && onFocusCountry && !change ? (
              <div className="ripple-focus">
                <label>
                  <span className="visually-hidden">{RIPPLE_TEXT.focusCountry}</span>
                  <select
                    aria-label={RIPPLE_TEXT.focusCountry}
                    value={focusCountry ?? ""}
                    onChange={(event) => onFocusCountry(event.target.value || null)}
                  >
                    <option value="">{RIPPLE_TEXT.allCountries}</option>
                    <CountryOptions
                      list={focusOptions}
                      compare={(a, b) => b.lossLowUsd - a.lossLowUsd || b.lossHighUsd - a.lossHighUsd || a.name.localeCompare(b.name)}
                      label={(entry) => focusOptionText(entry.name, entry.lossLowUsd, entry.lossHighUsd)}
                    />
                  </select>
                </label>
                {focusNote ? <div className="ripple-focus-note">{focusNote}</div> : null}
              </div>
            ) : null}
          </div>

          {/* The ring frame: the area the guided tour lights on the graph. It follows wheel zoom and pan (run B3, F6). */}
          {layout.outerRadius > 0 ? <div className="ripple-ring-frame" data-tour="rings" aria-hidden="true" style={ringFrameBox(layout, view, k, width, height)} /> : null}

          {/* The hover card is drawn on the page, above the guided tour's dim and callout. */}
          {card && cardAt && host ? createPortal(
            <div ref={cardRef} className="ripple-card" style={{ left: host.left + cardAt.left, top: host.top + cardAt.top }}>
              <div className="ripple-card-title">{card.title}</div>
              {card.subtitle ? <div className="ripple-card-subtitle">{card.subtitle}</div> : null}
              <dl>
                {card.rows.map((row) => (
                  <div key={row.label}>
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                ))}
              </dl>
              {card.note ? <div className="ripple-card-note">{card.note}</div> : null}
            </div>,
            document.body,
          ) : null}
        </>
      ) : null}
    </div>
  );
}

interface NodeMarkProps {
  node: RippleNode;
  zoom: number;
  /** Radius on screen (px). */
  screenR: number;
  pulse: boolean;
  focused: boolean;
  faded: boolean;
  selected: boolean;
  clickable: boolean;
  onSelect(id: string): void;
  /** Change view: the node's color by its change; ring color otherwise. */
  color?: string;
  /** Change view: about the same, drawn faded. */
  dim?: boolean;
}

/**
 * One node. Hover and click are picked by the graph (nearest node within
 * PICK_PX); the invisible hit circle gives the pointer room around a small
 * mark. The aria-label carries what the hover card says, for screen readers;
 * there is no SVG title, so the browser shows no tooltip over the card.
 */
function NodeMark({ node, zoom, screenR, pulse, focused, faded, selected, clickable, onSelect, color: changeColor, dim = false }: NodeMarkProps): JSX.Element {
  const label = rippleNodeTitle(node.label, node.lossLowUsd ?? node.usdLow, node.ring, node.round, node.ring > 1 ? node.viaLabel : null);
  // Marks keep their screen size: radius divided by the zoom.
  const r = screenR / zoom;
  const color = changeColor ?? nodeColor(node.ring);
  return (
    <g
      className="ripple-node"
      data-id={node.id}
      data-parent={node.parent ?? ""}
      role={clickable ? "button" : "img"}
      tabIndex={clickable ? 0 : undefined}
      aria-label={label}
      aria-pressed={clickable ? selected : undefined}
      onKeyDown={(event) => {
        if (clickable && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          onSelect(node.id);
        }
      }}
      style={{ outline: "none" }}
      opacity={faded ? 0.15 : dim ? 0.45 : 1}
    >
      {pulse ? (
        <circle cx={node.x} cy={node.y} r={r + 2 / zoom} className="ripple-pulse" fill="none" stroke={color} vectorEffect="non-scaling-stroke" />
      ) : null}
      {selected ? (
        <circle cx={node.x} cy={node.y} r={r + 4 / zoom} fill="none" stroke={COLORS.ink} strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
      ) : null}
      <circle
        cx={node.x}
        cy={node.y}
        r={r}
        fill={color}
        stroke={focused ? COLORS.ink : COLORS.paper}
        strokeWidth={focused ? 1.5 : 1}
        strokeDasharray={node.added && !focused ? "2 2" : undefined}
        vectorEffect="non-scaling-stroke"
      />
      <circle className="ripple-hit" cx={node.x} cy={node.y} r={Math.max(screenR, HIT_PX) / zoom} fill="transparent" />
    </g>
  );
}

/** The loss text of one node: its range, or one value when the ends are equal. */
export function nodeLossText(node: RippleNode): string {
  return node.usdHigh > node.usdLow ? formatUsdRange(node.usdLow, node.usdHigh) : formatUsd(node.usdLow);
}
