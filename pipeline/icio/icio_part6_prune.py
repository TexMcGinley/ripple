"""Part 6: prune small links and measure what the Part 4 results lose.

A link i->j is kept if its share passes the threshold:
    buyer rule   Z[i,j] / (sum_i Z[i,j])  >= t   (share of the buyer's intermediate inputs)
    seller rule  Z[i,j] / x[i]            >= t   (share of the seller's output = B[i,j])
    either rule  passes buyer OR seller rule
    both rule    passes buyer AND seller rule
Output x is not changed, so pruned flows simply stop carrying losses.

Writes data/derived/icio/p6_pruning.csv.
Usage:  python -I pipeline/icio/icio_part6_prune.py
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from icio_common import DERIVED, allocation_matrix, ghosh_node_shock, load_2024, nosub  # noqa: E402

SHOCK, FRAC = "TWN_C26", 0.40
THRESHOLDS = [0.001, 0.005, 0.01, 0.02, 0.05, 0.10]
BROWSER_LIMIT = 50_000


def top20(loss: np.ndarray, s: int) -> set[int]:
    order = [i for i in np.argsort(-loss, kind="stable") if i != s]
    return set(order[:20])


def main() -> None:
    ic = load_2024()
    s = ic.idx(SHOCK)
    n = len(ic.x)
    other = np.arange(n) != s
    inputs = ic.Z.sum(axis=0)
    buyer_sh = np.divide(ic.Z, inputs[None, :], out=np.zeros_like(ic.Z), where=inputs[None, :] > 0)
    seller_sh = allocation_matrix(ic.Z, ic.x)

    # full-model references
    B = seller_sh
    g_full, _ = ghosh_node_shock(B, ic.x, s, FRAC)
    p1_full, _ = nosub(ic.Z, ic.industry, fixed={s: FRAC}, max_iter=1)
    l1_full = p1_full * ic.x
    l1_full[s] = 0
    pn_full, _ = nosub(ic.Z, ic.industry, fixed={s: FRAC})
    ln_full = pn_full * ic.x
    ln_full[s] = 0
    refs = {"ghosh": (g_full, top20(g_full, s)), "nosub_r1": (l1_full, top20(l1_full, s)),
            "nosub": (ln_full, top20(ln_full, s))}
    full_links = int((ic.Z > 0).sum())
    rows = [{"rule": "none (full table)", "threshold": 0.0, "links": full_links,
             "links_cross_border": int(((ic.Z > 0) & (ic.country[:, None] != ic.country[None, :])).sum()),
             "nodes": int(((ic.Z > 0).any(0) | (ic.Z > 0).any(1)).sum()),
             "flow_kept_share": 1.0,
             "ghosh_total_kept": 1.0, "ghosh_top20_overlap": 20,
             "nosub_r1_total_kept": 1.0, "nosub_r1_top20_overlap": 20,
             "nosub_total_kept": 1.0, "nosub_world_output_loss_pct": round(100 * (ln_full.sum() + FRAC * ic.x[s]) / ic.x.sum(), 3),
             "twn_c26_links_kept": int((ic.Z[s] > 0).sum()), "fits_browser": full_links < BROWSER_LIMIT}]
    total_flow = ic.Z.sum()
    for rule in ["buyer", "seller", "either", "both"]:
        for t in THRESHOLDS:
            if rule == "buyer":
                keep = buyer_sh >= t
            elif rule == "seller":
                keep = seller_sh >= t
            elif rule == "either":
                keep = (buyer_sh >= t) | (seller_sh >= t)
            else:
                keep = (buyer_sh >= t) & (seller_sh >= t)
            keep &= ic.Z > 0
            Zp = np.where(keep, ic.Z, 0.0)
            Bp = allocation_matrix(Zp, ic.x)
            g, _ = ghosh_node_shock(Bp, ic.x, s, FRAC)
            p1, _ = nosub(Zp, ic.industry, fixed={s: FRAC}, max_iter=1)
            l1 = p1 * ic.x
            l1[s] = 0
            pn, _ = nosub(Zp, ic.industry, fixed={s: FRAC})
            ln = pn * ic.x
            ln[s] = 0
            links = int(keep.sum())
            row = {
                "rule": rule, "threshold": t, "links": links,
                "links_cross_border": int((keep & (ic.country[:, None] != ic.country[None, :])).sum()),
                "nodes": int((keep.any(0) | keep.any(1)).sum()),
                "flow_kept_share": round(Zp.sum() / total_flow, 4),
                "ghosh_total_kept": round(g[other].sum() / g_full[other].sum(), 4),
                "ghosh_top20_overlap": len(top20(g, s) & refs["ghosh"][1]),
                "nosub_r1_total_kept": round(l1.sum() / l1_full.sum(), 4),
                "nosub_r1_top20_overlap": len(top20(l1, s) & refs["nosub_r1"][1]),
                "nosub_total_kept": round(ln.sum() / ln_full.sum(), 4),
                "nosub_world_output_loss_pct": round(100 * (ln.sum() + FRAC * ic.x[s]) / ic.x.sum(), 3),
                "twn_c26_links_kept": int(keep[s].sum()),
                "fits_browser": links < BROWSER_LIMIT,
            }
            rows.append(row)
            print(row)
    out = pd.DataFrame(rows)
    out.to_csv(DERIVED / "p6_pruning.csv", index=False)
    print(out.to_string(index=False))


if __name__ == "__main__":
    main()
