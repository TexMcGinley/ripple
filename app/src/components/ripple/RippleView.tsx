// The ripple in the graph area: counters, the graph and its controls.
// Live runs draw rounds as they arrive; stored runs (presets and saved
// scenarios) show the final picture and replay ring by ring. A run that just
// finished replays by ring once. Reusable: run B places it in a guided tour.
import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import type { CountryFocus, ReachedIndustry, RoundReach } from "@ripple/shared";
import { FIX_TEXT, RIPPLE_TEXT, TERMS, focusNothingText, rippleCounters } from "@ripple/shared";
import { CHANGE_COLORS, type ChangeInfo } from "./change.js";
import { Term } from "../Term";
import { RIPPLE_LEGEND_DOTS } from "./legend.js";
import { RippleGraph, type FocusOption } from "./RippleGraph.js";
import type { RippleSource } from "./rippleLayout.js";
import { RING_FRAME_MS, nextFrame, runSoFar } from "./playback.js";

export interface LiveStatus {
  title: string;
  elapsedMs: number;
  waiting: boolean;
}

export interface RippleViewProps {
  rounds: RoundReach[];
  source: RippleSource;
  /** Set while a run is open: rounds arrive as the engine sends them. */
  live?: LiveStatus | null;
  selectedId: string | null;
  onSelect(id: string): void;
  onDeselect?(): void;
  canOpen(id: string): boolean;
  /** Every country with a loss, for the focus list. */
  focusOptions?: FocusOption[];
  /** Reads the focused country's largest hits and their chains from the scenario file. */
  loadFocus?(country: string): Promise<CountryFocus>;
  /** Industries with any loss in the final results: the "of M hit" count for the whole replay. */
  hitTotal?: number;
  /** Knock-on loss, low end, from the run's totals (shown at the last frame). */
  knockOnLowUsd?: number;
  /** The shock's hover card: the cut and the direct hit. */
  shockInfo?: { cut: number; directHitUsd: number } | null;
  /** Start by replaying ring by ring (a run that just finished). */
  autoplay?: boolean;
  /** Focused country, shared with the results filter and the map; null for all. */
  focusCountry?: string | null;
  onFocusCountry?(country: string | null): void;
  /** Compare: the change view and its fix picker. */
  change?: ChangeInfo | null;
  changePicker?: { options: { id: string; label: string }[]; value: string; onChange(id: string): void } | null;
  /** The guided tour: start on the shock and the empty rings, and hear about clicks. */
  /** Compare: the ring box shows how many industries get better and worse at the chosen end. */
  compareCounts?: { label: string; text: string } | null;
  startAtShock?: boolean;
  /** Tour step 1, after the click on the shock: ring 1 with its lines from the shock. */
  shockLit?: boolean;
  onShockClick?(): void;
  onReplay?(): void;
  /** Industries drawn in the final picture (the shock left out). */
  onDrawnCount?(count: number): void;
}

/** A small "?" at the end of the graph legend: how to read the graph, on hover or click (run B4, G2). */
function LegendHelp(): JSX.Element {
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  const open = hover || pinned;
  return (
    <span className="legend-help" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <button
        type="button"
        className="legend-help-button"
        aria-label={RIPPLE_TEXT.helpLabel}
        aria-expanded={open}
        onClick={() => setPinned((value) => !value)}
        onBlur={() => setPinned(false)}
        data-testid="legend-help"
      >
        ?
      </button>
      {open ? (
        <span className="legend-help-pop" role="tooltip">
          {RIPPLE_TEXT.caption}
        </span>
      ) : null}
    </span>
  );
}

