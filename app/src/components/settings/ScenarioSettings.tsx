// The one Scenario settings panel, opened from the top bar. It reads the
// settings schema and every value through the API client; validation, change
// lists, reset patches and names all come from shared/src/settings.ts.
import { useEffect, useMemo, useState, type JSX, type ReactNode } from "react";
import { SmallRippleDialog } from "../wizard/SmallRippleDialog";
import { industryName } from "../wizard/BuildShock";
import { SMALL_RIPPLE_SEEN_KEY, readFlag, writeFlag } from "../../lib/storage";
import type {
  EffectiveSetting,
  Meta,
  ScenarioMeta,
  ScenarioSettings,
  SettingDescriptor,
  SettingPatch,
  SettingSection,
  SettingValue,
  SettingsPreview,
  Shock,
} from "@ripple/shared";
import {
  COUNTRY_PICKER_TEXT,
  groupCountries,
  type CountryLike,
  SETTINGS_TEXT,
  SMALL_ABROAD_USD,
  STOCK_BASIS_TEXT,
  SUBSTITUTION_NOTE,
  TERMS,
  basisWord,
  criticalQuestionText,
  exposureLine,
  exposureNote,
  resetPatchForSchema,
  shockedInputNoun,
  splitIndustryId,
  stockMethodTip,
} from "@ripple/shared";
import type { RippleClient } from "../../api/client";
import { CountryOptions, metaCountryList } from "../CountryOptions";
import { NumberField } from "../NumberField";
import { C, fieldStyle, labelStyle, mono } from "../panelStyles";

export interface ScenarioSettingsProps {
  meta: Meta;
  scenario: ScenarioMeta;
  client: RippleClient;
  /** Run the patch; a new scenario is made and the live ripple starts. */
  onRun(name: string, patch: SettingPatch, runId: string): Promise<void>;
  onClose(): void;
  busy: boolean;
}

const SECTION_TITLES = SETTINGS_TEXT.sectionTitles;

function valueOf(effective: EffectiveSetting | undefined): SettingValue {
  return effective ? effective.value : null;
}

function percentText(value: SettingValue): string {
  return typeof value === "number" ? `${Math.round(value * 100)}%` : "";
}

function mergePatch(patch: SettingPatch, extra: SettingPatch): SettingPatch {
  return { ...patch, ...extra };
}

function BasisTag({ effective, help }: { effective: EffectiveSetting | undefined; help: string }): JSX.Element | null {
  if (!effective) return null;
  const word = basisWord(effective.basis);
  const tip =
    effective.basis === "measured" || effective.basis === "benchmark" || effective.basis === "assumption" || effective.basis === "placeholder"
      ? stockMethodTip(effective.method, effective.source ?? "", STOCK_BASIS_TEXT[effective.basis].tip)
      : help;
  return (
    <span className={`stock-basis stock-basis-${effective.basis}`} title={tip}>
      {word}
    </span>
  );
}

function SectionHead({
  section,
  onReset,
}: {
  section: SettingSection;
  onReset(): void;
}): JSX.Element {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10 }}>
      <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>{SECTION_TITLES[section]}</h3>
      <button type="button" onClick={onReset} style={{ fontSize: 11, padding: "2px 8px", border: `1px solid ${C.silver}`, background: C.paper, borderRadius: 3, cursor: "pointer" }}>
        {SETTINGS_TEXT.resetSection}
      </button>
    </div>
  );
}

function Row({ label, help, children }: { label: string; help?: string; children: ReactNode }): JSX.Element {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 12 }}>
      <span style={{ fontSize: 12, color: C.ink, fontWeight: 500 }} title={help}>
        {label}
      </span>
      {children}
    </div>
  );
}

