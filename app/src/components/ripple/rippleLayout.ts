// Layout of the ripple graph: a radial tree. The shocked industry sits in the
// center. An industry's ring is its main supplier's ring plus one, so the ring
// counts supplier links from the shock along the main route and every line
// spans exactly one ring. Playback is by ring: frame k adds every industry on
// ring k. When the loss arrives (its step) stays on the node for the hover
// card. Each industry sits inside the angular wedge of its main
// supplier; a wedge is as wide as the loss carried by the branch under it, so
// two sibling wedges never overlap. Pure and deterministic.
import type { ReachedIndustry, RoundReach } from "@ripple/shared";
import { splitIndustryId } from "@ripple/shared";

/** Part of each wedge split equally among siblings; the rest follows the loss below each. */
const EQUAL_WEDGE_SHARE = 0.35;

const TAU = Math.PI * 2;
/** Line box of one label (12.5 px text with its halo). */
export const LABEL_HEIGHT = 17;
const CHAR_WIDTH = 6.4;
/** Keep the whole circle inside the box, with a little room for labels. */
const EDGE_MARGIN = 26;
/** Screen radius of a node: never under the floor, never over the ceiling (px). */
export const MIN_NODE_PX = 2;
export const MAX_NODE_PX = 12;
/** A node may fill this share of its slot on the ring, measured on screen. */
const SLOT_SHARE = 0.45;
/** Pixels added on top of the zoom floor for the largest loss (square-root scale). */
const LOSS_PX = 7;
/** At most this many node labels on screen, at any zoom. */
export const MAX_LABELS = 20;

export interface RippleSource {
  id: string;
  label: string;
}

export interface RippleNode {
  id: string;
  /** "Aland · parts". */
  label: string;
  country: string;
  countryName: string;
  /** Step it was first hit (time order); 0 for the shocked industry. */
  round: number;
  /** True when only "this step or later" is known (an added industry with no early loss). */
  roundOrLater: boolean;
  /** Supplier links from the shock along the main route: its main supplier's ring plus one. Also its replay frame. */
  ring: number;
  /** Low-end USD over every round that listed it. */
  usdLow: number;
  /** High-end USD over every round that listed it. */
  usdHigh: number;
  /** Total loss over every step, low and high, USD (from the scenario file). */
  lossLowUsd: number | null;
  lossHighUsd: number | null;
  /** Total loss as a share of the industry's output during the shock. */
  lossLowPct: number | null;
  lossHighPct: number | null;
  /** First short day, when the file has it. */
  firstShortDay: number | null;
  /** Low-end USD per round that listed it. */
  byRound: Map<number, number>;
  /** Main supplier: the industry it was first reached through (the shocked industry at step 1). */
  via: string;
  viaLabel: string;
  /** True when the server added this node to complete the chain. */
  added: boolean;
  /** True when it was added because its country is focused. */
  focus: boolean;
  /** Parent in the drawn tree; null for the shocked industry. */
  parent: string | null;
  /** Loss carried by this node and every branch under it. */
  weight: number;
  x: number;
  y: number;
  /** Screen radius at 100% zoom (px). */
  r: number;
  /** Square root of the node's loss over the largest drawn loss, 0 to 1. */
  lossRoot: number;
  /** Room per node on its ring (layout px): ring length over nodes on the ring. */
  slot: number;
  angle: number;
  /** Angular wedge this node's branch owns inside its parent. */
  startAngle: number;
  endAngle: number;
}

