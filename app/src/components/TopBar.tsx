import { useEffect, useRef, useState } from "react";
import { FIX_TEXT, LAYOUT_TEXT, destinationsText, formatShare, splitIndustryId } from "@ripple/shared";
import { MAX_FIXES, type CompareTarget } from "../lib/compare";
import type { Meta, ScenarioMeta } from "@ripple/shared";
import { middleEllipsis } from "../lib/text";
import { RippleLogo } from "./RippleLogo";
import type { ScenarioView } from "../store/app-store";
import type { ClientMode } from "../api/client";

interface SentenceToken {
  text: string;
  interactive?: boolean;
}

function countryName(iso3: string, meta: Meta): string {
  return meta.countries.find((country) => country.iso3 === iso3)?.name ?? iso3;
}

function sectorNoun(code: string, meta: Meta): string {
  return meta.sectors.find((sector) => sector.code === code)?.exportNoun ?? code;
}

function productNoun(hs6: string, meta: Meta): string {
  return meta.products.find((product) => product.hs6 === hs6)?.noun ?? "goods";
}

/**
 * Split the scenario sentence into readable segments: the four variable parts
 * are clickable tokens, the connecting words stay plain. The sentence text
 * itself comes from the shared helpers via ScenarioMeta.sentence.
 */
function sentenceTokens(scenario: ScenarioMeta, meta: Meta): SentenceToken[] {
  const shock = scenario.shock;
  let subject: string;
  let noun: string;
  if (shock.kind === "industry") {
    const { country, sector } = splitIndustryId(shock.source);
    subject = countryName(country, meta);
    noun = sectorNoun(sector, meta);
  } else {
    subject = countryName(shock.exporter, meta);
    noun = productNoun(shock.product, meta);
  }
  const destinations =
    shock.destinations === "all"
      ? "all countries"
      : destinationsText(shock.destinations.map((code) => countryName(code, meta)));
  return [
    { text: subject, interactive: true },
    { text: " cuts " },
    { text: noun, interactive: true },
    { text: " exports by " },
    { text: formatShare(shock.cut), interactive: true },
    { text: " to " },
    { text: destinations, interactive: true },
  ];
}

function FileIcon() {
  return (
    <svg width="13" height="15" viewBox="0 0 13 15" aria-hidden="true">
      <path
        d="M1 1.5h7l4 4v8H1z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path d="M8 1.5v4h4" fill="none" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

function FileChip({
  scenario,
  active,
  maxLength = 26,
}: {
  scenario: ScenarioMeta;
  active?: boolean;
  maxLength?: number;
}) {
  return (
    <span className={active ? "file-chip active" : "file-chip"} title={scenario.file}>
      <FileIcon />
      <span className="mono">{middleEllipsis(scenario.file, maxLength)}</span>
    </span>
  );
}

export interface TopBarLayout {
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  drawerOpen: boolean;
  onToggleLeft(): void;
  onToggleRight(): void;
  onToggleDrawer(): void;
}

function LayoutIcon({ kind }: { kind: "left" | "right" | "drawer" }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="1.5" y="2.5" width="13" height="11" rx="1" fill="none" stroke="currentColor" strokeWidth="1.2" />
      {kind === "left" ? <rect x="2.5" y="3.5" width="4" height="9" fill="currentColor" /> : null}
      {kind === "right" ? <rect x="9.5" y="3.5" width="4" height="9" fill="currentColor" /> : null}
      {kind === "drawer" ? <rect x="2.5" y="9.5" width="11" height="3" fill="currentColor" /> : null}
    </svg>
  );
}

function LayoutControls({ layout }: { layout: TopBarLayout }) {
  const buttons = [
    {
      kind: "left" as const,
      label: LAYOUT_TEXT.left,
      expanded: !layout.leftCollapsed,
      controls: "left",
      onToggle: layout.onToggleLeft,
    },
    {
      kind: "right" as const,
      label: LAYOUT_TEXT.right,
      expanded: !layout.rightCollapsed,
      controls: "right",
      onToggle: layout.onToggleRight,
    },
    {
      kind: "drawer" as const,
      label: LAYOUT_TEXT.drawer,
      expanded: layout.drawerOpen,
      controls: "drawer",
      onToggle: layout.onToggleDrawer,
    },
  ];
  return (
    <div className="layout-controls" role="group" aria-label="Panel layout">
      {buttons.map((button) => (
        <button
          key={button.kind}
          type="button"
          className="layout-button"
          aria-label={button.label}
          aria-pressed={button.expanded}
          aria-controls={button.controls}
          title={button.label}
          onClick={button.onToggle}
        >
          <LayoutIcon kind={button.kind} />
        </button>
      ))}
    </div>
  );
}

export interface TopBarProps {
  meta: Meta;
  /** The scenario in view (its file is the one chip). */
  scenario: ScenarioMeta;
  /** The baseline's fixes and comparison presets, for "Baseline | Fixes | Compare". */
  targets: CompareTarget[];
  chosenId: string | null;
  scenarioView: ScenarioView;
  mode: ClientMode;
  layout: TopBarLayout;
  /** True at three fixes: the fix button is disabled. */
  fixesFull: boolean;
  onSettings(): void;
  onTestFix(): void;
  onSwitchView(view: ScenarioView): void;
  onPickTarget(id: string): void;
}

/** "Fixes ▾": each fix by its short name, then comparison presets under a divider. */
function FixesMenu({
  targets,
  chosenId,
  active,
  onPick,
}: {
  targets: CompareTarget[];
  chosenId: string | null;
  active: boolean;
  onPick(id: string): void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", key);
    };
  }, [open]);
  const fixes = targets.filter((target) => target.kind === "fix");
  const presets = targets.filter((target) => target.kind === "preset");
  const item = (target: CompareTarget) => (
    <button
      key={target.id}
      type="button"
      role="menuitemradio"
      aria-checked={target.id === chosenId}
      className={target.id === chosenId ? "fixes-item active" : "fixes-item"}
      onClick={() => {
        setOpen(false);
        onPick(target.id);
      }}
    >
      {target.name}
    </button>
  );
  return (
    <div className="fixes-menu" ref={box}>
      <button
        type="button"
        className={active ? "active" : undefined}
        aria-pressed={active}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        data-tour="fixes-menu"
      >
        {FIX_TEXT.fixes} ▾
      </button>
      {open ? (
        <div className="fixes-list" role="menu" aria-label={FIX_TEXT.fixesMenu}>
          {fixes.length > 0 ? fixes.map(item) : <span className="fixes-empty">{FIX_TEXT.noFixes}</span>}
          {presets.length > 0 ? <div className="fixes-divider" role="separator" /> : null}
          {presets.map(item)}
          {/* At three fixes the reason shows in the menu too (run B2.1, P4). */}
          {fixes.length >= MAX_FIXES ? <div className="fixes-full">{FIX_TEXT.max}</div> : null}
        </div>
      ) : null}
    </div>
  );
}

