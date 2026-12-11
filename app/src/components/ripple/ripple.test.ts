import { describe, expect, it } from "vitest";
import type { ReachedIndustry, RoundReach } from "@ripple/shared";
import {
  MAX_LABELS,
  MAX_NODE_PX,
  MIN_NODE_PX,
  chainReachesSource,
  labelBox,
  labelsForZoom,
  nodeScreenRadius,
  placeLabels,
  rankLabelCandidates,
  zoomFloorPx,
  rippleLayout,
  type Box,
  type LabelCandidate,
} from "./rippleLayout";
import { PICK_PX, RING_COLORS, cardPosition, pickNearest } from "./RippleGraph";
import { RING_FRAME_MS, chainToSource, nextFrame, nodesAtFrame, runSoFar } from "./playback";

const SRC = "AAA_X";

function hit(id: string, usdLow: number, via: string, countryName = "Aland"): ReachedIndustry {
  return { id, name: id, countryName, usdLow, usdHigh: usdLow * 2, via, lossLowUsd: usdLow, lossHighUsd: usdLow * 2, lossLowPct: 0.1, lossHighPct: 0.2, firstShortDay: 7 };
}

function round(n: number, reached: ReachedIndustry[], reachedCount = reached.length): RoundReach {
  return {
    n,
    reachedCount,
    addedLowUsd: reached.reduce((sum, x) => sum + x.usdLow, 0),
    industriesHit: n * 10,
    lowSoFarUsd: n * 1e9,
    untracedLowUsd: 0,
    reached,
  };
}

const rounds: RoundReach[] = [
  round(1, [hit("BBB_X", 5e9, SRC, "Borduria"), hit("CCC_X", 1e9, SRC, "Cavor"), hit("DDD_X", 8e8, SRC, "Deltora")]),
  round(2, [hit("BBB_Y", 9e8, "BBB_X", "Borduria"), hit("CCC_Y", 2e9, "DDD_X", "Cavor"), hit("EEE_Y", 3e8, "BBB_X", "Elmar")]),
  round(3, [hit("BBB_Z", 3e8, "BBB_Y", "Borduria"), hit("CCC_Z", 1e8, "CCC_Y", "Cavor"), hit("FFF_Z", 5e7, "BBB_Y", "Flandar")]),
  // An echo: first hit at step 4 through a ring-1 industry, so it sits on ring 2.
  round(4, [hit("GGG_W", 4e7, "BBB_X", "Gondal")]),
];

/** Proper crossing of two segments, ignoring a shared endpoint. */
function crosses(
  a: { x1: number; y1: number; x2: number; y2: number },
  b: { x1: number; y1: number; x2: number; y2: number },
): boolean {
  const orient = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number => {
    const value = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    return Math.abs(value) < 1e-9 ? 0 : Math.sign(value);
  };
  const o1 = orient(a.x1, a.y1, a.x2, a.y2, b.x1, b.y1);
  const o2 = orient(a.x1, a.y1, a.x2, a.y2, b.x2, b.y2);
  const o3 = orient(b.x1, b.y1, b.x2, b.y2, a.x1, a.y1);
  const o4 = orient(b.x1, b.y1, b.x2, b.y2, a.x2, a.y2);
  return o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0 && o1 !== o2 && o3 !== o4;
}

function overlaps(p: Box, q: Box): boolean {
  return p.x < q.x + q.w && p.x + p.w > q.x && p.y < q.y + q.h && p.y + p.h > q.y;
}

