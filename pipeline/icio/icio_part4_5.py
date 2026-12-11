"""Parts 4 and 5: propagate "TWN_C26 output drops 40%" with two models, split
the Ghosh result by order (hops) and list the top paths to five end points.

Writes to data/derived/icio/:
    p4_results_all_nodes.csv     loss per node, both models
    p4a_ghosh_top20_usd.csv      / p4a_ghosh_top20_pct.csv
    p4b_nosub_top20_usd.csv      / p4b_nosub_top20_pct.csv
    p4_totals.csv                totals for both models
    p4_country_totals.csv        loss by country, both models
    p5_orders.csv                Ghosh loss by order, world and per end point
    p5_paths.csv                 top 5 paths (<= 3 hops) per end point
Usage:  python -I pipeline/icio/icio_part4_5.py
"""

from __future__ import annotations

import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from icio_common import (DERIVED, ICIO, allocation_matrix, ghosh_node_shock,  # noqa: E402
                         load_2024, nosub, top_table)

SHOCK, FRAC = "TWN_C26", 0.40
ENDPOINTS = ["DEU_C29", "USA_C26", "CHN_C26", "JPN_C29", "MEX_C29"]
PCT_FLOOR_USD_M = 1000.0   # for "top by percent" tables: ignore tiny nodes


def totals_row(name: str, ic: ICIO, loss: np.ndarray, s: int) -> dict[str, object]:
    pct = np.divide(loss, ic.x, out=np.zeros_like(loss), where=ic.x > 0)
    other = np.ones(len(loss), bool)
    other[s] = False
    vash = np.divide(ic.va, ic.x, out=np.zeros_like(loss), where=ic.x > 0)
    foreign = other & (ic.country != "TWN")
    return {
        "model": name,
        "direct_shock_usd_m": round(FRAC * ic.x[s], 1),
        "loss_other_nodes_usd_m": round(loss[other].sum(), 1),
        "loss_other_nodes_outside_taiwan_usd_m": round(loss[foreign].sum(), 1),
        "loss_incl_shock_usd_m": round(loss[other].sum() + FRAC * ic.x[s], 1),
        "multiplier_other_over_direct": round(loss[other].sum() / (FRAC * ic.x[s]), 3),
        "value_added_loss_incl_shock_usd_m": round((loss[other] * vash[other]).sum() + FRAC * ic.va[s], 1),
        "world_output_loss_pct": round(100 * (loss[other].sum() + FRAC * ic.x[s]) / ic.x.sum(), 4),
        "world_va_loss_pct": round(100 * ((loss[other] * vash[other]).sum() + FRAC * ic.va[s]) / ic.va.sum(), 4),
        "nodes_loss_ge_1pct": int((pct[other] >= 0.01).sum()),
        "nodes_loss_ge_0.1pct": int((pct[other] >= 0.001).sum()),
        "nodes_loss_ge_10pct": int((pct[other] >= 0.10).sum()),
    }


def top_paths(ic: ICIO, B: np.ndarray, s: int, e: int, d0: float,
              total_e: float, k: int = 5) -> list[dict[str, object]]:
    """Ghosh paths of 1-3 hops from s to e. A path's value is the loss that
    travels along it: d0 * B[s,a] * B[a,b] * B[b,e]. Paths never re-enter s."""
    Bm = B.copy()
    Bm[:, s] = 0.0
    u = d0 * Bm[s, :]                      # loss arriving at each node after hop 1
    cands: list[tuple[float, tuple[int, ...]]] = [(u[e], (s, e))]
    two = u * Bm[:, e]                     # s -> a -> e
    for a in np.argsort(-two)[:k]:
        cands.append((two[a], (s, int(a), e)))
    # s -> a -> b -> e : value u[a] * B[a,b] * B[b,e]
    M = (u[:, None] * Bm) * Bm[:, e][None, :]
    flat = np.argpartition(-M.ravel(), k)[:k]
    for f in flat:
        a, b = divmod(int(f), M.shape[1])
        cands.append((M[a, b], (s, a, b, e)))
    cands.sort(key=lambda t: -t[0])
    out = []
    for rank, (v, path) in enumerate(cands[:k], 1):
        out.append({"endpoint": ic.labels[e], "rank": rank, "hops": len(path) - 1,
                    "path": " -> ".join(ic.labels[list(path)]),
                    "loss_usd_m": round(float(v), 3),
                    "share_of_endpoint_total_loss": round(float(v) / total_e, 4)})
    return out


