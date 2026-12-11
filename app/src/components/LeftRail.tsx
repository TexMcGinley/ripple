import { useState, type JSX } from "react";
import type { Meta, PresetInfo, ScenarioMeta } from "@ripple/shared";
import { FILE_TEXT, INTRO_TEXT, deleteDialogTitle, deleteFileLabel, exportFileLabel } from "@ripple/shared";
import { useAppActions } from "../store/app-store";
import { ConfirmDialog } from "./ConfirmDialog";
import { hasPresetCard } from "../content/presets";
import { fixShortName, fixesOf } from "../lib/compare";

function LockIcon() {
  return (
    <svg className="lock-icon" width="12" height="14" viewBox="0 0 12 14" aria-hidden="true">
      <rect x="1.5" y="6" width="9" height="6.5" rx="1" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path d="M3.5 6V4a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M7 2v7M4 6.5L7 9.5l3-3M3 11.5h8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true">
      <path d="M2.5 3.5h9M5.5 3.5V2.5h3v1M4 3.5l.5 8h5l.5-8" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export interface LeftRailProps {
  meta: Meta;
  scenarios: ScenarioMeta[];
  current: ScenarioMeta | null;
  /** Headline and fact line per preset id, from content/presets.ts. */
  presetText: Record<string, { headline: string; factLine: string; codeLine: string }>;
  collapsed: boolean;
  onToggle(): void;
  onSelectPreset(preset: PresetInfo): void;
  onSelectScenario(scenario: ScenarioMeta): void;
  /** Delete a user scenario after the user confirms. Presets hide this action. */
  onDeleteScenario(scenario: ScenarioMeta): void;
  /** Download a scenario store (presets included). */
  onExportScenario(scenario: ScenarioMeta): void;
  onReplayIntro(): void;
  /** "+ New scenario": the Build my own shock wizard. */
  onNewScenario(): void;
}

export function LeftRail({
  meta,
  scenarios,
  current,
  presetText,
  collapsed,
  onToggle,
  onSelectPreset,
  onSelectScenario,
  onDeleteScenario,
  onExportScenario,
  onReplayIntro,
  onNewScenario,
}: LeftRailProps) {
  const actions = useAppActions();
  const [deleting, setDeleting] = useState<ScenarioMeta | null>(null);

  if (collapsed) {
    return (
      <div className="rail-collapsed">
        <button type="button" className="icon-button" onClick={onToggle} aria-label="Expand presets">
          ›
        </button>
        <span className="rail-collapsed-label">Presets</span>
      </div>
    );
  }

  const learnLinks: { label: string; onClick: () => void }[] = [
    { label: "Limitations", onClick: () => actions.openLearn("limitations") },
    { label: "How it's calculated", onClick: () => actions.openLearn("how") },
    { label: "Data and method", onClick: () => actions.openLearn("data") },
    { label: "Glossary", onClick: () => actions.openLearn("glossary") },
    { label: INTRO_TEXT.replay, onClick: onReplayIntro },
  ];

  // Fix files sit under their baseline, by short name (run B2.1, P2); a fix whose baseline is gone stays on its own.
  const isNestedFix = (scenario: ScenarioMeta) =>
    !scenario.preset && scenario.parentId !== null && scenario.fix !== null && scenarios.some((entry) => entry.id === scenario.parentId);
  const presetFiles = scenarios.filter((scenario) => scenario.preset);
  const userFiles = scenarios.filter((scenario) => !scenario.preset && !isNestedFix(scenario));

  const renderFileRow = (scenario: ScenarioMeta, nested = false): JSX.Element => {
    const selected = current?.id === scenario.id;
    const fixes = nested ? [] : fixesOf(scenarios, scenario.id);
    return (
      <div key={scenario.id} className={nested ? "file-entry file-entry-fix" : "file-entry"}>
        <div className={selected ? "file-row current" : "file-row"}>
          <span className="file-dot" aria-hidden="true" />
          <button
            type="button"
            className="file-name"
            onClick={() => onSelectScenario(scenario)}
            aria-pressed={selected}
            title={scenario.file}
          >
            {nested && scenario.fix ? <span className="file-fix-name">{fixShortName(scenario.fix, meta)}</span> : <span className="mono">{scenario.file}</span>}
          </button>
          <span className="file-actions">
            <button
              type="button"
              className="icon-button"
              aria-label={exportFileLabel(scenario.file)}
              title={FILE_TEXT.exportTitle}
              onClick={() => onExportScenario(scenario)}
            >
              <DownloadIcon />
            </button>
            {scenario.preset ? null : (
              <button
                type="button"
                className="icon-button"
                aria-label={deleteFileLabel(scenario.file)}
                title={FILE_TEXT.deleteTitle}
                onClick={() => setDeleting(scenario)}
              >
                <TrashIcon />
              </button>
            )}
          </span>
        </div>
        {fixes.map((fix) => renderFileRow(fix, true))}
      </div>
    );
  };

  return (
    <div className="rail">
      <div className="rail-heading">
        <span className="section-title">Presets</span>
        <button type="button" className="icon-button" onClick={onToggle} aria-label="Collapse presets">
          ‹
        </button>
      </div>

      <div className="rail-section">
        {meta.presets.filter((preset) => hasPresetCard(preset.id)).map((preset) => {
          const selected = current !== null && (current.id === preset.id || current.file === preset.file);
          return (
            <button
              key={preset.id}
              type="button"
              className={selected ? "preset-card selected" : "preset-card"}
              onClick={() => onSelectPreset(preset)}
              aria-pressed={selected}
            >
              <span className="preset-title">{preset.title}</span>
              <span className="preset-code mono">{presetText[preset.id]?.codeLine ?? preset.codeLine}</span>
              <span className="preset-headline">{presetText[preset.id]?.headline ?? preset.headline}</span>
              <span className="preset-fact">{presetText[preset.id]?.factLine ?? preset.factLine}</span>
            </button>
          );
        })}
        <button type="button" className="new-scenario" onClick={onNewScenario}>
          + New scenario
        </button>
      </div>

      <div className="rail-section">
        <span className="section-title">Scenarios · Relate files</span>
        <div className="file-row">
          <LockIcon />
          <span className="mono">{meta.baseFile.split("/").pop() ?? "base.rl"}</span>
          <span className="file-never">never edited</span>
        </div>
        <div className="file-group-label">Preset files</div>
        {presetFiles.map((scenario) => renderFileRow(scenario))}
        {userFiles.length > 0 ? (
          <>
            <div className="file-group-label">Your files</div>
            {userFiles.map((scenario) => renderFileRow(scenario))}
          </>
        ) : null}
      </div>

      <div className="rail-section">
        <span className="section-title">Learn</span>
        <div className="learn-list">
          {learnLinks.map((link) => (
            <button key={link.label} type="button" className="learn-link" onClick={link.onClick}>
              {link.label}
            </button>
          ))}
        </div>
      </div>

      {deleting && !deleting.preset ? (
        <ConfirmDialog
          title={deleteDialogTitle(deleting.file)}
          body={FILE_TEXT.deleteBody}
          confirmLabel={FILE_TEXT.deleteAction}
          cancelLabel={FILE_TEXT.cancel}
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            const target = deleting;
            setDeleting(null);
            onDeleteScenario(target);
          }}
        />
      ) : null}

    </div>
  );
}