describe("radial tree layout", () => {
  const source = { id: SRC, label: "Aland \u00b7 electronics" };
  const layout = rippleLayout(rounds, source, 900, 700);
  const byId = new Map(layout.nodes.map((node) => [node.id, node]));

  it("is deterministic", () => {
    const again = rippleLayout(rounds, source, 900, 700);
    expect(again.nodes.map((n) => [n.id, n.x, n.y, n.angle])).toEqual(layout.nodes.map((n) => [n.id, n.x, n.y, n.angle]));
    expect(again.edges).toEqual(layout.edges);
  });

  it("puts each node one ring outside its main supplier, so every line spans one ring", () => {
    expect(layout.maxRing).toBe(3);
    expect(layout.ringRadii.length).toBe(4);
    for (let k = 2; k < layout.ringRadii.length; k++) expect(layout.ringRadii[k]!).toBeGreaterThan(layout.ringRadii[k - 1]!);
    expect(layout.outerRadius).toBeGreaterThan(250);
    for (const node of layout.nodes) {
      if (node.id === SRC) continue;
      const parent = byId.get(node.parent!)!;
      expect(node.ring).toBe(parent.ring + 1);
      const distance = Math.hypot(node.x - layout.center.x, node.y - layout.center.y);
      expect(distance).toBeCloseTo(layout.ringRadii[node.ring]!, 6);
    }
    for (const edge of layout.edges) {
      const from = byId.get(edge.from)!;
      const to = byId.get(edge.to)!;
      expect(to.ring - from.ring, `${edge.from}->${edge.to}`).toBe(1);
    }
  });

  it("plays by ring: a late echo appears with its ring and keeps its step for the card", () => {
    const echo = byId.get("GGG_W")!;
    expect(echo.ring).toBe(2);
    expect(echo.round).toBe(4);
    // Frame 2 shows rings 1 and 2, so the echo (step 4) appears there.
    expect(nodesAtFrame(layout.nodes, 2).map((node) => node.id)).toContain("GGG_W");
    expect(nodesAtFrame(layout.nodes, 1).map((node) => node.id)).not.toContain("GGG_W");
    // Every line appears with its child's ring, after its main supplier.
    for (const edge of layout.edges) expect(edge.ring).toBe(byId.get(edge.to)!.ring);
    const line = layout.edges.find((edge) => edge.to === "GGG_W");
    expect(line?.from).toBe("BBB_X");
    expect(line?.ring).toBe(2);
  });

  it("takes the first step hit from the file and marks an added node with only a lower bound", () => {
    const withSteps = rippleLayout(
      [
        round(1, [{ ...hit("BBB_X", 1e9, SRC), firstStep: 1 }]),
        round(3, [{ ...hit("BBB_Y", 5e8, "BBB_X"), firstStep: 2 }, { ...hit("BBB_Z", 1e8, "BBB_X"), firstStep: 4, added: true }]),
      ],
      source,
      900,
      700,
    );
    const nodes = new Map(withSteps.nodes.map((node) => [node.id, node]));
    expect(nodes.get("BBB_Y")?.round).toBe(2);
    expect(nodes.get("BBB_Y")?.roundOrLater).toBe(false);
    expect(nodes.get("BBB_Z")?.round).toBe(4);
    expect(nodes.get("BBB_Z")?.roundOrLater).toBe(true);
  });

  it("keeps every node inside its parent's wedge, wider for more loss", () => {
    for (const node of layout.nodes) {
      if (!node.parent) continue;
      const parent = byId.get(node.parent)!;
      expect(node.startAngle).toBeGreaterThanOrEqual(parent.startAngle - 1e-9);
      expect(node.endAngle).toBeLessThanOrEqual(parent.endAngle + 1e-9);
      expect(node.angle).toBeGreaterThanOrEqual(node.startAngle - 1e-9);
      expect(node.angle).toBeLessThanOrEqual(node.endAngle + 1e-9);
    }
    const siblings = layout.nodes.filter((node) => node.parent === "BBB_X");
    expect(siblings.length).toBe(3);
    const sorted = [...siblings].sort((x, y) => y.weight - x.weight);
    const a = sorted[0]!;
    const b = sorted[sorted.length - 1]!;
    const widthA = a.endAngle - a.startAngle;
    const widthB = b.endAngle - b.startAngle;
    expect(widthA).toBeGreaterThanOrEqual(widthB);
    expect(widthA / widthB).toBeLessThan(a.weight / b.weight);
    expect(widthB).toBeGreaterThan(0);
  });

  it("never lets sibling wedges' edges cross", () => {
    for (let i = 0; i < layout.edges.length; i++) {
      for (let j = i + 1; j < layout.edges.length; j++) {
        const a = layout.edges[i]!;
        const b = layout.edges[j]!;
        if (a.from === b.from) continue;
        if (a.to === b.from || b.to === a.from) continue;
        expect(crosses(a, b), `${a.from}->${a.to} crosses ${b.from}->${b.to}`).toBe(false);
      }
    }
  });

  it("draws no orphans, no loops and no line with a missing end", () => {
    const nodes = new Map(layout.nodes.map((node) => [node.id, node]));
    for (const node of layout.nodes) {
      expect(chainReachesSource(nodes, node.id, SRC) || node.id === SRC).toBe(true);
    }
    for (const edge of layout.edges) {
      expect(edge.from === SRC || nodes.has(edge.from), `missing end ${edge.from}`).toBe(true);
      expect(nodes.has(edge.to), `missing end ${edge.to}`).toBe(true);
    }
    const broken = rippleLayout(
      [
        round(1, [hit("BBB_X", 1e9, SRC)]),
        round(2, [hit("ZZZ_Y", 5e8, "GHOST"), hit("L1_Y", 4e8, "L2_Y"), hit("L2_Y", 4e8, "L1_Y")]),
      ],
      source,
      900,
      700,
    );
    const ids = broken.nodes.map((n) => n.id);
    expect(ids).not.toContain("ZZZ_Y");
    expect(ids).not.toContain("L1_Y");
    expect(ids).not.toContain("L2_Y");
    expect(broken.edges.every((e) => e.from === SRC || ids.includes(e.from))).toBe(true);
  });

  it("adds a focused country's chains, joining the first industry already drawn", () => {
    const chain = [
      { ...hit("HHH_Y", 3e7, "HHH_X", "Hollow"), added: true },
      { ...hit("HHH_X", 6e7, "CCC_Y", "Hollow"), added: true },
      { ...hit("CCC_Y", 1, "ZZZ_Q", "Cavor"), added: true },
    ];
    const focused = rippleLayout(rounds, source, 900, 700, { extra: [chain] });
    const nodes = new Map(focused.nodes.map((node) => [node.id, node]));
    expect(nodes.get("HHH_Y")?.focus).toBe(true);
    expect(nodes.get("HHH_X")?.focus).toBe(true);
    // CCC_Y was already drawn: the chain joins it and keeps its own supplier.
    expect(nodes.get("CCC_Y")?.focus).toBe(false);
    expect(nodes.get("CCC_Y")?.via).toBe("DDD_X");
    expect(nodes.get("HHH_X")?.ring).toBe(nodes.get("CCC_Y")!.ring + 1);
    expect(nodes.get("HHH_Y")?.ring).toBe(nodes.get("HHH_X")!.ring + 1);
  });

  it("puts one ring number on each ring, on the vertical axis", () => {
    expect(layout.ringLabels.map((label) => label.ring)).toEqual([1, 2, 3]);
    for (const label of layout.ringLabels) {
      expect(label.x).toBe(layout.center.x);
      expect(layout.center.y - label.y).toBeCloseTo(layout.ringRadii[label.ring]!, 6);
    }
  });

  it("lays out 250 industries per step over 13 steps quickly", () => {
    const big: RoundReach[] = [];
    let previous: string[] = [];
    for (let step = 1; step <= 13; step++) {
      const reached: ReachedIndustry[] = [];
      for (let k = 0; k < 250; k++) {
        const id = `C${step}_S${k}`;
        const via = step === 1 ? SRC : previous[k % Math.max(1, previous.length)] ?? SRC;
        reached.push(hit(id, 1e9 / (step * (k + 1)), via, `Land ${k % 6}`));
      }
      previous = reached.map((x) => x.id);
      big.push(round(step, reached));
    }
    const started = Date.now();
    const large = rippleLayout(big, source, 1200, 900);
    const elapsed = Date.now() - started;
    expect(large.nodes.length).toBe(13 * 250 + 1);
    expect(elapsed).toBeLessThan(1000);
  });
});

