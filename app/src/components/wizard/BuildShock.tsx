import { useEffect, useMemo, useState, type JSX } from "react";
import type { IndustryExposure, Meta, ScenarioMeta, SettingPatch } from "@ripple/shared";
import {
  SHOCK_SUGGESTIONS,
  SMALL_ABROAD_USD,
  WIZARD_TEXT,
  daysSpan,
  fixBaseValues,
  settingsContext,
  suggestionName,
  wizardStockHint,
  splitIndustryId,
  stockQuestionId,
  substitutionQuestionId,
  wizardDirectHitText,
  wizardSellsText,
} from "@ripple/shared";
import type { RippleClient } from "../../api/client";
import { CountryOptions, metaCountryList } from "../CountryOptions";
import { NumberField } from "../NumberField";
import { SmallRippleDialog } from "./SmallRippleDialog";
import { SMALL_RIPPLE_SEEN_KEY, readFlag, writeFlag } from "../../lib/storage";

export interface BuildShockProps {
  meta: Meta;
  /** The scenario new shocks start from (the Taiwan preset): its assumptions and stock table. */
  base: ScenarioMeta;
  client: RippleClient;
  onRun(patch: SettingPatch): void;
  onClose(): void;
}

const DAYS_PER_YEAR = 365;

/** "Taiwan electronics": the industry as a sentence names it. */
export function industryName(meta: Pick<Meta, "countries" | "sectors">, id: string): string {
  const { country, sector } = splitIndustryId(id);
  const countryName = meta.countries.find((entry) => entry.iso3 === country)?.name ?? country;
  return `${countryName} ${meta.sectors.find((entry) => entry.code === sector)?.shortName ?? sector}`;
}

/**
 * "Build my own shock": a 3-step wizard over the app. It runs through the same
 * settings route as Scenario settings (a child of the Taiwan preset, USD 1M
 * cut-off), with the shock, its size and the buyers' answers as one patch.
 */