function StockControl({
  descriptor,
  effective,
  onChange,
}: {
  descriptor: SettingDescriptor;
  effective: EffectiveSetting | undefined;
  onChange(value: SettingValue): void;
}): JSX.Element {
  const value = valueOf(effective);
  const active = effective?.active;
  const options = descriptor.options ?? [];
  const days = typeof value === "number" ? value : null;
  if (options.length > 0) {
    const selectValue = value === null ? "__none__" : (active ?? "__custom__");
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <select
          aria-label={descriptor.label}
          value={selectValue}
          onChange={(event) => {
            const next = event.target.value;
            if (next === "__none__") onChange(null);
            else if (next === "__custom__") onChange(days ?? 30);
            else onChange(next);
          }}
          style={{ ...fieldStyle, width: "auto", minWidth: 200 }}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
          <option value="__custom__">{SETTINGS_TEXT.custom}</option>
          <option value="__none__">{SETTINGS_TEXT.noStock}</option>
        </select>
        {selectValue === "__custom__" ? (
          <NumberField
            value={days ?? 30}
            digits={0}
            rules={{ min: 0, max: 365, integer: true, unit: "days" }}
            onCommit={(next) => onChange(next)}
            ariaLabel={`${descriptor.label} custom days`}
            style={{ ...mono, width: 64, padding: 4 }}
          />
        ) : null}
        <BasisTag effective={effective} help={descriptor.help} />
      </div>
    );
  }
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <NumberField
        value={days ?? 0}
        digits={0}
        rules={{ min: 0, max: 365, integer: true, unit: "days" }}
        onCommit={(next) => onChange(next)}
        ariaLabel={descriptor.label}
        style={{ ...mono, width: 64, padding: 4 }}
      />
      <span style={{ fontSize: 12, color: C.graphite }}>days</span>
      <BasisTag effective={effective} help={descriptor.help} />
    </div>
  );
}

/** Subheadings of the Advanced days-of-stock list, in this order. */
const STOCK_GROUP_ORDER = ["measured", "benchmark", "assumption", "placeholder"] as const;
type StockGroup = (typeof STOCK_GROUP_ORDER)[number];

/** The rule's own basis decides its group, so a value you edit stays where it was. */
function stockGroupOf(descriptor: SettingDescriptor): StockGroup {
  const basis = descriptor.stock?.basis;
  return basis === "measured" || basis === "benchmark" || basis === "placeholder" ? basis : "assumption";
}

const SUB_CHOICES = [0, 0.25, 0.5];

function SubstitutionControl({
  descriptor,
  effective,
  onChange,
}: {
  descriptor: SettingDescriptor;
  effective: EffectiveSetting | undefined;
  onChange(value: SettingValue): void;
}): JSX.Element {
  const value = valueOf(effective);
  const share = typeof value === "number" ? value : null;
  const main = share !== null && SUB_CHOICES.some((choice) => Math.abs(choice - share) < 1e-9);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {SUB_CHOICES.map((choice) => (
          <button
            key={choice}
            type="button"
            aria-pressed={share !== null && Math.abs(choice - share) < 1e-9}
            onClick={() => onChange(choice)}
            style={{
              padding: "5px 12px",
              fontSize: 12,
              borderRadius: 3,
              cursor: "pointer",
              border: `1px solid ${share !== null && Math.abs(choice - share) < 1e-9 ? C.cobalt : C.silver}`,
              background: share !== null && Math.abs(choice - share) < 1e-9 ? C.cobalt : C.paper,
              color: share !== null && Math.abs(choice - share) < 1e-9 ? "#fff" : C.graphite,
            }}
          >
            {percentText(choice)}
          </button>
        ))}
        <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span style={{ fontSize: 12, color: C.graphite }}>{SETTINGS_TEXT.custom}</span>
          <NumberField
            value={main || share === null ? 0 : Math.round(share * 100)}
            digits={0}
            rules={{ min: 0, max: 100, integer: true }}
            onCommit={(pct) => onChange(pct / 100)}
            ariaLabel={`${descriptor.label} custom`}
            style={{ ...mono, width: 56, padding: 4 }}
          />
          <span style={{ ...mono, fontSize: 12 }}>%</span>
        </span>
      </div>
      <p style={{ margin: 0, fontSize: 11.5, color: C.graphite }}>{SUBSTITUTION_NOTE}</p>
    </div>
  );
}