export interface RippleEdge {
  from: string;
  to: string;
  /** Ring of the child: the replay frame at which the line appears. */
  ring: number;
  usd: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface RippleLabel {
  id: string;
  text: string;
  x: number;
  y: number;
  anchor: "start" | "end";
}

/** The small number on each ring, along the vertical axis above the center. */
export interface RippleRingLabel {
  ring: number;
  x: number;
  y: number;
}

export interface RippleLayout {
  center: { x: number; y: number };
  sourceR: number;
  /** Radius of ring 0..maxRing (index 0 is the center). */
  ringRadii: number[];
  /** The outer ring radius; circles are centered on `center`. */
  outerRadius: number;
  /** Outermost ring drawn, also the number of replay frames after frame 0. */
  maxRing: number;
  nodes: RippleNode[];
  edges: RippleEdge[];
  ringLabels: RippleRingLabel[];
}

function emptyNode(id: string, label: string, countryName: string): RippleNode {
  return {
    id,
    label,
    country: splitIndustryId(id).country,
    countryName,
    round: 0,
    roundOrLater: false,
    ring: 0,
    usdLow: 0,
    usdHigh: 0,
    lossLowUsd: null,
    lossHighUsd: null,
    lossLowPct: null,
    lossHighPct: null,
    firstShortDay: null,
    byRound: new Map(),
    via: "",
    viaLabel: "",
    added: false,
    focus: false,
    parent: null,
    weight: 0,
    x: 0,
    y: 0,
    r: 0,
    lossRoot: 0,
    slot: 0,
    angle: 0,
    startAngle: 0,
    endAngle: 0,
  };
}

/**
 * The step an industry was first hit. The file's per-step USD is exact for
 * steps 1 to 3 (4 means "step 4 or later"); otherwise the first round that
 * listed it.
 */
function firstStep(x: ReachedIndustry, listedRound: number): { round: number; orLater: boolean } {
  if (x.firstStep === undefined) return { round: listedRound, orLater: false };
  if (x.firstStep < 4) return { round: x.firstStep, orLater: false };
  // A stored node is listed in the round it first adds loss, so its round is exact;
  // an added node may sit in an earlier round than it was really hit.
  return { round: Math.max(4, listedRound), orLater: x.added === true };
}

function nodeLabel(x: ReachedIndustry): string {
  return x.countryName ? `${x.countryName} · ${x.name}` : x.name;
}

/** Collect one node per industry from the rounds, at its first round, then the focus additions. */
function collectNodes(
  rounds: RoundReach[],
  source: RippleSource,
  chains: readonly (readonly ReachedIndustry[])[],
): Map<string, RippleNode> {
  const names = new Map<string, string>();
  const nodes = new Map<string, RippleNode>();
  const root = emptyNode(source.id, source.label, source.label.split(" · ")[0] ?? "");
  root.weight = 1;
  root.startAngle = -Math.PI / 2;
  root.endAngle = -Math.PI / 2 + TAU;
  nodes.set(root.id, root);
  const merge = (x: ReachedIndustry, listedRound: number, focus: boolean): void => {
    if (x.id === source.id) return;
    const label = nodeLabel(x);
    names.set(x.id, label);
    let node = nodes.get(x.id);
    if (!node) {
      node = emptyNode(x.id, label, x.countryName);
      const step = firstStep(x, listedRound);
      node.round = step.round;
      node.roundOrLater = step.orLater;
      node.usdHigh = x.usdHigh;
      node.via = x.via;
      node.added = x.added === true;
      node.focus = focus;
      nodes.set(x.id, node);
    } else if (focus) {
      return;
    } else {
      node.usdHigh += x.usdHigh;
      if (x.added) node.added = true;
    }
    if (node.lossLowUsd === null && x.lossLowUsd !== undefined) {
      node.lossLowUsd = x.lossLowUsd;
      node.lossHighUsd = x.lossHighUsd ?? null;
      node.lossLowPct = x.lossLowPct ?? null;
      node.lossHighPct = x.lossHighPct ?? null;
    }
    if (node.firstShortDay === null && x.firstShortDay !== undefined) node.firstShortDay = x.firstShortDay;
    node.usdLow += x.usdLow;
    node.byRound.set(listedRound, (node.byRound.get(listedRound) ?? 0) + x.usdLow);
  };
  for (const round of rounds) for (const x of round.reached) merge(x, round.n, false);
  const lastRound = Math.max(1, ...rounds.map((round) => round.n));
  // A focus chain runs from the industry up to the shock; it stops at the
  // first industry already in the picture, which it joins.
  for (const chain of chains) {
    for (const x of chain) {
      if (nodes.has(x.id)) break;
      merge(x, lastRound, true);
    }
  }
  for (const node of nodes.values()) node.viaLabel = names.get(node.via) ?? node.via;
  return nodes;
}

function intersects(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Width of one label text at the base font size. */
export function labelWidth(text: string, scale = 1): number {
  return text.length * CHAR_WIDTH * scale;
}

/** A node as the label placer sees it: screen position and radius. */
export interface LabelCandidate {
  id: string;
  text: string;
  x: number;
  y: number;
  r: number;
  /** Larger first. */
  priority: number;
}

export interface LabelOptions {
  /** At most this many labels, largest first. */
  max: number;
  width: number;
  height: number;
  /** Boxes labels may not cover (toolbar, ring numbers). */
  blocked?: Box[];
  /** Ids that always get a label when there is room (the selected node). */
  always?: ReadonlySet<string>;
  /** Text width in px; the browser measures the real font, tests use the estimate. */
  measure?: (text: string) => number;
}

/** The screen box a placed label covers. */
export function labelBox(label: RippleLabel, measure: (text: string) => number = labelWidth): Box {
  const w = measure(label.text);
  return { x: label.anchor === "start" ? label.x : label.x - w, y: label.y - LABEL_HEIGHT / 2, w, h: LABEL_HEIGHT };
}

/**
 * Place labels in screen space, from the center of the view out, without overlap: a label goes
 * on the outer side of its node and steps up or down until it clears every
 * placed box, every blocked box and the edges; one that cannot fit is dropped
 * rather than drawn over another. Works the same at any zoom.
 */
/** Angle sectors around the center of the view that take turns for labels. */
export const LABEL_SECTORS = 8;

/**
 * The order in which nodes ask for a label (run B2.1, L): the always ids
 * first, then round-robin over 8 angle sectors around the center of the
 * current view; inside a sector, nearest to that center first in bands one
 * label high, size breaking ties. Ring 1 is one band, so ranking by distance
 * alone let the largest losses at the bottom of the arc win every label.
 */
export function rankLabelCandidates(
  candidates: LabelCandidate[],
  viewCenter: { x: number; y: number },
  always: ReadonlySet<string> = new Set(),
): LabelCandidate[] {
  const band = (node: LabelCandidate) => Math.floor(Math.hypot(node.x - viewCenter.x, node.y - viewCenter.y) / LABEL_HEIGHT);
  const sector = (node: LabelCandidate) => {
    const angle = Math.atan2(node.y - viewCenter.y, node.x - viewCenter.x) + Math.PI;
    return Math.min(LABEL_SECTORS - 1, Math.floor((angle / (2 * Math.PI)) * LABEL_SECTORS));
  };
  const byRank = (a: LabelCandidate, b: LabelCandidate) => band(a) - band(b) || b.priority - a.priority || a.id.localeCompare(b.id);
  const first = candidates.filter((node) => always.has(node.id)).sort(byRank);
  const queues: LabelCandidate[][] = Array.from({ length: LABEL_SECTORS }, () => []);
  for (const node of candidates) if (!always.has(node.id)) queues[sector(node)]!.push(node);
  for (const queue of queues) queue.sort(byRank);
  const out = [...first];
  for (let index = 0; out.length < candidates.length; index += 1) {
    for (const queue of queues) {
      const node = queue[index];
      if (node) out.push(node);
    }
  }
  return out;
}

export function placeLabels(candidates: LabelCandidate[], center: { x: number; y: number }, options: LabelOptions): RippleLabel[] {
  const always = options.always ?? new Set<string>();
  // Only nodes on screen compete. The always ids come first and count toward
  // the maximum, so it is a hard cap; a label that cannot fit gives its place
  // to the next node down the list (up to three tries per label).
  const max = Math.max(0, options.max, always.size);
  const chosen = rankLabelCandidates(
    candidates.filter((node) => node.x >= 0 && node.x <= options.width && node.y >= 0 && node.y <= options.height),
    { x: options.width / 2, y: options.height / 2 },
    always,
  ).slice(0, max * 3);
  const placed: Box[] = [...(options.blocked ?? [])];
  const labels: RippleLabel[] = [];
  const lh = LABEL_HEIGHT;
  const measure = options.measure ?? labelWidth;
  for (const node of chosen) {
    if (labels.length >= max) break;
    const right = node.x >= center.x;
    const tw = measure(node.text);
    const gap = node.r + 4;
    let found: RippleLabel | null = null;
    for (const side of right ? [true, false] : [false, true]) {
      const x = side ? node.x + gap : node.x - gap;
      const bx = side ? x : x - tw;
      if (bx < 2 || bx + tw > options.width - 2) continue;
      for (const dy of [0, -lh, lh, -2 * lh, 2 * lh]) {
        const y = node.y + dy;
        const box = { x: bx, y: y - lh / 2, w: tw, h: lh };
        if (box.y < 2 || box.y + box.h > options.height - 2) continue;
        if (placed.some((other) => intersects(other, box))) continue;
        placed.push(box);
        found = { id: node.id, text: node.text, x, y, anchor: side ? "start" : "end" };
        break;
      }
      if (found) break;
    }
    if (found) labels.push(found);
  }
  return labels;
}

/** How many labels to show at a zoom level: 8 at 100%, more as it grows, never over MAX_LABELS. */
export function labelsForZoom(zoom: number, total: number): number {
  if (total <= 0) return 0;
  if (zoom < 0.9) return Math.min(total, 4);
  return Math.min(total, MAX_LABELS, Math.round(8 + Math.max(0, zoom - 1) * 24));
}

/** On-screen radius of the shock: constant when zoomed in, shrinking when zoomed out. */
export function screenRadius(r: number, zoom: number): number {
  return Math.max(1.5, r * Math.min(1, zoom));
}

/** The smallest node radius at a zoom: 2 px at 100%, 5 px from 600% (px). */
export function zoomFloorPx(zoom: number): number {
  return Math.min(5, 2 + 0.6 * (zoom - 1));
}

/**
 * On-screen radius of a node, all in screen pixels: the zoom floor plus up to
 * 7 px by loss (square root of its share of the largest loss), capped at 45%
 * of its slot on the ring as seen on screen (never under 2 px), and at most
 * MAX_NODE_PX. Every node grows when zooming in, small ones too.
 */
export function nodeScreenRadius(node: Pick<RippleNode, "lossRoot" | "slot">, zoom: number): number {
  const slotCap = Math.max(MIN_NODE_PX, SLOT_SHARE * node.slot * zoom);
  const byLoss = zoomFloorPx(zoom) + LOSS_PX * node.lossRoot;
  return Math.min(MAX_NODE_PX, slotCap, byLoss);
}

/**
 * Ring radii, index 0 the center: square-root spacing, so the busy inner
 * rings get the most room. Spacing by node count was tried in run B1.6 and
 * not kept.
 */
export function ringRadii(maxRing: number, sourceR: number, outerRadius: number): number[] {
  const radii = [0];
  for (let ring = 1; ring <= maxRing; ring++) radii.push(sourceR + (outerRadius - sourceR) * Math.sqrt(ring / maxRing));
  return radii;
}

/**
 * Lay out the radial tree inside a width by height box.
 * `extra`: chains added for a focused country, each from the industry up to the shock.
 */
export function rippleLayout(
  rounds: RoundReach[],
  source: RippleSource,
  width: number,
  height: number,
  options: { live?: boolean; extra?: readonly (readonly ReachedIndustry[])[] } = {},
): RippleLayout {
  const w = Math.max(width, 1);
  const h = Math.max(height, 1);
  const center = { x: w / 2, y: h / 2 };
  const scale = Math.min(1.4, Math.max(0.7, Math.min(w, h) / 720));
  const sourceR = 11 * scale;
  const empty: RippleLayout = {
    center,
    sourceR,
    ringRadii: [0],
    outerRadius: 0,
    maxRing: 0,
    nodes: [],
    edges: [],
    ringLabels: [],
  };
  if (rounds.length === 0 || !source.id) return empty;

  const nodesById = collectNodes(rounds, source, options.extra ?? []);
  const root = nodesById.get(source.id);
  if (!root) return empty;

  // The tree follows each industry's main supplier (via) from the shock
  // outward. A node is drawn only when its chain reaches the shock: no
  // orphans, no line with a missing end, and no loops.
  const byVia = new Map<string, RippleNode[]>();
  for (const node of nodesById.values()) {
    if (node.id === root.id) continue;
    const list = byVia.get(node.via) ?? [];
    list.push(node);
    byVia.set(node.via, list);
  }
  const childrenOf = new Map<string, RippleNode[]>();
  const drawn: RippleNode[] = [root];
  const queue: RippleNode[] = [root];
  for (let head = 0; head < queue.length; head++) {
    const parent = queue[head] as RippleNode;
    const children = (byVia.get(parent.id) ?? []).filter((node) => node.parent === null && node.id !== root.id);
    for (const node of children) {
      node.parent = parent.id;
      node.ring = parent.ring + 1;
      drawn.push(node);
      queue.push(node);
    }
    if (children.length > 0) childrenOf.set(parent.id, children);
  }

  const maxRing = Math.max(0, ...drawn.map((node) => node.ring));
  if (maxRing === 0) return { ...empty, nodes: [root] };

  const countOnRing = new Map<number, number>();
  for (const node of drawn) countOnRing.set(node.ring, (countOnRing.get(node.ring) ?? 0) + 1);
  const outerRadius = Math.max(sourceR + 24, Math.min(w, h) / 2 - EDGE_MARGIN * scale);
  const radii = ringRadii(maxRing, sourceR, outerRadius);

  // Subtree weight, from the leaves up.
  const deepestFirst = drawn.filter((node) => node.id !== root.id).sort((a, b) => b.ring - a.ring || a.id.localeCompare(b.id));
  for (const node of deepestFirst) node.weight = Math.max(node.usdLow, 1);
  for (const node of deepestFirst) {
    const parent = node.parent ? nodesById.get(node.parent) : undefined;
    if (parent && parent.id !== root.id) parent.weight += node.weight;
  }
  for (const list of childrenOf.values()) list.sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id));

