"""Parts 7 and 8: can industry-level ICIO tell the Nexperia and gallium stories?

Needs the BACI extracts from baci_extract_for_icio.py (b7_*, b8_* CSVs).
Writes to data/derived/icio/:
    p7_chn_c26_to_eu_c29.csv     CHN_C26 sales to each EU27 C29 industry, shares
    p7_scenarios.csv             DEU_C29 / EU C29 / world results per scenario and model
    p7_scenario_top10.csv        top 10 affected nodes per scenario (Ghosh)
    p8_ga_ge_icio.csv            ICIO context for CHN_C24B / CHN_C20
    p8_scenarios.csv             gallium/germanium scenario results
Usage:  python -I pipeline/icio/icio_part7_8.py
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from icio_common import (DERIVED, EU27, ICIO, allocation_matrix,  # noqa: E402
                         ghosh_link_shock, load_2024, nosub)

KUSD_TO_USDM = 1e-3


def sales_to_country(ic: ICIO, s: int, c: str) -> float:
    """Total sales of node s to country c: intermediate + final demand."""
    return ic.Z[s, ic.country == c].sum() + ic.FD[s, ic.fd_country == c].sum()


def run_scenario(ic: ICIO, B: np.ndarray, name: str, cuts: dict[tuple[int, int], float],
                 watch: dict[str, list[int]]) -> tuple[list[dict[str, object]], pd.DataFrame]:
    g_loss, rounds = ghosh_link_shock(B, ic.Z, cuts)
    p1, _ = nosub(ic.Z, ic.industry, link_cut=cuts, max_iter=1)
    pn, it = nosub(ic.Z, ic.industry, link_cut=cuts)
    direct = sum(c * ic.Z[i, j] for (i, j), c in cuts.items())
    out = []
    for model, loss in [("a_ghosh", g_loss), ("b_nosub_round1", p1 * ic.x), ("b_nosub_full", pn * ic.x)]:
        row = {"scenario": name, "model": model, "cut_value_usd_m": round(direct, 2)}
        for lab, idxs in watch.items():
            row[f"{lab}_loss_usd_m"] = round(float(loss[idxs].sum()), 2)
            row[f"{lab}_loss_pct"] = round(100 * float(loss[idxs].sum() / ic.x[idxs].sum()), 4)
        row["world_loss_usd_m"] = round(float(loss.sum()), 1)
        row["world_output_loss_pct"] = round(100 * float(loss.sum() / ic.x.sum()), 4)
        row["nodes_loss_ge_1pct"] = int((loss / np.maximum(ic.x, 1e-12) >= 0.01).sum())
        out.append(row)
    g_pct = np.divide(g_loss, ic.x, out=np.zeros_like(g_loss), where=ic.x > 0)
    order = np.argsort(-g_loss)[:10]
    top = pd.DataFrame({"scenario": name, "rank": np.arange(1, 11), "node": ic.labels[order],
                        "ghosh_loss_usd_m": g_loss[order].round(2),
                        "ghosh_loss_pct": (100 * g_pct[order]).round(4),
                        "nosub_round1_loss_pct": (100 * p1[order]).round(4)})
    print(name, "nosub iterations", it)
    return out, top


def main() -> None:
    ic = load_2024()
    B = allocation_matrix(ic.Z, ic.x)
    cn26 = ic.idx("CHN_C26")
    c26_rows = ic.industry == "C26"
    inputs = ic.Z.sum(axis=0)
    c26_in = ic.Z[c26_rows].sum(axis=0)

    # ---- Part 7a: CHN_C26 -> EU car industries
    rows = []
    for c in EU27:
        j = ic.idx(f"{c}_C29")
        z = ic.Z[cn26, j]
        rows.append({"buyer": f"{c}_C29", "value_usd_m": z,
                     "share_of_buyer_intermediate_inputs": z / inputs[j] if inputs[j] else np.nan,
                     "china_share_of_buyer_c26_inputs": z / c26_in[j] if c26_in[j] else np.nan,
                     "buyer_c26_inputs_usd_m": c26_in[j],
                     "c26_share_of_buyer_intermediate_inputs": c26_in[j] / inputs[j] if inputs[j] else np.nan,
                     "buyer_intermediate_inputs_usd_m": inputs[j], "buyer_output_usd_m": ic.x[j],
                     "chn_c26_sales_to_country_usd_m": sales_to_country(ic, cn26, c)})
    t = pd.DataFrame(rows)
    eu_idx = [ic.idx(f"{c}_C29") for c in EU27]
    tot = {"buyer": "EU27_C29 (sum)", "value_usd_m": t.value_usd_m.sum(),
           "share_of_buyer_intermediate_inputs": t.value_usd_m.sum() / inputs[eu_idx].sum(),
           "china_share_of_buyer_c26_inputs": t.value_usd_m.sum() / c26_in[eu_idx].sum(),
           "buyer_c26_inputs_usd_m": c26_in[eu_idx].sum(),
           "c26_share_of_buyer_intermediate_inputs": c26_in[eu_idx].sum() / inputs[eu_idx].sum(),
           "buyer_intermediate_inputs_usd_m": inputs[eu_idx].sum(),
           "buyer_output_usd_m": ic.x[eu_idx].sum(),
           "chn_c26_sales_to_country_usd_m": t.chn_c26_sales_to_country_usd_m.sum()}
    t = pd.concat([t.sort_values("value_usd_m", ascending=False), pd.DataFrame([tot])], ignore_index=True)
    t["c29_share_of_chn_c26_sales_to_country"] = t.value_usd_m / t.chn_c26_sales_to_country_usd_m
    t.round(4).to_csv(DERIVED / "p7_chn_c26_to_eu_c29.csv", index=False)
    print(t.round(4).head(10).to_string())
    print(t.round(4).tail(1).to_string())

    # ---- Part 7c: scenarios
    baci = pd.read_csv(DERIVED / "b7_china_chips_to_eu.csv").set_index("importer")
    watch = {"DEU_C29": [ic.idx("DEU_C29")], "EU27_C29": eu_idx}
    scen_rows, tops = [], []
    # (i) all CHN_C26 sales to EU C29 industries
    cuts_i = {(cn26, j): 1.0 for j in eu_idx}
    # (ii) BACI discrete value, allocated to each EU country's C29 in proportion to
    #      C29's share of CHN_C26 sales to that country (Z + FD)
    cuts_ii, cuts_ii_hi = {}, {}
    for c in EU27:
        v = baci.loc[c, "china_exports_discrete_kusd"] * KUSD_TO_USDM if c in baci.index else 0.0
        j = ic.idx(f"{c}_C29")
        z = ic.Z[cn26, j]
        if z <= 0 or v <= 0:
            continue
        total_c = sales_to_country(ic, cn26, c)
        cuts_ii[(cn26, j)] = min(1.0, v / total_c)        # = (v * z/total_c) / z
        cuts_ii_hi[(cn26, j)] = min(1.0, v / z)           # all of v lands on C29
    for name, cuts in [("i_all_chn_c26_to_eu_c29", cuts_i),
                       ("ii_baci_discrete_proportional", cuts_ii),
                       ("ii_hi_baci_discrete_all_to_c29", cuts_ii_hi)]:
        r, tp = run_scenario(ic, B, name, cuts, watch)
        scen_rows += r
        tops.append(tp)
    sc = pd.DataFrame(scen_rows)
    sc.to_csv(DERIVED / "p7_scenarios.csv", index=False)
    pd.concat(tops).to_csv(DERIVED / "p7_scenario_top10.csv", index=False)
    print(sc.to_string())
    print(pd.concat(tops).to_string())
    j = ic.idx("DEU_C29")
    print("DEU cut fractions: ii", cuts_ii.get((cn26, j)), "ii_hi", cuts_ii_hi.get((cn26, j)))

    # ---- Part 8: gallium / germanium
    g = pd.read_csv(DERIVED / "b8_gallium_germanium.csv").set_index("hs6")
    metal = (g.loc["811292", "china_exports_kusd"] + g.loc["811299", "china_exports_kusd"]) * KUSD_TO_USDM
    oxide = g.loc["282560", "china_exports_kusd"] * KUSD_TO_USDM
    ctx = []
    cuts8: dict[tuple[int, int], float] = {}
    for node, val, lines in [("CHN_C24B", metal, "811292+811299"), ("CHN_C20", oxide, "282560")]:
        s = ic.idx(node)
        foreign = ic.country != "CHN"
        exp_inter = ic.Z[s, foreign].sum()
        exp_total = exp_inter + ic.FD[s, ic.fd_country != "CHN"].sum()
        frac = val / exp_total             # same share cut from every export flow
        for jj in np.flatnonzero(foreign & (ic.Z[s] > 0)):
            cuts8[(s, int(jj))] = frac
        ctx.append({"node": node, "hs_lines": lines, "baci_china_exports_usd_m": round(val, 2),
                    "icio_output_usd_m": round(ic.x[s], 1),
                    "icio_exports_usd_m": round(exp_total, 1),
                    "icio_intermediate_exports_usd_m": round(exp_inter, 1),
                    "baci_value_share_of_icio_exports": round(frac, 6)})
    ctxdf = pd.DataFrame(ctx)
    ctxdf.to_csv(DERIVED / "p8_ga_ge_icio.csv", index=False)
    print(ctxdf.to_string())
    watch8 = {"world_C26": list(np.flatnonzero(c26_rows & (ic.country != "CHN"))),
              "JPN_C26": [ic.idx("JPN_C26")], "USA_C26": [ic.idx("USA_C26")],
              "KOR_C26": [ic.idx("KOR_C26")], "DEU_C26": [ic.idx("DEU_C26")]}
    r8, tp8 = run_scenario(ic, B, "ga_ge_baci_sized_cut_of_china_exports", cuts8, watch8)
    pd.DataFrame(r8).to_csv(DERIVED / "p8_scenarios.csv", index=False)
    tp8.to_csv(DERIVED / "p8_scenario_top10.csv", index=False)
    print(pd.DataFrame(r8).T.to_string())
    print(tp8.to_string())


if __name__ == "__main__":
    main()