function CapControl({
  descriptor,
  effective,
  onChange,
}: {
  descriptor: SettingDescriptor;
  effective: EffectiveSetting | undefined;
  onChange(value: SettingValue): void;
}): JSX.Element {
  const value = valueOf(effective);
  const isSteps = descriptor.id === "caps.maxSteps";
  const selectValue = isSteps ? (value === null ? "none" : String(value)) : String(value);
  return (
    <select
      aria-label={descriptor.label}
      value={selectValue}
      onChange={(event) => {
        const next = event.target.value;
        if (next === "none") onChange(null);
        else onChange(Number(next));
      }}
      style={{ ...fieldStyle, width: "auto", minWidth: 180 }}
    >
      {(descriptor.options ?? []).map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

function PairRow({
  descriptor,
  effective,
  onChange,
  kind,
}: {
  descriptor: SettingDescriptor;
  effective: EffectiveSetting | undefined;
  onChange(value: SettingValue): void;
  kind: "percent" | "days";
}): JSX.Element {
  const value = valueOf(effective);
  const number = typeof value === "number" ? value : 0;
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "4px 0", borderTop: `1px solid ${C.silver}` }}>
      <span style={{ fontSize: 12 }}>{descriptor.label}</span>
      <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
        <NumberField
          value={kind === "percent" ? Math.round(number * 100) : number}
          digits={0}
          rules={kind === "percent" ? { min: 0, max: 100, integer: true } : { min: 0, max: 365, integer: true, unit: "days" }}
          onCommit={(next) => onChange(kind === "percent" ? next / 100 : next)}
          ariaLabel={descriptor.label}
          style={{ ...mono, width: 56, padding: 4 }}
        />
        <span style={{ ...mono, fontSize: 11 }}>{kind === "percent" ? "%" : "days"}</span>
        <BasisTag effective={effective} help={descriptor.help} />
      </span>
    </div>
  );
}