  // Assign each branch a wedge inside its parent's, widest branch first.
  const allocate = (node: RippleNode): void => {
    const children = childrenOf.get(node.id) ?? [];
    if (children.length === 0) return;
    const total = children.reduce((sum, child) => sum + child.weight, 0);
    let cursor = node.startAngle;
    const span = node.endAngle - node.startAngle;
    for (const child of children) {
      // Mostly by loss, with a share of equal room so many small siblings on a
      // busy ring do not pile up in a sliver.
      const byLoss = total > 0 ? child.weight / total : 1 / children.length;
      const fraction = (1 - EQUAL_WEDGE_SHARE) * byLoss + EQUAL_WEDGE_SHARE / children.length;
      child.startAngle = cursor;
      child.endAngle = cursor + span * fraction;
      cursor = child.endAngle;
      allocate(child);
    }
  };
  allocate(root);

  // Node size by total loss, as a square root of the largest drawn loss; the
  // screen radius (zoom floor, loss and slot cap) is set in nodeScreenRadius.
  const size = (node: RippleNode): number => node.lossLowUsd ?? node.usdLow;
  const maxUsd = drawn.reduce((max, node) => (node.id === root.id ? max : Math.max(max, size(node))), 0);
  for (const node of drawn) {
    if (node.id === root.id) continue;
    const radius = radii[node.ring] ?? outerRadius;
    node.slot = (TAU * radius) / Math.max(1, countOnRing.get(node.ring) ?? 1);
    node.lossRoot = maxUsd > 0 ? Math.sqrt(size(node) / maxUsd) : 0;
    node.r = nodeScreenRadius(node, 1);
    node.angle = node.startAngle + (node.endAngle - node.startAngle) / 2;
    node.x = center.x + Math.cos(node.angle) * radius;
    node.y = center.y + Math.sin(node.angle) * radius;
  }
  root.x = center.x;
  root.y = center.y;
  root.r = sourceR;

  const edges: RippleEdge[] = [];
  for (const node of drawn) {
    if (!node.parent) continue;
    const parent = nodesById.get(node.parent);
    if (!parent) continue;
    edges.push({ from: parent.id, to: node.id, ring: node.ring, usd: node.usdLow, x1: parent.x, y1: parent.y, x2: node.x, y2: node.y });
  }

  const ringLabels: RippleRingLabel[] = radii.slice(1).map((radius, index) => ({
    ring: index + 1,
    x: center.x,
    y: center.y - radius,
  }));

  return { center, sourceR, ringRadii: radii, outerRadius, maxRing, nodes: drawn, edges, ringLabels };
}

/** One helper for tests: does a node's via chain reach the shock? */
export function chainReachesSource(nodes: Map<string, RippleNode>, id: string, sourceId: string): boolean {
  const seen = new Set<string>();
  let at = nodes.get(id);
  while (at && !seen.has(at.id)) {
    if (at.via === sourceId || at.id === sourceId) return true;
    seen.add(at.id);
    at = nodes.get(at.via);
  }
  return false;
}
