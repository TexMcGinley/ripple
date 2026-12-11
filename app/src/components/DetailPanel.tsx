import {
  formatIndustryCode,
  formatLossPct,
  formatUsd,
  highEndNote,
  END_LABELS,
  END_TIPS,
  HIDDEN_EXPOSURE_TEXT,
  annualShareSentence,
  hiddenExposureTag,
  hiddenShare,
  isHitThroughOthers,
  startDaySentence,
} from "@ripple/shared";
import type { CypherRun, HitDetail } from "@ripple/shared";
import { ROUTES_TEXT, SEND_SUPPLY_REASON } from "@ripple/shared";
import type { RippleClient } from "../api/client";
import { useAppActions } from "../store/app-store";
import { OrderSplitBar } from "./OrderSplitBar";
import { RangeBar } from "./RangeBar";
import { RouteList } from "./routes/RouteList";
import { TraceUpstream } from "./routes/TraceUpstream";
import { Term } from "./Term";

export interface DetailPanelProps {
  detail: HitDetail | null;
  loading: boolean;
  error: string | null;
  totalHits: number;
  /** False when this industry does not buy directly from the shocked source. */
  canSendSupply?: boolean;
  client: RippleClient;
  scenarioId: string;
  /** Each trace-upstream query, for the Cypher tab. */
  onCypher(run: CypherRun): void;
}

export function DetailPanel({ detail, loading, error, totalHits, canSendSupply = true, client, scenarioId, onCypher }: DetailPanelProps) {
  const actions = useAppActions();

  if (loading) {
    return (
      <div className="detail">
        <div className="detail-top">
          <button type="button" className="back-button" onClick={actions.clearSelection}>
            ← Results
          </button>
        </div>
        <div className="detail-loading">Loading paths…</div>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="detail">
        <div className="detail-top">
          <button type="button" className="back-button" onClick={actions.clearSelection}>
            ← Results
          </button>
        </div>
        <div className="detail-error">{error ?? "This industry has no detail."}</div>
      </div>
    );
  }

  const row = detail.row;
  const max = Math.max(row.lossHighPct, row.lossLowPct, Number.EPSILON);

  return (
    <div className="detail">
      <div className="detail-top">
        <button type="button" className="back-button" onClick={actions.clearSelection}>
          ← Results
        </button>
        <span className="detail-rank mono">
          #{detail.rank} of {totalHits} by loss in USD
        </span>
      </div>

      {/* The scroll area above the buttons: what the guided tour lights after the click (step 5, run B3 F3). */}
      <div className="detail-body" data-tour="detail-body">
        <div className="detail-lead">
        <div>
          <h2 className="detail-title">
            {row.countryName} · {row.name}
          </h2>
          <div className="detail-sub">
            <span className="detail-code mono">
              {formatIndustryCode(row.industryId)} · output {formatUsd(row.outputUsd)}
            </span>
            {isHitThroughOthers(row) ? (
              <span className="tag hidden-exposure" title={HIDDEN_EXPOSURE_TEXT.tip}>
                {hiddenExposureTag(hiddenShare(row))}
              </span>
            ) : null}
          </div>
        </div>

        <div className="detail-block">
          <RangeBar
            low={row.lossLowPct}
            high={row.lossHighPct}
            max={max}
            lowLabel={formatLossPct(row.lossLowPct)}
            highLabel={formatLossPct(row.lossHighPct)}
            size="large"
            lowNote={<Term tip={END_TIPS.low}>{END_LABELS.low}</Term>}
            highNote={<Term tip={END_TIPS.high}>{END_LABELS.high}</Term>}
            equalReason={highEndNote(row)}
          />
          <div className="rangebar-usd mono">
            <span>{formatUsd(row.lossLowUsd)}</span>
            <span>{formatUsd(row.lossHighUsd)}</span>
          </div>
          <div className="stat-note">{highEndNote(row)}</div>
        </div>

        <div className="detail-block">
          <div className="block-title">When it hits</div>
          <p className="detail-timing">{startDaySentence(row.firstShortDay, row.startDay, row.windowLowDays)}</p>
          <div className="stat-note">{annualShareSentence(row.lossLowAnnualPct)}</div>
        </div>
        </div>

        <div className="detail-block">
          <div className="block-title">Where the effect arrives</div>
          <OrderSplitBar split={row.orderUsd} />
        </div>

        <p className="detail-sentence">{detail.sentence}</p>

        <div className="detail-block">
          <h3 className="detail-section-title">{ROUTES_TEXT.heading}</h3>
          <div className="block-title">{ROUTES_TEXT.routes}</div>
          <RouteList detail={detail} />
          <div className="block-title trace-title">{ROUTES_TEXT.trace}</div>
          <TraceUpstream client={client} scenarioId={scenarioId} rootId={row.industryId} onCypher={onCypher} />
        </div>
      </div>

      <div className="detail-actions">
        <button type="button" className="action-button" onClick={() => actions.openDrawer("cypher")} data-tour="view-cypher">
          View Cypher
        </button>
        <button type="button" className="action-button" onClick={() => actions.setSettingsOpen(true)}>
          Scenario settings
        </button>
        <button
          type="button"
          className="action-button primary"
          onClick={() => {
            if (canSendSupply) actions.openFix();
          }}
          aria-disabled={!canSendSupply}
          aria-describedby={canSendSupply ? undefined : "send-supply-reason"}
          title={canSendSupply ? undefined : SEND_SUPPLY_REASON}
        >
          Send supply here
        </button>
        {canSendSupply ? null : (
          <span id="send-supply-reason" className="visually-hidden">
            {SEND_SUPPLY_REASON}
          </span>
        )}
      </div>
    </div>
  );
}