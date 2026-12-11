import { useEffect, useRef, useState, type CSSProperties } from "react";
import { INTRO_TEXT } from "@ripple/shared";
import { RippleLogo } from "../RippleLogo";

/** A video for the slot, when there is one. Until then the slot shows a still of the Taiwan ripple graph. */
export const INTRO_VIDEO_URL: string | null = null;
/** Still image of the Taiwan ripple graph, captured once from the app (app/public). */
export const INTRO_STILL_URL = "/intro-taiwan-ripple.png";

/** The first line around its figure, word for word: "In 2021, ... more than", "9.5 million", "vehicles of planned production." */
export function splitStat(line: string, figure: string): { lead: string; figure: string; tail: string } {
  const at = line.indexOf(figure);
  if (at < 0) return { lead: line, figure: "", tail: "" };
  return { lead: line.slice(0, at).trim(), figure, tail: line.slice(at + figure.length).trim() };
}

export interface IntroProps {
  onTour(): void;
  onBuild(): void;
  /** "Skip to the app" and closing the intro (Esc). */
  onSkip(): void;
}

/**
 * The first-visit intro. It opens with the headline alone; after about 1 s the
 * other parts fade in one by one (CSS, about 2 s in all). A click anywhere
 * shows everything at once. With prefers-reduced-motion there is no motion
 * (the CSS shows every part at once).
 */
export function Intro({ onTour, onBuild, onSkip }: IntroProps) {
  const [shown, setShown] = useState(false);
  const tourRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onSkip();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSkip]);

  useEffect(() => {
    tourRef.current?.focus({ preventScroll: true });
  }, []);

  const stat = splitStat(INTRO_TEXT.lines[0], INTRO_TEXT.statFigure);
  // Parts after the headline, in the order they fade in.
  let step = 0;
  const next = () => ({ "--intro-step": step++ }) as CSSProperties;

  return (
    <div
      className={shown ? "intro intro-shown" : "intro"}
      role="dialog"
      aria-modal="true"
      aria-labelledby="intro-headline"
      onClick={() => setShown(true)}
      data-testid="intro"
    >
      <div className="intro-inner">
        <div className="intro-head">
          <RippleLogo variant="light" size="full" height={40} className="intro-logo" />
          <h1 id="intro-headline" className="intro-headline">
            {INTRO_TEXT.headline}
          </h1>
        </div>
        <div className="intro-rest">
          {/* Line 1 as a stat block: the figure large, the sentence around it small (run B2.1, I). */}
          <p className="intro-stat intro-fade" style={next()}>
            <span className="intro-stat-lead">{stat.lead}</span>
            <span className="intro-stat-figure">{stat.figure}</span>
            <span className="intro-stat-tail">{stat.tail}</span>
          </p>
          <p className="intro-line intro-fade" style={next()}>
            {INTRO_TEXT.lines[1]} {INTRO_TEXT.lines[2]}
          </p>
          <div className="intro-video intro-fade" style={next()}>
            {INTRO_VIDEO_URL ? (
              <video src={INTRO_VIDEO_URL} muted playsInline autoPlay loop aria-label={INTRO_TEXT.videoAlt} />
            ) : (
              <img src={INTRO_STILL_URL} alt={INTRO_TEXT.videoAlt} />
            )}
          </div>
          <p className="intro-bridge intro-fade" style={next()}>
            {INTRO_TEXT.lines[3]}
          </p>
          <div className="intro-actions intro-fade" style={next()}>
            <button ref={tourRef} type="button" className="primary-button" onClick={onTour}>
              {INTRO_TEXT.tour}
            </button>
            <button type="button" className="secondary-button" onClick={onBuild}>
              {INTRO_TEXT.build}
            </button>
            <button type="button" className="link-button" onClick={onSkip}>
              {INTRO_TEXT.skip}
            </button>
          </div>
          <p className="intro-sources intro-fade" style={next()}>
            {INTRO_TEXT.sources}
          </p>
        </div>
      </div>
    </div>
  );
}
