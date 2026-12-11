// The graph for a run that reached no industry beyond the shock: the shock
// alone, its name, and one centered line that says why the ripple stops.
import type { JSX } from "react";

export interface RippleStoppedProps {
  /** "Rest of Eastern Asia electronics". */
  label: string;
  /** From noRippleText: "The ripple stops at the shock. ..." */
  text: string;
}

export function RippleStopped({ label, text }: RippleStoppedProps): JSX.Element {
  return (
    <div className="ripple-stopped" role="status">
      <svg width={24} height={24} viewBox="0 0 24 24" aria-hidden="true">
        <circle cx={12} cy={12} r={7} fill="var(--ink)" stroke="var(--paper)" strokeWidth={1.5} />
      </svg>
      <span className="ripple-stopped-label">{label}</span>
      <p className="ripple-stopped-text">{text}</p>
    </div>
  );
}