function usePrefersReducedMotion(): boolean {
  const query = "(prefers-reduced-motion: reduce)";
  const [reduced, setReduced] = useState(() => typeof window !== "undefined" && window.matchMedia?.(query).matches === true);
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return undefined;
    const update = (): void => setReduced(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return reduced;
}

export function RippleView({
  rounds,
  source,
  live,
  selectedId,
  onSelect,
  onDeselect,
  canOpen,
  focusOptions,
  loadFocus,
  hitTotal,
  knockOnLowUsd,
  shockInfo = null,
  autoplay = false,
  focusCountry = null,
  onFocusCountry,
  change = null,
  changePicker = null,
  compareCounts = null,
  startAtShock = false,
  shockLit = false,
  onShockClick,
  onReplay,
  onDrawnCount,
}: RippleViewProps): JSX.Element {
  const reduced = usePrefersReducedMotion();
  // The live status object changes every poll; effects only care whether a run is open.
  const isLive = live !== null && live !== undefined;
  // Replay frame: 0 is the shock and the empty rings, k adds ring k; null is the final picture.
  // Live runs draw every round as it arrives.
  const [frame, setFrame] = useState<number | null>((autoplay && !isLive && !reduced) || startAtShock ? 0 : null);
  const [playing, setPlaying] = useState(autoplay && !isLive && !reduced);
  const [rings, setRings] = useState(0);
  const [nativeFullscreen, setNativeFullscreen] = useState(false);
  const [overlayFullscreen, setOverlayFullscreen] = useState(false);
  const shell = useRef<HTMLDivElement>(null);

  const [focus, setFocus] = useState<{ country: string; chains: ReachedIndustry[][]; note: string | null } | null>(null);
  const [shownCount, setShownCount] = useState(0);
  const drawnRef = useRef(onDrawnCount);
  drawnRef.current = onDrawnCount;
  const onShownChange = useCallback((value: number, ringCount: number) => {
    setShownCount(value);
    setRings(ringCount);
  }, []);

  // Country focus adds the country's largest hits with their chains to the shock.
  useEffect(() => {
    if (!focusCountry || !loadFocus) {
      setFocus(null);
      return undefined;
    }
    let alive = true;
    loadFocus(focusCountry)
      .then((data) => {
        if (!alive) return;
        const chains = data.chains.map((entry) => entry.chain).filter((chain) => chain.length > 0);
        setFocus({ country: focusCountry, chains, note: data.hitCount === 0 ? focusNothingText(data.countryName, 0) : null });
      })
      .catch(() => alive && setFocus(null));
    return () => {
      alive = false;
    };
  }, [focusCountry, loadFocus]);

  // Replay: one ring per frame until the outer ring.
  useEffect(() => {
    if (isLive || !playing) return undefined;
    if (reduced || frame === null) {
      setFrame(null);
      setPlaying(false);
      return undefined;
    }
    // The ring count arrives from the graph after its first layout.
    if (rings === 0) return undefined;
    const next = nextFrame(frame, rings);
    // The outer ring holds like the others (with its pulse) before the still final picture.
    const timer = window.setTimeout(() => {
      if (next === null) {
        setFrame(null);
        setPlaying(false);
      } else {
        setFrame(next);
      }
    }, RING_FRAME_MS);
    return () => window.clearTimeout(timer);
  }, [isLive, playing, reduced, frame, rings]);

  // Keep the fullscreen state in step with the Fullscreen API.
  useEffect(() => {
    const onChange = (): void => setNativeFullscreen(document.fullscreenElement === shell.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // Esc leaves the fallback overlay; the browser handles native fullscreen.
  useEffect(() => {
    if (!overlayFullscreen) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setOverlayFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [overlayFullscreen]);

  const fullscreen = nativeFullscreen || overlayFullscreen;

  const toggleFullscreen = (): void => {
    if (overlayFullscreen) {
      setOverlayFullscreen(false);
      return;
    }
    if (document.fullscreenElement) {
      void document.exitFullscreen();
      return;
    }
    const element = shell.current;
    if (element?.requestFullscreen) {
      element.requestFullscreen().catch(() => setOverlayFullscreen(true));
    } else {
      setOverlayFullscreen(true);
    }
  };

  const run = runSoFar(rounds);
  const atEnd = frame === null;
  // On the shock alone and still (the tour's first step), the replay starts it.
  const atStart = frame === 0 && !playing;
  useEffect(() => {
    if (atEnd && !isLive) drawnRef.current?.(shownCount);
  }, [atEnd, isLive, shownCount]);
  const shownFrame = frame ?? rings;
  // Stored runs: the results' own M for the whole replay, so the graph and the list say the same number.
  const hitCount = !isLive && hitTotal !== undefined ? hitTotal : run.industriesHit;
  // A live run shows no counter until its first round arrives.
  const counters = compareCounts
    ? [{ label: compareCounts.label, value: compareCounts.text }]
    : isLive
    ? rounds.length > 0
      ? rippleCounters(0, 0, shownCount, hitCount, null, 0)
      : []
    : rippleCounters(shownFrame, rings, shownCount, hitCount, knockOnLowUsd ?? null, run.untracedUsd);

  const replay = (): void => {
    setFrame(0);
    setPlaying(true);
    onReplay?.();
  };

  return (
    <div ref={shell} className={fullscreen ? "ripple-view ripple-view-fullscreen" : "ripple-view"}>
      <div className="ripple-stage">
      {counters.length > 0 ? (
        <div className="ripple-counters" aria-live="polite" data-label-block="">
          {counters.map((c) => (
            <div key={c.label} className="ripple-counter">
              <span className="stat-label">
                {c.label === TERMS.untraced.label ? <Term tip={TERMS.untraced.tip}>{c.label}</Term> : c.label}
              </span>
              <span className="ripple-counter-value mono">{c.value}</span>
            </div>
          ))}
        </div>
      ) : null}

      <RippleGraph
        rounds={rounds}
        source={source}
        // Tour step 1: a click on the shock shows ring 1, its direct buyers, with their lines.
        frame={isLive || frame === null ? Number.POSITIVE_INFINITY : shockLit && atStart ? 1 : frame}
        shockLines={shockLit && atStart}
        shockInfo={shockInfo}
        selectedId={live ? null : selectedId}
        onSelect={onSelect}
        onDeselect={onDeselect}
        canOpen={live ? () => false : canOpen}
        // Pulses and drawn lines only while the ripple plays, never on the still final picture.
        still={reduced || (!isLive && !playing)}
        live={isLive}
        focusCountry={isLive ? null : focusCountry}
        onFocusCountry={isLive ? undefined : onFocusCountry}
        focusOptions={focusOptions}
        focusChains={focus && focus.country === focusCountry ? focus.chains : undefined}
        focusNote={focus && focus.country === focusCountry ? focus.note : null}
        onShownChange={onShownChange}
        fullscreen={fullscreen}
        onToggleFullscreen={toggleFullscreen}
        change={change}
        changePicker={changePicker}
        onShockClick={onShockClick}
      />

      {change ? (
        <div className="ripple-legend" data-label-block="">
          {(["better", "worse", "same"] as const).map((kind) => (
            <span key={kind}>
              <span className="dot" style={{ background: CHANGE_COLORS[kind], opacity: kind === "same" ? 0.6 : 1 }} />{" "}
              {kind === "better" ? FIX_TEXT.better : kind === "worse" ? FIX_TEXT.worse : FIX_TEXT.same}
            </span>
          ))}
          <LegendHelp />
        </div>
      ) : (
      <div className="ripple-legend" data-label-block="">
        {RIPPLE_LEGEND_DOTS.map((dot) => (
          <span key={dot.label}>
            <span className="dot" style={{ background: dot.color }} /> {dot.label}
          </span>
        ))}
        <span title={RIPPLE_TEXT.legendTip}>
          <span className="legend-line" /> {RIPPLE_TEXT.line}
        </span>
        <LegendHelp />
      </div>
      )}

      {/* While live, the run's status line sits at the bottom of the screen (RunHold). */}
      {/* With reduced motion the replay is hidden, except on the shock alone (the tour), where it shows the final picture at once. */}
      {!live && rounds.length > 0 && (!reduced || atStart) && !change ? (
        <div className="ripple-controls" data-label-block="">
          {atStart ? null : playing ? (
            <button type="button" className="action-button" onClick={() => setPlaying(false)}>
              {RIPPLE_TEXT.pause}
            </button>
          ) : !atEnd ? (
            <button type="button" className="action-button" onClick={() => setPlaying(true)}>
              {RIPPLE_TEXT.play}
            </button>
          ) : null}
          {!atEnd && !atStart ? (
            <button
              type="button"
              className="action-button"
              onClick={() => {
                setPlaying(false);
                setFrame(null);
              }}
            >
              {RIPPLE_TEXT.skip}
            </button>
          ) : (
            <button type="button" className="action-button primary" onClick={replay} data-tour="replay">
              {RIPPLE_TEXT.replay}
            </button>
          )}
        </div>
      ) : null}
      </div>
    </div>
  );
}