export function TopBar({
  meta,
  scenario,
  targets,
  chosenId,
  scenarioView,
  mode,
  layout,
  fixesFull,
  onSettings,
  onTestFix,
  onSwitchView,
  onPickTarget,
}: TopBarProps) {
  const tokens = sentenceTokens(scenario, meta);
  const hasTargets = targets.length > 0;

  return (
    <header className="topbar">
      <RippleLogo variant="dark" size="small" height={22} className="topbar-logo" />

      <div className="sentence">
        {tokens.map((token, index) => (
          <span key={`${token.text}-${index}`} className="plain">
            {token.text}
          </span>
        ))}
      </div>

      <button type="button" className="edit-button" onClick={onSettings} data-tour="settings-button">
        Settings
      </button>

      <div className="topbar-spacer" />

      <div className="topbar-right">
        <LayoutControls layout={layout} />

        <FileChip scenario={scenario} maxLength={hasTargets ? 22 : 26} />

        {hasTargets ? (
          <div className="view-switch" role="group" aria-label="View">
            <button
              type="button"
              className={scenarioView === "baseline" ? "active" : undefined}
              aria-pressed={scenarioView === "baseline"}
              onClick={() => onSwitchView("baseline")}
            >
              {FIX_TEXT.baseline}
            </button>
            <FixesMenu targets={targets} chosenId={chosenId} active={scenarioView === "fix"} onPick={onPickTarget} />
            <button
              type="button"
              className={scenarioView === "compare" ? "active" : undefined}
              aria-pressed={scenarioView === "compare"}
              onClick={() => onSwitchView("compare")}
              data-tour="compare-button"
            >
              {FIX_TEXT.compare}
            </button>
          </div>
        ) : null}

        <button
          type="button"
          className="primary-button"
          onClick={onTestFix}
          disabled={fixesFull}
          title={fixesFull ? FIX_TEXT.max : undefined}
          aria-describedby={fixesFull ? "fixes-full-note" : undefined}
          data-tour="fix-button"
        >
          {FIX_TEXT.testButton}
        </button>
        {fixesFull ? (
          <span id="fixes-full-note" className="visually-hidden">
            {FIX_TEXT.max}
          </span>
        ) : null}
      </div>

      <span className="visually-hidden">Data source: {mode}</span>
    </header>
  );
}