export function ScenarioSettings({ meta, scenario, client, onRun, onClose, busy }: ScenarioSettingsProps): JSX.Element {
  const [data, setData] = useState<ScenarioSettings | null>(null);
  const [preview, setPreview] = useState<SettingsPreview | null>(null);
  const [patch, setPatch] = useState<SettingPatch>({});
  const [name, setName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [newSupplier, setNewSupplier] = useState(meta.sectors[0]?.code ?? "");
  const [newBuyer, setNewBuyer] = useState(meta.sectors[1]?.code ?? meta.sectors[0]?.code ?? "");
  // The small-ripple dialog, once per browser, when the user picks an industry
  // that sells nothing or under USD 100M a year to industries abroad (run B2, B1).
  const [smallRipple, setSmallRipple] = useState<{ id: string; abroadUsd: number } | null>(null);
  const pickedSource = typeof patch["shock.source"] === "string" ? patch["shock.source"] : null;
  useEffect(() => {
    const exposure = preview?.exposure;
    if (!pickedSource || !exposure || exposure.kind !== "industry" || preview?.shock.kind !== "industry") return;
    if (preview.shock.source !== pickedSource || exposure.abroadUsd >= SMALL_ABROAD_USD || readFlag(SMALL_RIPPLE_SEEN_KEY)) return;
    writeFlag(SMALL_RIPPLE_SEEN_KEY);
    setSmallRipple({ id: pickedSource, abroadUsd: exposure.abroadUsd });
  }, [pickedSource, preview]);

  useEffect(() => {
    let alive = true;
    setData(null);
    setPreview(null);
    setPatch({});
    setName(null);
    setLoadError(null);
    client
      .getSettings(scenario.id)
      .then((next) => alive && setData(next))
      .catch((cause: unknown) => alive && setLoadError(cause instanceof Error ? cause.message : "Could not load settings."));
    return () => {
      alive = false;
    };
  }, [client, scenario.id]);

  const patchKey = useMemo(() => JSON.stringify(patch), [patch]);
  useEffect(() => {
    if (!data) return undefined;
    if (Object.keys(patch).length === 0) {
      setPreview(null);
      setError(null);
      return undefined;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      client
        .previewSettings(scenario.id, patch)
        .then((next) => {
          if (!alive) return;
          setPreview(next);
          setError(null);
        })
        .catch((cause: unknown) => {
          if (alive) setError(cause instanceof Error ? cause.message : "Could not preview these settings.");
        });
    }, 200);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
    // The patch is compared by its JSON so a new object with the same values does not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, client, scenario.id, patchKey]);

  if (loadError) {
    return (
      <div className="settings-backdrop" onClick={onClose}>
        <aside className="settings-sheet" role="dialog" aria-label={SETTINGS_TEXT.title} onClick={(event) => event.stopPropagation()}>
          <p className="error-text">{loadError}</p>
        </aside>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="settings-backdrop" onClick={onClose}>
        <aside className="settings-sheet" role="dialog" aria-label={SETTINGS_TEXT.title} onClick={(event) => event.stopPropagation()}>
          <p style={{ color: C.graphite }}>{SETTINGS_TEXT.loading}</p>
        </aside>
      </div>
    );
  }

  const effective = preview?.effective ?? data.effective;
  const effectiveById = new Map(effective.map((setting) => [setting.id, setting]));
  const shock = preview?.shock ?? scenario.shock;
  const descriptors = data.schema;
  const byId = new Map(descriptors.map((descriptor) => [descriptor.id, descriptor]));
  const inSection = (section: SettingSection): SettingDescriptor[] =>
    descriptors.filter((descriptor) => descriptor.section === section && descriptor.applies);
  const effectiveName = name ?? preview?.name ?? data.name;
  const criticalToggles = inSection("questions").filter((descriptor) => descriptor.type === "boolean");
  const inputWord = shockedInputNoun(shock, meta.sectors, meta.products);
  const countryList = metaCountryList(meta.countries);

  const set = (id: string, value: SettingValue): void => setPatch((current) => ({ ...current, [id]: value }));
  const resetSection = (section: SettingSection): void => setPatch((current) => mergePatch(current, resetPatchForSchema(data.schema, section)));

  const shockSource = shock.kind === "industry" ? splitIndustryId(shock.source) : null;
  const product = shock.kind === "product" ? meta.products.find((entry) => entry.hs6 === shock.product) : undefined;
  // Trade abroad of the chosen shock: a cut to exports can only pass on what is sold abroad.
  const exposure = preview ? (preview.exposure ?? null) : (data.exposure ?? null);
  const exposureWarning = exposure ? exposureNote(exposure) : null;
  // The patch wins over the preview: an empty list keeps the country list open
  // (the preview refuses it until one country is ticked) instead of snapping back to all.
  const patchedDestinations = patch["shock.destinations"];
  const destinationValue =
    patchedDestinations !== undefined ? patchedDestinations : valueOf(effectiveById.get("shock.destinations"));
  const destinations: "all" | string[] =
    destinationValue === "all" || destinationValue === null
      ? "all"
      : Array.isArray(destinationValue)
        ? destinationValue.filter((code): code is string => typeof code === "string")
        : "all";

  const renderStock = (descriptor: SettingDescriptor): JSX.Element => (
    <Row key={descriptor.id} label={descriptor.label} help={descriptor.help}>
      <StockControl descriptor={descriptor} effective={effectiveById.get(descriptor.id)} onChange={(value) => set(descriptor.id, value)} />
    </Row>
  );
  // Advanced lists about 60 rules: one line each, label left, value right.
  const renderStockLine = (descriptor: SettingDescriptor): JSX.Element => (
    <div
      key={descriptor.id}
      title={descriptor.help}
      style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "3px 0", borderTop: `1px solid ${C.silver}` }}
    >
      <span style={{ fontSize: 12 }}>{descriptor.label}</span>
      <StockControl descriptor={descriptor} effective={effectiveById.get(descriptor.id)} onChange={(value) => set(descriptor.id, value)} />
    </div>
  );

  return (
    <div className="settings-backdrop" onClick={onClose}>
      <aside
        className="settings-sheet"
        role="dialog"
        aria-label={SETTINGS_TEXT.title}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="settings-sheet-head">
          <div>
            <h2>{SETTINGS_TEXT.title}</h2>
            <p className="settings-name">{effectiveName}</p>
          </div>
          <button type="button" className="icon-button" aria-label={SETTINGS_TEXT.close} onClick={onClose}>
            {"\u00D7"}
          </button>
        </div>

        <div className="settings-sheet-body">
          <section>
            <SectionHead section="shock" onReset={() => resetSection("shock")} />
            <Row label="What is cut" help={byId.get("shock.source")?.help}>
              {shock.kind === "industry" && shockSource ? (
                <div style={{ display: "flex", gap: 8 }}>
                  <select
                    aria-label="Shock country"
                    value={shockSource.country}
                    onChange={(event) => set("shock.source", `${event.target.value}_${shockSource.sector}`)}
                    style={{ ...fieldStyle, flex: 1 }}
                  >
                    <CountryOptions list={countryList} />
                  </select>
                  <select
                    aria-label="Shock industry"
                    value={shockSource.sector}
                    onChange={(event) => set("shock.source", `${shockSource.country}_${event.target.value}`)}
                    style={{ ...fieldStyle, flex: 1 }}
                  >
                    {meta.sectors.map((sector) => (
                      <option key={sector.code} value={sector.code}>
                        {sector.shortName} ({sector.code})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div style={{ display: "flex", gap: 8 }}>
                  <select
                    aria-label="Exporter"
                    value={shock.kind === "product" ? shock.exporter : ""}
                    onChange={(event) => set("shock.exporter", event.target.value)}
                    style={{ ...fieldStyle, flex: 1 }}
                  >
                    <CountryOptions list={countryList} />
                  </select>
                  <select
                    aria-label="Product"
                    value={shock.kind === "product" ? shock.product : ""}
                    onChange={(event) => set("shock.product", event.target.value)}
                    style={{ ...fieldStyle, flex: 1 }}
                  >
                    {meta.products.map((entry) => (
                      <option key={entry.hs6} value={entry.hs6}>
                        {entry.name} ({entry.hs6})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {exposure ? (
                <div aria-live="polite">
                  <p className="settings-exposure">{exposureLine(exposure, product?.noun)}</p>
                  {exposureWarning ? <p className="settings-exposure-note">{exposureWarning}</p> : null}
                </div>
              ) : null}
            </Row>

            <Row label="How much is cut" help={byId.get("shock.cut")?.help}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <input
                  aria-label="Cut slider"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(Number(valueOf(effectiveById.get("shock.cut"))) * 100) || 0}
                  onChange={(event) => set("shock.cut", Number(event.target.value) / 100)}
                  style={{ flex: 1, accentColor: C.cobalt }}
                />
                <NumberField
                  value={Math.round(Number(valueOf(effectiveById.get("shock.cut"))) * 1000) / 10 || 0}
                  digits={1}
                  rules={{ min: 0, max: 100 }}
                  onCommit={(pct) => set("shock.cut", pct / 100)}
                  ariaLabel="Cut percent"
                  style={{ ...mono, width: 64, padding: 4 }}
                />
                <span style={{ ...mono, fontSize: 12 }}>%</span>
              </div>
            </Row>

            <Row label="Where to" help={byId.get("shock.destinations")?.help}>
              <div style={{ display: "flex", gap: 16, fontSize: 12 }}>
                <label>
                  <input type="radio" name="settings-dest" checked={destinations === "all"} onChange={() => set("shock.destinations", "all")} />{" "}
                  {SETTINGS_TEXT.allCountries}
                </label>
                <label>
                  <input
                    type="radio"
                    name="settings-dest"
                    checked={destinations !== "all"}
                    onChange={() => set("shock.destinations", destinations === "all" ? [] : destinations)}
                  />{" "}
                  {SETTINGS_TEXT.chooseCountries}
                </label>
              </div>
              {destinations !== "all" ? (
                <div style={{ maxHeight: 150, overflowY: "auto", border: `1px solid ${C.silver}`, borderRadius: 3, padding: 6 }}>
                  {(() => {
                    const shocked = shock.kind === "industry" ? shockSource?.country : shock.exporter;
                    const groups = groupCountries(countryList.filter((country) => country.code !== shocked));
                    const box = (country: CountryLike): JSX.Element => (
                      <label key={country.code} style={{ display: "flex", gap: 6, fontSize: 12, padding: "2px 0" }}>
                        <input
                          type="checkbox"
                          checked={destinations.includes(country.code)}
                          onChange={() =>
                            set(
                              "shock.destinations",
                              destinations.includes(country.code)
                                ? destinations.filter((code) => code !== country.code)
                                : [...destinations, country.code],
                            )
                          }
                        />
                        {country.name}
                      </label>
                    );
                    return (
                      <>
                        {groups.countries.map(box)}
                        {groups.regions.length > 0 ? (
                          <p className="picker-group-label">{COUNTRY_PICKER_TEXT.regions}</p>
                        ) : null}
                        {groups.regions.map(box)}
                      </>
                    );
                  })()}
                </div>
              ) : null}
            </Row>

            <Row label="How long it lasts" help={byId.get("shock.durationDays")?.help}>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <NumberField
                  value={Number(valueOf(effectiveById.get("shock.durationDays"))) || 0}
                  digits={0}
                  rules={{ min: 1, max: 3650, integer: true, unit: "days" }}
                  onCommit={(next) => set("shock.durationDays", next)}
                  ariaLabel="Duration in days"
                  style={{ ...mono, width: 88, padding: 4 }}
                />
                <span style={{ fontSize: 12, color: C.graphite }}>days</span>
              </div>
            </Row>
          </section>

          <section>
            <SectionHead section="questions" onReset={() => resetSection("questions")} />
            {inSection("questions").filter((descriptor) => descriptor.type === "stock").map(renderStock)}
            {criticalToggles.length > 0 ? (
              <div style={{ marginBottom: 12 }}>
                <span style={{ fontSize: 12, color: C.ink, fontWeight: 500 }}>{criticalQuestionText(inputWord)}</span>
                {criticalToggles.map((descriptor) => (
                  <label key={descriptor.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, padding: "4px 0" }}>
                    <input
                      type="checkbox"
                      checked={valueOf(effectiveById.get(descriptor.id)) === true}
                      onChange={(event) => set(descriptor.id, event.target.checked)}
                      style={{ accentColor: C.cobalt }}
                    />
                    {descriptor.label}
                  </label>
                ))}
              </div>
            ) : null}
            {inSection("questions")
              .filter((descriptor) => descriptor.group === "substitution.input")
              .map((descriptor) => (
                <Row key={descriptor.id} label={descriptor.label} help={descriptor.help}>
                  <SubstitutionControl
                    descriptor={descriptor}
                    effective={effectiveById.get(descriptor.id)}
                    onChange={(value) => set(descriptor.id, value)}
                  />
                </Row>
              ))}
          </section>

          <section>
            <details open={advancedOpen} onToggle={(event) => setAdvancedOpen((event.target as HTMLDetailsElement).open)} className="settings-advanced">
              <summary style={{ ...labelStyle, cursor: "pointer", marginBottom: 8 }}>{SECTION_TITLES.advanced}</summary>
              <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
                <button type="button" onClick={() => resetSection("advanced")} style={{ fontSize: 11, padding: "2px 8px", border: `1px solid ${C.silver}`, background: C.paper, borderRadius: 3, cursor: "pointer" }}>
                  {SETTINGS_TEXT.resetSection}
                </button>
              </div>
              <p style={{ margin: "0 0 10px", fontSize: 11.5, color: C.graphite }}>{SETTINGS_TEXT.advancedNote}</p>

              <div style={{ marginBottom: 12 }}>
                <p style={{ ...labelStyle }} title={TERMS.daysOfStock.tip}>
                  {SETTINGS_TEXT.stockList}
                </p>
                {STOCK_GROUP_ORDER.map((basis) => {
                  const lines = inSection("advanced").filter(
                    (descriptor) => descriptor.group === "stock.other" && stockGroupOf(descriptor) === basis,
                  );
                  if (lines.length === 0) return null;
                  return (
                    <div key={basis} className="stock-group">
                      <p className="stock-group-label" title={STOCK_BASIS_TEXT[basis].tip}>
                        {STOCK_BASIS_TEXT[basis].tag}
                      </p>
                      {lines.map(renderStockLine)}
                    </div>
                  );
                })}
              </div>

              {inSection("advanced").filter((descriptor) => descriptor.group === "critical.other").length > 0 ? (
                <div style={{ marginBottom: 12 }}>
                  <p style={{ ...labelStyle }}>{SETTINGS_TEXT.criticalPairs}</p>
                  {inSection("advanced")
                    .filter((descriptor) => descriptor.group === "critical.other")
                    .map((descriptor) => (
                      <label key={descriptor.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, padding: "3px 0" }}>
                        <input
                          type="checkbox"
                          checked={valueOf(effectiveById.get(descriptor.id)) === true}
                          onChange={(event) => set(descriptor.id, event.target.checked)}
                          style={{ accentColor: C.cobalt }}
                        />
                        {descriptor.label}
                      </label>
                    ))}
                </div>
              ) : null}

              {inSection("advanced").some((descriptor) => descriptor.group === "substitution.pair") ? (
                <div style={{ marginBottom: 12 }}>
                  <p style={{ ...labelStyle }}>{SETTINGS_TEXT.substitutionPairs}</p>
                  {inSection("advanced")
                    .filter((descriptor) => descriptor.group === "substitution.pair")
                    .map((descriptor) => (
                      <PairRow
                        key={descriptor.id}
                        descriptor={descriptor}
                        effective={effectiveById.get(descriptor.id)}
                        onChange={(value) => set(descriptor.id, value)}
                        kind="percent"
                      />
                    ))}
                </div>
              ) : null}

              {inSection("advanced").filter((descriptor) => descriptor.group === "endUse").length > 0 ? (
                <div style={{ marginBottom: 12 }}>
                  <p style={{ ...labelStyle }} title={TERMS.endUse.tip}>
                    {TERMS.endUse.label}
                  </p>
                  <p style={{ margin: "0 0 6px", fontSize: 11.5, color: C.graphite }}>{SETTINGS_TEXT.endUseNote}</p>
                  {inSection("advanced")
                    .filter((descriptor) => descriptor.group === "endUse")
                    .map((descriptor) => (
                      <PairRow
                        key={descriptor.id}
                        descriptor={descriptor}
                        effective={effectiveById.get(descriptor.id)}
                        onChange={(value) => set(descriptor.id, value)}
                        kind="percent"
                      />
                    ))}
                </div>
              ) : null}

              <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 12 }}>
                <p style={{ ...labelStyle, margin: 0 }}>{SETTINGS_TEXT.tracingCaps}</p>
                {inSection("advanced")
                  .filter((descriptor) => descriptor.group === "caps")
                  .map((descriptor) => (
                    <Row key={descriptor.id} label={descriptor.label} help={descriptor.help}>
                      <CapControl
                        descriptor={descriptor}
                        effective={effectiveById.get(descriptor.id)}
                        onChange={(value) => set(descriptor.id, value)}
                      />
                    </Row>
                  ))}
              </div>

              <div style={{ borderTop: `1px solid ${C.silver}`, paddingTop: 10 }}>
                <p style={{ ...labelStyle }}>{SETTINGS_TEXT.addCritical}</p>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <select aria-label="Critical supplier" value={newSupplier} onChange={(event) => setNewSupplier(event.target.value)} style={{ ...fieldStyle, flex: "1 1 120px", minWidth: 0 }}>
                    {meta.sectors.map((sector) => (
                      <option key={sector.code} value={sector.code}>
                        {sector.name} ({sector.code})
                      </option>
                    ))}
                  </select>
                  <select aria-label="Critical buyer" value={newBuyer} onChange={(event) => setNewBuyer(event.target.value)} style={{ ...fieldStyle, flex: "1 1 120px", minWidth: 0 }}>
                    {meta.sectors.map((sector) => (
                      <option key={sector.code} value={sector.code}>
                        {sector.name} ({sector.code})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={newSupplier === newBuyer}
                    onClick={() => set(`critical.${newSupplier}.${newBuyer}`, true)}
                    style={{ padding: "6px 12px", fontSize: 12, borderRadius: 3, border: 0, background: newSupplier === newBuyer ? C.silver : C.cobalt, color: "#fff", cursor: newSupplier === newBuyer ? "not-allowed" : "pointer" }}
                  >
                    {SETTINGS_TEXT.add}
                  </button>
                </div>
              </div>
            </details>
          </section>

          <section>
            <p style={{ ...labelStyle }}>{SETTINGS_TEXT.changes}</p>
            {error ? (
              <p role="alert" style={{ color: C.vermilion, fontSize: 12, margin: 0 }}>
                {error}
              </p>
            ) : preview && preview.changes.length > 0 ? (
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: C.ink }}>
                {preview.changes.map((change) => (
                  <li key={change}>{change}</li>
                ))}
              </ul>
            ) : (
              <p style={{ margin: 0, fontSize: 12, color: C.graphite }}>{SETTINGS_TEXT.noChanges}</p>
            )}
          </section>
        </div>

        <div className="settings-sheet-foot">
          <label style={{ ...mono, fontSize: 11, color: C.graphite, display: "flex", alignItems: "center", gap: 6, flex: 1 }}>
            {SETTINGS_TEXT.savesAs}
            <input
              aria-label="New scenario name"
              value={effectiveName}
              onChange={(event) => setName(event.target.value)}
              style={{ ...fieldStyle, ...mono, flex: 1, minWidth: 0 }}
            />
          </label>
          <button
            type="button"
            onClick={() =>
              setPatch((current) => ({
                ...current,
                ...resetPatchForSchema(data.schema, "shock"),
                ...resetPatchForSchema(data.schema, "questions"),
                ...resetPatchForSchema(data.schema, "advanced"),
              }))
            }
            style={{ padding: "8px 10px", border: `1px solid ${C.silver}`, background: C.paper, borderRadius: 3, cursor: "pointer", fontSize: 11 }}
          >
            {SETTINGS_TEXT.resetAll}
          </button>
          <button
            type="button"
            onClick={onClose}
            style={{ padding: "8px 14px", border: `1px solid ${C.ink}`, background: C.paper, borderRadius: 3, cursor: "pointer", fontSize: 13 }}
          >
            {SETTINGS_TEXT.cancel}
          </button>
          <button
            type="button"
            disabled={busy || error !== null}
            onClick={() => {
              const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
              void onRun(effectiveName, patch, runId);
            }}
            style={{ padding: "8px 18px", border: 0, background: busy || error !== null ? C.silver : C.cobalt, color: "#fff", borderRadius: 3, cursor: busy || error !== null ? "not-allowed" : "pointer", fontSize: 13 }}
          >
            {busy ? SETTINGS_TEXT.running : SETTINGS_TEXT.run}
          </button>
        </div>
        <p style={{ margin: 0, padding: "0 20px 12px", fontSize: 11, color: C.graphite }}>{SETTINGS_TEXT.runHelp}</p>
      </aside>
      {smallRipple ? (
        <SmallRippleDialog
          industry={industryName(meta, smallRipple.id)}
          abroadUsd={smallRipple.abroadUsd}
          labelOf={(id) => industryName(meta, id)}
          onSuggestion={(id) => {
            setSmallRipple(null);
            set("shock.source", id);
          }}
          onPickAnother={() => {
            setSmallRipple(null);
            setPatch((current) => {
              const { ["shock.source"]: _dropped, ...rest } = current;
              void _dropped;
              return rest;
            });
          }}
          onRunAnyway={() => setSmallRipple(null)}
        />
      ) : null}
    </div>
  );
}

export default ScenarioSettings;