export function BuildShock({ meta, base, client, onRun, onClose }: BuildShockProps): JSX.Element {
  const [step, setStep] = useState(1);
  const [country, setCountry] = useState("TWN");
  const [list, setList] = useState<IndustryExposure[] | null>(null);
  const [industry, setIndustry] = useState<string | null>(null);
  const [cut, setCut] = useState(base.shock.cut);
  const [to, setTo] = useState<string>("all");
  const [days, setDays] = useState(base.shock.durationDays ?? 180);
  const [flows, setFlows] = useState<{ country: string; valueUsd: number }[] | null>(null);
  const [stockText, setStockText] = useState("");
  const [share, setShare] = useState(0);
  const [bad, setBad] = useState(false);
  const [dialog, setDialog] = useState<{ id: string; abroadUsd: number; previous: string | null } | null>(null);

  useEffect(() => {
    let alive = true;
    setList(null);
    client
      .getExposure(country)
      .then((rows) => alive && setList(rows))
      .catch(() => alive && setList([]));
    return () => {
      alive = false;
    };
  }, [client, country]);

  useEffect(() => {
    if (!industry) return undefined;
    let alive = true;
    setFlows(null);
    client
      .getFlows({ source: industry })
      .then((rows) => alive && setFlows(rows))
      .catch(() => alive && setFlows([]));
    return () => {
      alive = false;
    };
  }, [client, industry]);

  // The buyers' defaults for the chosen input: its days of stock and no replacement.
  const ctx = useMemo(
    () =>
      industry
        ? settingsContext(
            { shock: { kind: "industry", source: industry, cut, destinations: "all", durationDays: days }, assumptions: base.assumptions },
            { assumptions: meta.defaults.industry },
            meta.sectors,
            meta.products,
            meta.countries,
          )
        : null,
    [industry, cut, days, base.assumptions, meta],
  );
  const defaults = useMemo(() => (ctx ? fixBaseValues(ctx) : null), [ctx]);
  useEffect(() => {
    if (!defaults) return;
    const { min, max } = defaults.stockDays;
    setStockText(Math.round(min) === Math.round(max) ? String(Math.round(min)) : "");
    setShare(defaults.share);
  }, [defaults]);

  /** Choosing an industry: a small ripple asks once per browser. */
  const choose = (id: string, abroadUsd: number | null): void => {
    const previous = industry;
    setIndustry(id);
    setCountry(splitIndustryId(id).country);
    if (abroadUsd !== null && abroadUsd < SMALL_ABROAD_USD && !readFlag(SMALL_RIPPLE_SEEN_KEY)) {
      writeFlag(SMALL_RIPPLE_SEEN_KEY);
      setDialog({ id, abroadUsd, previous });
    }
  };

  const chooseSuggestion = async (id: string): Promise<void> => {
    const code = splitIndustryId(id).country;
    const rows = code === country && list ? list : await client.getExposure(code).catch(() => []);
    choose(id, rows.find((row) => row.id === id)?.abroadUsd ?? null);
  };

  const home = industry ? splitIndustryId(industry).country : "";
  const directHit =
    flows === null ? null : cut * flows.filter((row) => row.country !== home && (to === "all" || row.country === to)).reduce((sum, row) => sum + row.valueUsd, 0) * (days / DAYS_PER_YEAR);

  const stockDays = stockText.trim() === "" ? null : Number(stockText);
  const stockOk = stockDays === null || (Number.isInteger(stockDays) && stockDays >= 0 && stockDays <= 365);

  const run = (): void => {
    if (!industry || !ctx) return;
    const patch: SettingPatch = {
      "shock.source": industry,
      "shock.cut": cut,
      "shock.destinations": to === "all" ? "all" : [to],
      "shock.durationDays": days,
    };
    const { min, max } = defaults?.stockDays ?? { min: 0, max: 0 };
    if (stockDays !== null && !(Math.round(min) === Math.round(max) && stockDays === Math.round(min))) {
      patch[stockQuestionId(ctx) ?? `stock.supplier.${splitIndustryId(industry).sector}`] = stockDays;
    }
    if (share > 0) patch[substitutionQuestionId(ctx)] = share;
    onRun(patch);
  };

  // Esc closes the wizard (run B5); the small-ripple dialog on top takes its own Esc first.
  useEffect(() => {
    if (dialog) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [dialog, onClose]);

  const countries = metaCountryList(meta.countries);
  const canNext = step === 1 ? industry !== null : step === 2 ? !bad && cut > 0 && days >= 1 : true;

  return (
    <div className="dialog-backdrop wizard-backdrop">
      <div className="dialog wizard" role="dialog" aria-modal="true" aria-labelledby="wizard-title" data-testid="wizard">
        <div className="wizard-head">
          <h2 id="wizard-title" className="dialog-title">
            {WIZARD_TEXT.title}
          </h2>
          <ol className="wizard-dots" aria-label={WIZARD_TEXT.stepDot(step)}>
            {[1, 2, 3].map((n) => (
              <li key={n} className={n === step ? "active" : n < step ? "done" : undefined} aria-current={n === step ? "step" : undefined}>
                {n}
              </li>
            ))}
          </ol>
          <button type="button" className="icon-button" onClick={onClose} aria-label={WIZARD_TEXT.close}>
            ✕
          </button>
        </div>

        {step === 1 ? (
          <div className="wizard-body">
            <h3>{WIZARD_TEXT.step1}</h3>
            <p className="wizard-help">{WIZARD_TEXT.step1Help}</p>
            <div className="wizard-starts">
              <span className="fix-label">{WIZARD_TEXT.starts}</span>
              <div className="wizard-chips">
                {SHOCK_SUGGESTIONS.map((id) => (
                  <button key={id} type="button" className={industry === id ? "wizard-chip selected" : "wizard-chip"} onClick={() => void chooseSuggestion(id)}>
                    {suggestionName(id, industryName(meta, id))}
                  </button>
                ))}
              </div>
            </div>
            <label className="fix-label" htmlFor="wizard-country">
              {WIZARD_TEXT.country}
            </label>
            <select id="wizard-country" className="fix-select" value={country} onChange={(event) => setCountry(event.target.value)}>
              <CountryOptions list={countries} />
            </select>
            <span className="fix-label">{WIZARD_TEXT.industry}</span>
            <div className="wizard-list" role="listbox" aria-label={WIZARD_TEXT.industry}>
              {(list ?? []).map((row) => (
                <button
                  key={row.id}
                  type="button"
                  role="option"
                  aria-selected={industry === row.id}
                  className={industry === row.id ? "wizard-row selected" : "wizard-row"}
                  onClick={() => choose(row.id, row.abroadUsd)}
                  data-testid={`wizard-row-${row.id}`}
                >
                  <span className="wizard-row-name">{industryName(meta, row.id)}</span>
                  <span className={row.abroadUsd > 0 ? "wizard-row-sells" : "wizard-row-sells wizard-none"}>
                    {row.abroadUsd > 0 ? wizardSellsText(row.abroadUsd) : WIZARD_TEXT.noRipple}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : step === 2 ? (
          <div className="wizard-body">
            <h3>{WIZARD_TEXT.step2}</h3>
            <p className="wizard-help">{industry ? industryName(meta, industry) : ""}</p>
            <label className="fix-label">{WIZARD_TEXT.cut}</label>
            <div className="fix-field-row">
              <NumberField ariaLabel={`${WIZARD_TEXT.cut} (%)`} value={cut * 100} digits={0} rules={{ min: 1, max: 100 }} onCommit={(value) => setCut(value / 100)} onInvalidChange={setBad} />
              <span className="fix-unit">%</span>
            </div>
            <label className="fix-label" htmlFor="wizard-to">
              {WIZARD_TEXT.to}
            </label>
            <select id="wizard-to" className="fix-select" value={to} onChange={(event) => setTo(event.target.value)}>
              <option value="all">{WIZARD_TEXT.allCountries}</option>
              <CountryOptions list={countries.filter((entry) => entry.code !== home)} />
            </select>
            <label className="fix-label">{WIZARD_TEXT.for}</label>
            <div className="fix-field-row">
              <NumberField ariaLabel={`${WIZARD_TEXT.for} (${WIZARD_TEXT.days})`} value={days} digits={0} rules={{ min: 1, max: 3650, integer: true }} onCommit={(value) => setDays(Math.round(value))} onInvalidChange={setBad} />
              <span className="fix-unit">{WIZARD_TEXT.days}</span>
            </div>
            <p className="fix-sentence" aria-live="polite">
              {directHit === null ? " " : wizardDirectHitText(directHit)}
            </p>
            <p className="fix-who">{WIZARD_TEXT.directHitNote}</p>
          </div>
        ) : (
          <div className="wizard-body">
            <h3>{WIZARD_TEXT.step3}</h3>
            <label className="fix-label" htmlFor="wizard-stock">
              {WIZARD_TEXT.stockField}
            </label>
            <div className="fix-field-row">
              <input
                id="wizard-stock"
                className="fix-input wizard-small"
                inputMode="numeric"
                value={stockText}
                placeholder={defaults ? daysSpan(defaults.stockDays.min, defaults.stockDays.max) : ""}
                onChange={(event) => setStockText(event.target.value)}
                aria-invalid={!stockOk}
              />
              <span className="fix-unit">{WIZARD_TEXT.days}</span>
            </div>
            {defaults && stockText.trim() === "" ? <p className="fix-hint wizard-stock-hint">{wizardStockHint(defaults.stockDays.min, defaults.stockDays.max)}</p> : null}
            <label className="fix-label">{WIZARD_TEXT.shareField}</label>
            <div className="fix-field-row">
              <NumberField ariaLabel={`${WIZARD_TEXT.shareField} (%)`} value={share * 100} digits={0} rules={{ min: 0, max: 100 }} onCommit={(value) => setShare(value / 100)} onInvalidChange={setBad} />
              <span className="fix-unit">%</span>
            </div>
            <p className="fix-who">{WIZARD_TEXT.later}</p>
          </div>
        )}

        <div className="dialog-actions wizard-actions">
          <button type="button" className="secondary-button" onClick={() => (step === 1 ? onClose() : setStep(step - 1))}>
            {step === 1 ? WIZARD_TEXT.cancel : WIZARD_TEXT.back}
          </button>
          {step < 3 ? (
            <button type="button" className="primary-button" onClick={() => setStep(step + 1)} disabled={!canNext}>
              {WIZARD_TEXT.next}
            </button>
          ) : (
            <button type="button" className="primary-button" onClick={run} disabled={!stockOk || bad || !industry} data-testid="wizard-run">
              {WIZARD_TEXT.run}
            </button>
          )}
        </div>
      </div>

      {dialog ? (
        <SmallRippleDialog
          industry={industryName(meta, dialog.id)}
          abroadUsd={dialog.abroadUsd}
          labelOf={(id) => suggestionName(id, industryName(meta, id))}
          onSuggestion={(id) => {
            setDialog(null);
            void chooseSuggestion(id);
          }}
          onPickAnother={() => {
            setIndustry(dialog.previous);
            setDialog(null);
          }}
          // In the wizard "Run anyway" keeps the industry and moves on to step 2 (run B2.1, P6).
          onRunAnyway={() => {
            setDialog(null);
            setStep(2);
          }}
        />
      ) : null}
    </div>
  );
}

