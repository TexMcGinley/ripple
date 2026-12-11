// The top routes from the shock to one industry (spec A2): the chain in short
// names, a bar for its share of this industry's loss, the USD, and the day the
// route's shortage starts. Then the share carried by every other route.
import type { JSX } from "react";
import type { HitDetail } from "@ripple/shared";
import { ROUTES_TEXT, formatShare, formatUsd, otherRoutesText, routeLabel, routeStartText } from "@ripple/shared";
import { Term } from "../Term";

export function RouteList({ detail }: { detail: HitDetail }): JSX.Element {
  const paths = detail.paths;
  // A direct buyer fed only by the shock: one route, said plainly.
  const only = paths.length === 1 ? paths[0] : undefined;
  if (only && only.chain.length === 2 && detail.otherShare < 0.005) {
    return (
      <p className="route-plain">
        {routeLabel(only.chain)}: {formatUsd(only.usd)} {routeStartText(only.startDay)}. {ROUTES_TEXT.directOnly}
      </p>
    );
  }
  return (
    <div className="route-list">
      {paths.map((path, index) => (
        <div className="route-row" key={`${path.chain.map((node) => node.id).join(">")}-${index}`}>
          <div className="route-chain">{routeLabel(path.chain)}</div>
          <div className="route-meta">
            <span className="route-bar" aria-hidden="true">
              <span style={{ width: `${Math.max(1, Math.min(100, path.share * 100))}%` }} />
            </span>
            <span className="route-share mono">{formatShare(path.share)}</span>
            <span className="route-usd mono">{formatUsd(path.usd)}</span>
            <span className="route-day">{routeStartText(path.startDay)}</span>
          </div>
        </div>
      ))}
      {detail.otherShare > 0 ? (
        <div className="route-other">
          <Term tip={ROUTES_TEXT.otherTip}>{otherRoutesText(detail.otherShare)}</Term>
        </div>
      ) : null}
    </div>
  );
}
