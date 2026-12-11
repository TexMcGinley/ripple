import type { CSSProperties, JSX } from "react";
import type { ExportersResult } from "@ripple/shared";
import { formatShare } from "@ripple/shared";
import { C, labelStyle, mono } from "../panelStyles.js";

export const EXPORTERS_CAVEAT = "Export value is not spare capacity.";

const cell: CSSProperties = { padding: "8px 10px", borderBottom: `1px solid ${C.silver}`, fontSize: 13 };
const num: CSSProperties = { ...cell, ...mono, textAlign: "right" };

/** USD million with thousands separators: 3113.4 -> "3,113". */
export function usdMillion(usd: number): string {
  const m = usd / 1e6;
  return m.toLocaleString("en-US", { maximumFractionDigits: m >= 1000 ? 0 : 1, minimumFractionDigits: m >= 1000 ? 0 : 1 });
}

/** Shocked country first, then the top 10 others by value. */
export function visibleRows(data: ExportersResult): ExportersResult["rows"] {
  const shocked = data.rows.filter((r) => r.shocked);
  const others = data.rows.filter((r) => !r.shocked).sort((a, b) => b.valueUsd - a.valueUsd).slice(0, 10);
  return [...shocked, ...others];
}

/** Other exporters tab (S10). */
export function OtherExporters({ data }: { data: ExportersResult }): JSX.Element {
  const rows = visibleRows(data);
  const shockedValue = rows.find((r) => r.shocked)?.valueUsd ?? Math.max(...rows.map((r) => r.valueUsd), 1);
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.6fr) minmax(240px, 1fr)", gap: 24, color: C.ink }}>
      <div>
        <p style={labelStyle}>Exporters of HS {data.product}, {data.year}, with the shocked country first</p>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr style={{ color: C.graphite }}>
              <th style={{ ...cell, textAlign: "left", fontWeight: 400 }}>Exporter</th>
              <th style={{ ...num, fontFamily: "inherit", fontWeight: 400 }}>USD million</th>
              <th style={{ ...num, fontFamily: "inherit", fontWeight: 400 }}>World share</th>
              <th style={{ ...cell, textAlign: "left", fontWeight: 400 }}>Compared with the shocked country</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.iso3} style={{ background: r.shocked ? "#F5F3EF" : "transparent" }}>
                <td style={cell}>{r.name}{r.shocked ? " (shocked)" : ""}</td>
                <td style={num}>{usdMillion(r.valueUsd)}</td>
                <td style={num}>{formatShare(r.worldShare, 1)}</td>
                <td style={{ ...cell, width: "36%" }}>
                  <div aria-hidden style={{ height: 8, width: `${Math.max(1, (r.valueUsd / shockedValue) * 100)}%`, background: r.shocked ? C.ink : C.cobalt2 }} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div>
        <div style={{ background: "#F5F3EF", border: `1px solid ${C.silver}`, borderRadius: 4, padding: 12, fontSize: 14 }}>
          <strong style={{ fontWeight: 600 }}>{EXPORTERS_CAVEAT}</strong> These countries already sell this output to their own customers. The table shows who makes the product, not who could replace the shocked country.
        </div>
        <p style={{ fontSize: 14, margin: "12px 0" }}>{data.sentence}</p>
        <p style={{ ...mono, fontSize: 11, color: C.graphite }}>Source: {data.source}</p>
      </div>
    </div>
  );
}