def main() -> None:
    ic = load_2024()
    s = ic.idx(SHOCK)
    B = allocation_matrix(ic.Z, ic.x)
    other = np.ones(len(ic.x), bool)
    other[s] = False

    t0 = time.perf_counter()
    g_loss, rounds = ghosh_node_shock(B, ic.x, s, FRAC)
    t_g = time.perf_counter() - t0
    g_pct = np.divide(g_loss, ic.x, out=np.zeros_like(g_loss), where=ic.x > 0)

    t0 = time.perf_counter()
    n_pct, iters = nosub(ic.Z, ic.industry, fixed={s: FRAC})
    t_n = time.perf_counter() - t0
    n_loss = n_pct * ic.x
    n_loss_report = n_loss.copy()
    n_loss_report[s] = 0.0   # shock node is reported separately as the direct shock
    print(f"Ghosh: {len(rounds)} rounds, {t_g:.1f}s; no-sub: {iters} iterations, {t_n:.1f}s")

    allnodes = pd.DataFrame({
        "node": ic.labels, "output_usd_m": ic.x.round(2),
        "ghosh_loss_usd_m": g_loss.round(3), "ghosh_loss_pct": (100 * g_pct).round(4),
        "nosub_loss_usd_m": n_loss_report.round(3), "nosub_loss_pct": (100 * n_pct).round(4),
    })
    allnodes.loc[s, ["ghosh_loss_usd_m", "nosub_loss_usd_m"]] = round(FRAC * ic.x[s], 3)
    allnodes.loc[s, ["ghosh_loss_pct", "nosub_loss_pct"]] = 100 * FRAC
    allnodes.to_csv(DERIVED / "p4_results_all_nodes.csv", index=False)

    big = np.flatnonzero(ic.x < PCT_FLOOR_USD_M).tolist()
    for tag, loss, pct in [("p4a_ghosh", g_loss, g_pct), ("p4b_nosub", n_loss_report, n_pct)]:
        by_usd = _rank_usd(ic, loss, pct, s)
        by_usd.to_csv(DERIVED / f"{tag}_top20_usd.csv", index=False)
        by_pct = top_table(ic, loss, pct, exclude=[s] + big)
        by_pct.to_csv(DERIVED / f"{tag}_top20_pct.csv", index=False)
        print(tag, "by USD\n", by_usd.to_string(index=False))
        print(tag, f"by % (output >= {PCT_FLOOR_USD_M:.0f})\n", by_pct.to_string(index=False))

    # Variants of (b), because (b) as specified converges to -40% everywhere:
    #  b_nosub_rounds_k: stop the no-substitution iteration after k rounds
    variants = []
    for k_ in (1, 2, 3):
        p_k, _ = nosub(ic.Z, ic.industry, fixed={s: FRAC}, max_iter=k_)
        l_k = p_k * ic.x
        l_k[s] = 0.0
        variants.append((f"b_nosub_rounds_{k_}", l_k, k_))
        if k_ == 1:   # direct buyers only: the bounded "worst case at hop 1"
            _rank_usd(ic, l_k, p_k, s).to_csv(DERIVED / "p4b1_nosub_round1_top20_usd.csv", index=False)
            top_table(ic, l_k, p_k, exclude=[s] + big).to_csv(
                DERIVED / "p4b1_nosub_round1_top20_pct.csv", index=False)
            allnodes["nosub_round1_loss_pct"] = (100 * p_k).round(4)
            allnodes.to_csv(DERIVED / "p4_results_all_nodes.csv", index=False)

    tot = pd.DataFrame([totals_row("a_ghosh", ic, g_loss, s),
                        totals_row("b_nosub", ic, n_loss_report, s)]
                       + [totals_row(name, ic, l_, s) for name, l_, _ in variants])
    tot["rounds_or_iterations"] = [len(rounds), iters] + [r_ for _, _, r_ in variants]
    tot["seconds"] = [round(t_g, 1), round(t_n, 1)] + [""] * len(variants)
    ep_cols = {f"{ep}_loss_pct": [] for ep in ENDPOINTS}
    for l_ in [g_loss, n_loss] + [v[1] for v in variants]:
        for ep in ENDPOINTS:
            e = ic.idx(ep)
            ep_cols[f"{ep}_loss_pct"].append(round(100 * l_[e] / ic.x[e], 4))
    for c_, v_ in ep_cols.items():
        tot[c_] = v_
    tot.to_csv(DERIVED / "p4_totals.csv", index=False)
    print(tot.T.to_string())

    ctry = pd.DataFrame({"country": ic.country, "ghosh": np.where(other, g_loss, 0),
                         "nosub": np.where(other, n_loss_report, 0), "x": ic.x})
    ctry = ctry.groupby("country").sum()
    ctry["ghosh_pct_of_country_output"] = (100 * ctry["ghosh"] / ctry["x"]).round(4)
    ctry["nosub_pct_of_country_output"] = (100 * ctry["nosub"] / ctry["x"]).round(4)
    ctry = ctry.rename(columns={"ghosh": "ghosh_loss_usd_m", "nosub": "nosub_loss_usd_m",
                                "x": "output_usd_m"})
    ctry = ctry.round({"ghosh_loss_usd_m": 1, "nosub_loss_usd_m": 1, "output_usd_m": 1})
    ctry = ctry.sort_values("ghosh_loss_usd_m", ascending=False)
    ctry.to_csv(DERIVED / "p4_country_totals.csv")
    print(ctry.head(12).to_string())

    # Part 5: orders
    R = np.array(rounds)                   # (rounds, n)
    def split(vec_by_round: np.ndarray) -> dict[str, float]:
        tot_ = vec_by_round.sum()
        return {"order_1": vec_by_round[0], "order_2": vec_by_round[1],
                "order_3": vec_by_round[2], "order_gt3": vec_by_round[3:].sum(),
                "total": tot_}
    orows = []
    world = R[:, other].sum(axis=1)
    orows.append({"scope": "world (all nodes except TWN_C26)", **split(world)})
    foreign = other & (ic.country != "TWN")
    orows.append({"scope": "outside Taiwan", **split(R[:, foreign].sum(axis=1))})
    for ep in ENDPOINTS:
        orows.append({"scope": ep, **split(R[:, ic.idx(ep)])})
    od = pd.DataFrame(orows)
    for c in ["order_1", "order_2", "order_3", "order_gt3"]:
        od[c + "_share"] = (od[c] / od["total"]).round(4)
    od = od.round({"order_1": 2, "order_2": 2, "order_3": 2, "order_gt3": 2, "total": 2})
    od.to_csv(DERIVED / "p5_orders.csv", index=False)
    print(od.to_string(index=False))

    d0 = FRAC * ic.x[s]
    paths = []
    for ep in ENDPOINTS:
        e = ic.idx(ep)
        paths += top_paths(ic, B, s, e, d0, g_loss[e])
    pdf = pd.DataFrame(paths)
    pdf.to_csv(DERIVED / "p5_paths.csv", index=False)
    print(pdf.to_string(index=False))
    for ep in ENDPOINTS:
        e = ic.idx(ep)
        print(ep, "loss", round(g_loss[e], 2), "pct", round(100 * g_pct[e], 4),
              "nosub pct", round(100 * n_pct[e], 4), "nosub usd", round(n_loss[e], 1))


def _rank_usd(ic: ICIO, loss: np.ndarray, pct: np.ndarray, s: int, k: int = 20) -> pd.DataFrame:
    order = [i for i in np.argsort(-loss, kind="stable") if i != s][:k]
    return pd.DataFrame({
        "rank": np.arange(1, len(order) + 1), "node": ic.labels[order],
        "output_usd_m": ic.x[order].round(1), "loss_pct": (100 * pct[order]).round(3),
        "loss_usd_m": loss[order].round(1)})


if __name__ == "__main__":
    main()