describe("labels and zoom", () => {
  const source = { id: SRC, label: "Aland \u00b7 electronics" };
  const layout = rippleLayout(rounds, source, 900, 700);

  function candidates(zoom: number, tx = 0, ty = 0): LabelCandidate[] {
    return layout.nodes
      .filter((node) => node.id !== SRC)
      .map((node) => ({ id: node.id, text: node.label, x: node.x * zoom + tx, y: node.y * zoom + ty, r: nodeScreenRadius(node, zoom), priority: node.usdLow }));
  }

  it("never overlaps labels, blocked boxes or edges, at any zoom", () => {
    const blocked: Box[] = [{ x: 600, y: 0, w: 300, h: 40 }];
    for (const zoom of [1, 1.5, 3, 6]) {
      const tx = 450 - 450 * zoom;
      const ty = 350 - 350 * zoom;
      const labels = placeLabels(candidates(zoom, tx, ty), { x: 450, y: 350 }, { max: 50, width: 900, height: 700, blocked });
      const boxes = labels.map((label) => labelBox(label));
      for (let a = 0; a < boxes.length; a++) {
        expect(overlaps(boxes[a]!, blocked[0]!)).toBe(false);
        expect(boxes[a]!.x).toBeGreaterThanOrEqual(0);
        expect(boxes[a]!.x + boxes[a]!.w).toBeLessThanOrEqual(900);
        for (let b = a + 1; b < boxes.length; b++) {
          expect(overlaps(boxes[a]!, boxes[b]!), `${labels[a]?.text} / ${labels[b]?.text}`).toBe(false);
        }
      }
    }
  });

  it("always labels the selected one when it fits, then follows the ranking", () => {
    const labels = placeLabels(candidates(1), { x: 450, y: 350 }, { max: 2, width: 900, height: 700, always: new Set(["FFF_Z"]) });
    expect(labels.map((label) => label.id)[0]).toBe("FFF_Z");
    const ranked = rankLabelCandidates(candidates(1), { x: 450, y: 350 }).filter((node) => node.id !== "FFF_Z");
    expect(labels[1]?.id).toBe(ranked[0]?.id);
  });

  it("shows a few labels at 100% and more as you zoom in", () => {
    expect(labelsForZoom(1, 600)).toBeGreaterThan(0);
    let previous = 0;
    for (const zoom of [1, 1.2, 1.5, 2, 3]) {
      const count = labelsForZoom(zoom, 600);
      expect(count).toBeGreaterThanOrEqual(previous);
      previous = count;
    }
    expect(labelsForZoom(3, 600)).toBeLessThanOrEqual(600);
    expect(labelsForZoom(2, 0)).toBe(0);
    expect(labelsForZoom(1, 600)).toBe(8);
  });

  it("never shows more than about 20 labels, the selected one included", () => {
    for (const zoom of [1, 3, 6, 8]) expect(labelsForZoom(zoom, 600)).toBeLessThanOrEqual(MAX_LABELS);
    const many: LabelCandidate[] = Array.from({ length: 200 }, (_, i) => ({
      id: `N${i}`, text: `N${i}`, x: 40 + (i % 10) * 85, y: 30 + Math.floor(i / 10) * 33, r: 3, priority: 200 - i,
    }));
    const labels = placeLabels(many, { x: 450, y: 350 }, { max: MAX_LABELS, width: 900, height: 700, always: new Set(["N199"]) });
    expect(labels.length).toBeLessThanOrEqual(MAX_LABELS);
    expect(labels.map((label) => label.id)).toContain("N199");
  });

  it("takes turns over 8 sectors, nearest to the view center first inside one (run B2.1, L)", () => {
    const list: LabelCandidate[] = [
      // Large losses at the bottom of the arc, small ones near the center and above it.
      { id: "BOTTOM-BIG", text: "Bottom big", x: 450, y: 650, r: 3, priority: 1000 },
      { id: "TOP-SMALL", text: "Top small", x: 450, y: 150, r: 3, priority: 1 },
      { id: "NEAR-A", text: "Near a", x: 470, y: 300, r: 3, priority: 5 },
      { id: "NEAR-B", text: "Near b", x: 430, y: 298, r: 3, priority: 50 },
    ];
    // NEAR-A and TOP-SMALL share the upper-right sector: the nearer goes first,
    // and the bottom sector gets its turn before TOP-SMALL.
    expect(rankLabelCandidates(list, { x: 450, y: 350 }).map((node) => node.id)).toEqual(["NEAR-B", "NEAR-A", "BOTTOM-BIG", "TOP-SMALL"]);
    expect(rankLabelCandidates(list, { x: 450, y: 350 }, new Set(["TOP-SMALL"]))[0]?.id).toBe("TOP-SMALL");
    const labels = placeLabels(list, { x: 450, y: 350 }, { max: 3, width: 900, height: 700 });
    expect(labels.map((label) => label.id)).toEqual(["NEAR-B", "NEAR-A", "BOTTOM-BIG"]);
  });

  // A ring-1 arc like Taiwan's: 250 nodes, the largest losses at the bottom right.
  function ringOne(width: number, height: number, zoom = 1): LabelCandidate[] {
    const cx = width / 2;
    const cy = height / 2;
    const radius = Math.min(width, height) * 0.18;
    return Array.from({ length: 250 }, (_, i) => {
      const angle = (i / 250) * 2 * Math.PI;
      const bottomRight = Math.max(0, Math.cos(angle - Math.PI / 4));
      return {
        id: `R${String(i).padStart(3, "0")}`,
        text: `Country ${i} · electronics`,
        x: cx + (radius * Math.cos(angle)) * zoom,
        y: cy + (radius * Math.sin(angle)) * zoom,
        r: 2,
        priority: 1e6 * (1 + 1000 * bottomRight ** 4) - i,
      };
    });
  }

  for (const size of [{ width: 760, height: 520 }, { width: 900, height: 700 }]) {
    it(`spreads labels round ring 1 at fit, at least 3 in the upper half (${size.width}x${size.height})`, () => {
      const labels = placeLabels(ringOne(size.width, size.height), { x: size.width / 2, y: size.height / 2 }, {
        max: labelsForZoom(1, 250), width: size.width, height: size.height,
      });
      const upper = labels.filter((label) => label.y < size.height / 2).length;
      expect(labels.length).toBe(8);
      expect(upper).toBeGreaterThanOrEqual(3);
    });
  }

  it("labels the nodes nearest the zoom point, on every side of it", () => {
    // Zoomed in on the bottom right of the arc: the view center sits on the arc.
    const width = 900;
    const height = 700;
    const zoomed = ringOne(width, height, 4).map((node) => ({ ...node, x: node.x - 300, y: node.y - 300 }));
    const onScreen = zoomed.filter((node) => node.x >= 0 && node.x <= width && node.y >= 0 && node.y <= height);
    const order = rankLabelCandidates(onScreen, { x: width / 2, y: height / 2 }).slice(0, 8);
    const sides = new Set(order.map((node) => `${node.x < width / 2 ? "L" : "R"}${node.y < height / 2 ? "U" : "D"}`));
    expect(sides.size).toBeGreaterThanOrEqual(2);
    // The nearest nodes to the zoom point all get a turn, whatever their size.
    const distance = (node: LabelCandidate) => Math.hypot(node.x - width / 2, node.y - height / 2);
    const nearest = [...onScreen].sort((a, b) => distance(a) - distance(b)).slice(0, 2).map((node) => node.id);
    for (const id of nearest) expect(order.map((node) => node.id)).toContain(id);
  });

  it("labels the largest nodes on screen when zoomed in, not the largest overall", () => {
    const list: LabelCandidate[] = [
      ...Array.from({ length: 30 }, (_, i) => ({ id: `OFF${i}`, text: `Off ${i}`, x: -100, y: 50 + i * 20, r: 3, priority: 1000 - i })),
      ...Array.from({ length: 5 }, (_, i) => ({ id: `ON${i}`, text: `On ${i}`, x: 200, y: 100 + i * 60, r: 3, priority: 10 - i })),
    ];
    const labels = placeLabels(list, { x: 450, y: 350 }, { max: MAX_LABELS, width: 900, height: 700 });
    expect(labels.map((label) => label.id).sort()).toEqual(["ON0", "ON1", "ON2", "ON3", "ON4"]);
  });

  it("keeps labels off the shock dot", () => {
    const shock: Box = { x: 450 - 17, y: 350 - 17, w: 34, h: 34 };
    const near: LabelCandidate[] = [{ id: "A", text: "Aland parts", x: 420, y: 350, r: 3, priority: 1 }];
    const labels = placeLabels(near, { x: 450, y: 350 }, { max: 5, width: 900, height: 700, blocked: [shock] });
    for (const label of labels) expect(overlaps(labelBox(label), shock)).toBe(false);
  });

  it("grows every node with zoom: floor plus loss, capped by its slot on screen (run B1.7, G1)", () => {
    expect(zoomFloorPx(1)).toBe(2);
    expect(zoomFloorPx(6)).toBe(5);
    expect(zoomFloorPx(12)).toBe(5);
    // A small ring-1 node (1% of the largest loss) on a 2.1 px slot.
    const small = { lossRoot: 0.1, slot: 2.1 };
    expect(nodeScreenRadius(small, 1)).toBe(MIN_NODE_PX);
    expect(nodeScreenRadius(small, 3)).toBeCloseTo(0.45 * 2.1 * 3, 6);
    expect(nodeScreenRadius(small, 6)).toBeCloseTo(0.45 * 2.1 * 6, 6);
    expect(nodeScreenRadius(small, 12)).toBeCloseTo(5.7, 6);
    // The largest node on a roomy ring reaches the ceiling.
    expect(nodeScreenRadius({ lossRoot: 1, slot: 100 }, 1)).toBe(9);
    expect(nodeScreenRadius({ lossRoot: 1, slot: 100 }, 6)).toBe(MAX_NODE_PX);
    // The slot cap never goes under 2 px.
    expect(nodeScreenRadius({ lossRoot: 1, slot: 0.5 }, 1)).toBe(MIN_NODE_PX);
    let previous = 0;
    for (const zoom of [0.5, 1, 2, 4, 8, 16]) {
      const r = nodeScreenRadius(small, zoom);
      expect(r).toBeGreaterThanOrEqual(previous);
      previous = r;
    }
  });
});

