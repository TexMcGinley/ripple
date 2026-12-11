import { useMemo, useState, type JSX } from "react";
import type { Fix, FixKind, Meta, MoveFix, ScenarioResults } from "@ripple/shared";
import {
  FIX_TEXT,
  fixBaseValues,
  fixCreatesLine,
  fixKindCard,
  fixNowDays,
  fixNowShare,
  fixRunLabel,
  fixSentence,
  fixStockSentence,
  fixSubstitutionSentence,
  fixWhoLine,
  fixCapText,
  fixLostText,
  fixRemainingText,
  fixRestoreText,
  isExactRun,
  nextFixName,
  nextFreeScenarioId,
  settingsContext,
  shockedInputNoun,
} from "@ripple/shared";
import { NumberField } from "../NumberField";
import { fixCapFor } from "./cap.js";
import { defaultMove } from "./defaultMove.js";

export interface FixFormIndustry {
  id: string;
  label: string;
}

export interface FixFormProps {
  /** The baseline the fix runs on. */
  results: ScenarioResults;
  meta: Meta;
  industries: FixFormIndustry[];
  initialTo?: string;
  /** Ids of every scenario file, so the form shows the name the server will really use. */
  usedIds: string[];
  /** Fixes the baseline already has ("Test another fix" once there is one). */
  fixCount: number;
  /** A preset's own default move (presets.json), if any. */
  presetDefault?: MoveFix;
  onRun(name: string, fix: Fix): void;
  onCancel(): void;
}

const KINDS: FixKind[] = ["stock", "substitution", "move"];

/**
 * Test a fix: more stock, other suppliers, or who gets supply first. The
 * stock and substitution fixes change one setting for every buyer of the
 * shocked input; the move needs two direct buyers and an amount (capped).
 */
