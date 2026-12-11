import type { JSX } from "react";
import { C, labelStyle, mono, tagStyle } from "../panelStyles.js";
import type { BiasDirection, DataMethod, GlossaryEntry, HowCalculated, Limitation } from "../../content/learn.js";

export type LearnSection = "limitations" | "how" | "data" | "glossary";

export interface LearnPanelProps {
  section: LearnSection;
  limitations: Limitation[];
  how: HowCalculated;
  data: DataMethod;
  glossary: GlossaryEntry[];
}

const BIAS_LABEL: Record<BiasDirection, string> = {
  overstates: "Overstates the loss",
  understates: "Understates the loss",
  "either way": "Could go either way",
  missing: "Not in the data",
};

const th = { ...labelStyle, textAlign: "left" as const, padding: "6px 10px", borderBottom: `1px solid ${C.ink}` };
const td = { padding: "8px 10px", borderBottom: `1px solid ${C.silver}`, fontSize: 13, verticalAlign: "top" as const };

/** Learn panels (S11): one section at a time. */
export function LearnPanel({ section, limitations, how, data, glossary }: LearnPanelProps): JSX.Element {
  const h = (text: string): JSX.Element => <h2 style={{ fontSize: 18, fontWeight: 500, margin: "0 0 12px" }}>{text}</h2>;
  return (
    <div style={{ color: C.ink, maxWidth: 780 }}>
      {section === "limitations" && (
        <>
          {h("Limitations")}
          {limitations.map((l) => (
            <article key={l.id} style={{ padding: "12px 0", borderTop: `1px solid ${C.silver}` }}>
              <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                <h3 style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>{l.title}</h3>
                <span style={{ ...tagStyle, background: C.tint, color: C.darkCobalt }}>Bias: {BIAS_LABEL[l.bias]}</span>
              </div>
              <p style={{ margin: "4px 0", fontSize: 14 }}>{l.text}</p>
              <p style={{ margin: 0, fontSize: 13, color: C.graphite }}>{l.biasText}</p>
            </article>
          ))}
        </>
      )}
      {section === "how" && (
        <>
          {h(how.title)}
          <ol style={{ paddingLeft: 20, margin: 0 }}>
            {how.sections.map((s) => (
              <li key={s.title} style={{ padding: "6px 0" }}>
                <strong style={{ fontWeight: 600 }}>{s.title}.</strong> <span style={{ fontSize: 14 }}>{s.text}</span>
              </li>
            ))}
          </ol>
          {how.notes.length > 0 && (
            <ul style={{ ...mono, fontSize: 12, color: C.graphite, paddingLeft: 18 }}>
              {how.notes.map((n) => <li key={n}>{n}</li>)}
            </ul>
          )}
        </>
      )}
      {section === "data" && (
        <>
          {h(data.title)}
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr><th style={th}>Source</th><th style={th}>Detail</th><th style={th}>Licence</th></tr></thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.item}><td style={{ ...td, fontWeight: 600 }}>{r.item}</td><td style={td}>{r.detail}</td><td style={td}>{r.licence}</td></tr>
              ))}
            </tbody>
          </table>
          <ul style={{ fontSize: 13, paddingLeft: 18, marginTop: 12 }}>
            {data.notes.map((n) => <li key={n} style={{ padding: "2px 0" }}>{n}</li>)}
          </ul>
        </>
      )}
      {section === "glossary" && (
        <>
          {h("Glossary")}
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr><th style={th}>Term</th><th style={th}>Definition</th><th style={th}>Example</th></tr></thead>
            <tbody>
              {glossary.map((g) => (
                <tr key={g.term}><td style={{ ...td, fontWeight: 600, whiteSpace: "nowrap" }}>{g.term}</td><td style={td}>{g.meaning}</td><td style={{ ...td, color: C.graphite }}>{g.example}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