describe("hover card", () => {
  const area = { width: 800, height: 600 };
  const card = { width: 240, height: 150 };

  it("sits right of and below the node when it fits", () => {
    expect(cardPosition({ x: 100, y: 100 }, card, area)).toEqual({ left: 114, top: 90 });
  });

  it("flips left near the right edge and up near the bottom, never clipped", () => {
    const right = cardPosition({ x: 780, y: 100 }, card, area);
    expect(right.left + card.width).toBeLessThanOrEqual(area.width - 8);
    expect(right.left).toBe(780 - 14 - 240);
    const bottom = cardPosition({ x: 100, y: 590 }, card, area);
    expect(bottom.top + card.height).toBeLessThanOrEqual(area.height - 8);
    const corner = cardPosition({ x: 795, y: 595 }, card, area);
    expect(corner.left).toBeGreaterThanOrEqual(8);
    expect(corner.top).toBeGreaterThanOrEqual(8);
    expect(corner.left + card.width).toBeLessThanOrEqual(area.width - 8);
    expect(corner.top + card.height).toBeLessThanOrEqual(area.height - 8);
  });
});

describe("playback by ring", () => {
  const layout = rippleLayout(rounds, { id: SRC, label: "x" }, 900, 700);

  it("has one frame per ring after frame 0, and frame k adds every node on ring k", () => {
    expect(layout.maxRing).toBe(3);
    expect(nodesAtFrame(layout.nodes, 0).map((node) => node.id)).toEqual([SRC]);
    for (let frame = 1; frame <= layout.maxRing; frame++) {
      const shown = nodesAtFrame(layout.nodes, frame);
      const added = shown.filter((node) => !nodesAtFrame(layout.nodes, frame - 1).includes(node));
      expect(added.length).toBeGreaterThan(0);
      expect(added.every((node) => node.ring === frame)).toBe(true);
    }
    expect(nodesAtFrame(layout.nodes, layout.maxRing).length).toBe(layout.nodes.length);
    expect(nextFrame(0, 3)).toBe(1);
    expect(nextFrame(2, 3)).toBe(3);
    expect(nextFrame(3, 3)).toBeNull();
  });

  it("takes about as long as the step replay or less", () => {
    // Before, on the Taiwan preset: 13 steps, 1000 ms for the 4 that add at least 1% of the low end, 220 ms for the other 9.
    // Now frames 0 to 7, each held RING_FRAME_MS.
    expect(8 * RING_FRAME_MS).toBeLessThanOrEqual(4 * 1000 + 9 * 220);
  });

  it("reports the run's untraced total and latest industries hit", () => {
    expect(runSoFar(rounds)).toEqual({ industriesHit: 40, untracedUsd: 0 });
    expect(runSoFar([])).toEqual({ industriesHit: 0, untracedUsd: 0 });
  });

  it("walks back to the shock along first-reach links", () => {
    const nodes = new Map(rippleLayout(rounds, { id: SRC, label: "x" }, 900, 700).nodes.map((n) => [n.id, n]));
    expect([...chainToSource(nodes, "BBB_Z")]).toEqual(["BBB_Z", "BBB_Y", "BBB_X", SRC]);
    expect(chainToSource(nodes, null).size).toBe(0);
  });

});