export function FixForm({ results, meta, industries, initialTo, usedIds, fixCount, presetDefault, onRun, onCancel }: FixFormProps): JSX.Element {
  const scenario = results.scenario;
  const ctx = useMemo(
    () =>
      settingsContext(
        { shock: scenario.shock, assumptions: scenario.assumptions, caps: scenario.caps },
        { assumptions: scenario.shock.kind === "product" ? meta.defaults.product : meta.defaults.industry },
        meta.sectors,
        meta.products,
        meta.countries,
      ),
    [scenario, meta],
  );
  const now = useMemo(() => fixBaseValues(ctx), [ctx]);
  const noun = shockedInputNoun(scenario.shock, meta.sectors, meta.products);

  const [kind, setKind] = useState<FixKind>("stock");
  const [days, setDays] = useState(Math.min(365, Math.round(now.stockDays.max) + 20));
  const [share, setShare] = useState(now.share > 0 ? Math.min(1, now.share + 0.2) : 0.2);
  const [bad, setBad] = useState(false);

  const options = useMemo(() => {
    const labels = new Map(industries.map((industry) => [industry.id, industry.label]));
    return results.firstHop.map((row) => ({ id: row.industryId, label: labels.get(row.industryId) ?? row.industryId }));
  }, [results.firstHop, industries]);
  const firstMove = useMemo(() => defaultMove(results, presetDefault), [results, presetDefault]);
  const startTo = options.some((option) => option.id === initialTo) ? (initialTo ?? null) : (firstMove?.to ?? null);
  const startFrom = firstMove && firstMove.from !== startTo ? firstMove.from : (options.find((option) => option.id !== startTo)?.id ?? null);
  const [fromId, setFromId] = useState<string | null>(startFrom);
  const [toId, setToId] = useState<string | null>(startTo);
  const [amountUsd, setAmountUsd] = useState(
    firstMove && firstMove.from === startFrom && firstMove.to === startTo ? firstMove.amountUsd : fixCapFor(results.firstHop, startFrom, startTo).capUsd,
  );

  const defaultName = nextFixName(scenario.file, usedIds);
  const [fileName, setFileName] = useState(`${defaultName}.rl`);
  // The file the server will write: the typed name made unique the same way.
  const createdFile = `${nextFreeScenarioId((fileName.trim() || defaultName).replace(/\.rl$/i, ""), usedIds)}.rl`;

  const cap = fixCapFor(results.firstHop, fromId, toId);
  const label = (id: string | null) => options.find((option) => option.id === id)?.label ?? id ?? "";
  const valid =
    !bad &&
    (kind === "stock"
      ? days >= 0 && days <= 365
      : kind === "substitution"
        ? share > 0 && share <= 1
        : fromId !== null && toId !== null && fromId !== toId && amountUsd > 0 && amountUsd <= cap.capUsd);

  const changeFrom = (id: string): void => {
    setFromId(id);
    setAmountUsd((amount) => Math.min(amount, fixCapFor(results.firstHop, id, toId).capUsd));
  };
  const changeTo = (id: string): void => {
    setToId(id);
    setAmountUsd((amount) => Math.min(amount, fixCapFor(results.firstHop, fromId, id).capUsd));
  };
  // The amount box works in USD millions with one decimal: round the cap up so the shown cap is accepted.
  const capMillions = Math.ceil((cap.capUsd / 1e6) * 10) / 10;

  const run = (): void => {
    if (!valid) return;
    const name = fileName.trim() || defaultName;
    if (kind === "stock") onRun(name, { kind: "stock", days });
    else if (kind === "substitution") onRun(name, { kind: "substitution", share });
    else if (fromId && toId) onRun(name, { kind: "move", from: fromId, to: toId, amountUsd });
  };

  return (
    <div className="fix-form" data-tour="fix-form">
      <div className="fix-form-head">
        <h2>{fixCount > 0 ? FIX_TEXT.titleAnother : FIX_TEXT.title}</h2>
        <button type="button" className="link-button" onClick={onCancel}>
          {FIX_TEXT.cancel}
        </button>
      </div>

      <div className="fix-kinds" role="radiogroup" aria-label={FIX_TEXT.title}>
        {KINDS.map((entry) => {
          const [name, ...rest] = fixKindCard(entry).split(": ");
          return (
            <button
              key={entry}
              type="button"
              role="radio"
              aria-checked={kind === entry}
              className={kind === entry ? "fix-kind selected" : "fix-kind"}
              onClick={() => {
                setKind(entry);
                setBad(false);
              }}
            >
              <span className="fix-kind-name">{name}</span>
              <span className="fix-kind-text">{rest.join(": ")}</span>
            </button>
          );
        })}
      </div>

      {kind === "stock" ? (
        <>
          <label className="fix-label">{FIX_TEXT.daysField}</label>
          <div className="fix-field-row">
            <NumberField
              ariaLabel={FIX_TEXT.daysField}
              value={days}
              digits={0}
              rules={{ min: 0, max: 365, integer: true }}
              onCommit={(value) => setDays(Math.round(value))}
              onInvalidChange={setBad}
            />
            <span className="fix-hint">{fixNowDays(now.stockDays.min, now.stockDays.max)}</span>
          </div>
          <p className="fix-sentence">{fixStockSentence(noun, days, now.stockDays)}</p>
          <p className="fix-who">{fixWhoLine(noun)}</p>
        </>
      ) : kind === "substitution" ? (
        <>
          <label className="fix-label">{FIX_TEXT.shareField}</label>
          <div className="fix-field-row">
            <NumberField
              ariaLabel={`${FIX_TEXT.shareField} (%)`}
              value={share * 100}
              digits={0}
              rules={{ min: 1, max: 100 }}
              onCommit={(value) => setShare(Math.min(1, Math.max(0, value / 100)))}
              onInvalidChange={setBad}
            />
            <span className="fix-unit">%</span>
            <span className="fix-hint">{fixNowShare(now.share)}</span>
          </div>
          <p className="fix-sentence">{fixSubstitutionSentence(noun, share)}</p>
          <p className="fix-who">{fixWhoLine(noun)}</p>
        </>
      ) : (
        <>
          <p className="fix-sentence">{fixSentence(label(fromId), label(toId), amountUsd)}</p>
          <label className="fix-label">{FIX_TEXT.moveFrom}</label>
          <select value={fromId ?? ""} onChange={(event) => changeFrom(event.target.value)} aria-label={FIX_TEXT.moveFrom} className="fix-select">
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label} ({option.id})
              </option>
            ))}
          </select>
          <p className="fix-hint">{fixRemainingText(cap.remainingFromUsd)}</p>
          <label className="fix-label">{FIX_TEXT.moveTo}</label>
          <select value={toId ?? ""} onChange={(event) => changeTo(event.target.value)} aria-label={FIX_TEXT.moveToAria} className="fix-select">
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label} ({option.id})
              </option>
            ))}
          </select>
          <p className="fix-hint">{fixLostText(cap.lostToUsd)}</p>
          {fromId !== null && fromId === toId ? (
            <p role="status" className="fix-error">
              {FIX_TEXT.twoIndustries}
            </p>
          ) : null}
          <label className="fix-label">{FIX_TEXT.amount}</label>
          <div className="fix-field-row">
            <NumberField
              ariaLabel={FIX_TEXT.amountAria}
              value={amountUsd / 1e6}
              rules={{ min: 0.1, max: Math.max(0.1, capMillions) }}
              onCommit={(millions) => setAmountUsd(Math.min(cap.capUsd, millions * 1e6))}
              onInvalidChange={setBad}
            />
            <button type="button" className="secondary-button fix-cap-button" onClick={() => setAmountUsd(cap.capUsd)}>
              {fixRestoreText(cap.capUsd)}
            </button>
          </div>
          <p className="fix-hint">
            {fixCapText(cap.capUsd, amountUsd)}
          </p>
          <p className="fix-sentence fix-note">{FIX_TEXT.moveNote}</p>
          <p className="fix-who">{FIX_TEXT.whoMove}</p>
        </>
      )}

      <label className="fix-label" htmlFor="fix-file">
        {FIX_TEXT.fileName}
      </label>
      <input id="fix-file" type="text" value={fileName} onChange={(event) => setFileName(event.target.value)} className="fix-input" />
      <p className="fix-hint">{fixCreatesLine(createdFile)}</p>

      <button type="button" className="primary-button fix-run" onClick={run} disabled={!valid} data-tour="fix-run">
        {fixRunLabel(isExactRun(scenario.caps))}
      </button>
    </div>
  );
}

export default FixForm;