describe("picking and ring colors", () => {
  it("picks the nearest node within 12 px, so overlapping hit circles never pick the wrong one", () => {
    const points = [
      { id: "A", x: 100, y: 100 },
      { id: "B", x: 106, y: 100 },
    ];
    expect(pickNearest(points, { x: 104, y: 100 })?.id).toBe("B");
    expect(pickNearest(points, { x: 102, y: 100 })?.id).toBe("A");
    expect(pickNearest(points, { x: 100 + PICK_PX + 7, y: 100 })).toBeNull();
    expect(pickNearest(points, { x: 100, y: 100 + PICK_PX })?.id).toBe("A");
  });

  it("gives rings a ramp that is darker outward, at least 3:1 against the paper", () => {
    const luminance = (hex: string): number => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const paper = luminance("#F5F3EF");
    const ratios = RING_COLORS.map((color) => (paper + 0.05) / (luminance(color) + 0.05));
    for (const ratio of ratios) expect(ratio).toBeGreaterThanOrEqual(3);
    expect(ratios[0]!).toBeLessThan(ratios[1]!);
    expect(ratios[1]!).toBeLessThan(ratios[2]!);
    // Neighbors differ clearly in lightness (run B1.7, G2): at least 1.5:1 between them.
    expect(ratios[1]! / ratios[0]!).toBeGreaterThanOrEqual(1.5);
    expect(ratios[2]! / ratios[1]!).toBeGreaterThanOrEqual(1.5);
  });
});

import { ringFrameBox } from "./RippleGraph";

describe("ring frame follows zoom and pan (run B3, F6)", () => {
  const layout = { center: { x: 300, y: 200 }, outerRadius: 150 };
  it("is the rings plus 16 px at fit", () => {
    expect(ringFrameBox(layout, { tx: 0, ty: 0 }, 1, 600, 400)).toEqual({ left: 134, top: 34, width: 332, height: 332 });
  });
  it("grows with the zoom and moves with the pan, kept inside the graph area", () => {
    const zoomed = ringFrameBox(layout, { tx: -300, ty: -200 }, 2, 600, 400);
    expect(zoomed).toEqual({ left: 0, top: 0, width: 600, height: 400 });
    const panned = ringFrameBox(layout, { tx: 50, ty: 0 }, 1, 800, 400);
    expect(panned.left).toBe(184);
  });
});
