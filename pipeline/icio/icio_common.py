"""Shared loading and propagation code for the ICIO data check.

Units: everything from ICIO is in current USD million.

Notation used in the report:
    Z[i, j]  intermediate sales from row industry i to column industry j
    FD[i, c] final demand for i's output by category c (e.g. DEU_HFCE)
    x[i]     output of i (row total = column total)
    B[i, j]  = Z[i, j] / x[i]  "allocation share": share of i's output sold to j
             (Ghosh model)
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "raw" / "icio"
DERIVED = ROOT / "data" / "derived" / "icio"
CSV_2024 = RAW / "2024_SML.csv"
CACHE_2024 = RAW / "cache_2024.npz"

FD_CATS = ["HFCE", "NPISH", "GGFC", "GFCF", "INVNT", "DPABR"]
EU27 = ["AUT", "BEL", "BGR", "HRV", "CYP", "CZE", "DNK", "EST", "FIN", "FRA",
        "DEU", "GRC", "HUN", "IRL", "ITA", "LVA", "LTU", "LUX", "MLT", "NLD",
        "POL", "PRT", "ROU", "SVK", "SVN", "ESP", "SWE"]


@dataclass
class ICIO:
    labels: np.ndarray        # (n,) "TWN_C26"
    country: np.ndarray       # (n,) "TWN"
    industry: np.ndarray      # (n,) "C26"
    Z: np.ndarray             # (n, n)
    FD: np.ndarray            # (n, m)
    fd_labels: np.ndarray     # (m,) "DEU_HFCE"
    fd_country: np.ndarray    # (m,)
    x: np.ndarray             # (n,) output, from the OUT column
    va: np.ndarray            # (n,) value added at basic prices
    tls: np.ndarray           # (n,) taxes less subsidies on products used

    def idx(self, label: str) -> int:
        hits = np.flatnonzero(self.labels == label)
        if len(hits) != 1:
            raise KeyError(label)
        return int(hits[0])


def split_label(label: str) -> tuple[str, str]:
    """'S8_X_C26' -> ('S8_X', 'C26'); industry is the part after the last '_'
    unless the industry code itself contains '_' (C17_18, J62_63)."""
    for ind in ("C17_18", "J62_63"):
        if label.endswith("_" + ind):
            return label[: -len(ind) - 1], ind
    c, _, i = label.rpartition("_")
    return c, i


def read_csv_timed(path: Path = CSV_2024) -> tuple[pd.DataFrame, float]:
    t0 = time.perf_counter()
    df = pd.read_csv(path, index_col=0)
    return df, time.perf_counter() - t0


def load_2024(use_cache: bool = True) -> ICIO:
    if use_cache and CACHE_2024.exists():
        d = np.load(CACHE_2024, allow_pickle=False)
        return ICIO(**{k: d[k] for k in d.files})
    df, _ = read_csv_timed()
    rows = df.index.to_numpy(dtype=str)
    cols = df.columns.to_numpy(dtype=str)
    n = int(np.flatnonzero(rows == "TLS")[0])          # first non-industry row
    labels = rows[:n]
    assert (cols[:n] == labels).all(), "row/column industry order differs"
    fd_mask = np.array([c.rsplit("_", 1)[-1] in FD_CATS for c in cols])
    fd_labels = cols[fd_mask]
    vals = df.to_numpy(dtype=np.float64)
    out_col = int(np.flatnonzero(cols == "OUT")[0])
    split = [split_label(s) for s in labels]
    data = ICIO(
        labels=labels,
        country=np.array([c for c, _ in split]),
        industry=np.array([i for _, i in split]),
        Z=vals[:n, :n].copy(),
        FD=vals[:n, fd_mask].copy(),
        fd_labels=fd_labels,
        fd_country=np.array([c.rsplit("_", 1)[0] for c in fd_labels]),
        x=vals[:n, out_col].copy(),
        va=vals[int(np.flatnonzero(rows == "VA")[0]), :n].copy(),
        tls=vals[int(np.flatnonzero(rows == "TLS")[0]), :n].copy(),
    )
    np.savez(CACHE_2024, **data.__dict__)
    return data


# ---------------------------------------------------------------------------
# Model (a): Ghosh supply-side, proportional forward
# ---------------------------------------------------------------------------

def allocation_matrix(Z: np.ndarray, x: np.ndarray) -> np.ndarray:
    """B[i, j] = Z[i, j] / x[i] (0 where x[i] = 0)."""
    with np.errstate(divide="ignore", invalid="ignore"):
        inv = np.where(x > 0, 1.0 / x, 0.0)
    return Z * inv[:, None]


def ghosh_rounds(first_round: np.ndarray, B: np.ndarray,
                 fixed: list[int] | None = None,
                 tol: float = 1e-9, max_rounds: int = 2000) -> list[np.ndarray]:
    """Pass losses forward round by round.

    first_round[j] = output loss of j in round 1 (USD million, positive = loss).
    Round k+1: each industry passes on its round-k loss to its buyers in
    proportion to its allocation shares: loss_{k+1}[j] = sum_i loss_k[i] * B[i, j].
    Industries in `fixed` take no further loss (their output is set by the
    scenario). Returns the list of per-round loss vectors (order 1, 2, ...).
    """
    Bm = B
    if fixed:
        Bm = B.copy()
        Bm[:, fixed] = 0.0
    rounds = [first_round.copy()]
    total0 = first_round.sum()
    cur = first_round
    for _ in range(max_rounds):
        cur = cur @ Bm
        rounds.append(cur)
        if cur.sum() < tol * max(total0, 1e-12):
            break
    return rounds


def ghosh_node_shock(B: np.ndarray, x: np.ndarray, s: int,
                     frac: float) -> tuple[np.ndarray, list[np.ndarray]]:
    """Output of industry s falls by `frac`; returns (total loss, rounds)."""
    first = frac * x[s] * B[s, :].copy()
    first[s] = 0.0                        # s is fixed at -frac, no self-feedback
    rounds = ghosh_rounds(first, B, fixed=[s])
    return np.sum(rounds, axis=0), rounds


# ---------------------------------------------------------------------------
# Model (b): no substitution, largest missing input (Leontief-type bound)
# ---------------------------------------------------------------------------

def product_index(industry: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Map each row industry to a product id (the ICIO industry code), so that
    C26 bought from TWN, CHN, KOR ... counts as one input 'C26'."""
    prods, pid = np.unique(industry, return_inverse=True)
    return prods, pid


def nosub(Z: np.ndarray, industry: np.ndarray,
          fixed: dict[int, float] | None = None,
          link_cut: dict[tuple[int, int], float] | None = None,
          tol: float = 1e-10, max_iter: int = 1000) -> tuple[np.ndarray, int]:
    """Fixed point of: p[j] = max over products k of missing share of k for j.

    p[i]       share of i's output lost (0..1)
    lost[i,j]  share of the flow i->j that disappears
               = 1 - (1 - cut[i,j]) * (1 - p[i])   (cut = scenario link cut)
    missing share of product k for buyer j
               = sum_{i in k} Z[i,j] * lost[i,j] / sum_{i in k} Z[i,j]
    Industries in `fixed` keep the given p. Returns (p, iterations).
    """
    n = Z.shape[0]
    _, pid = product_index(industry)
    K = pid.max() + 1
    S = np.zeros((K, n))
    S[pid, np.arange(n)] = 1.0
    den = S @ Z                                    # (K, n) purchases by product
    with np.errstate(divide="ignore", invalid="ignore"):
        inv_den = np.where(den > 0, 1.0 / den, 0.0)
    extra = np.zeros((K, n))                        # cut flows, p-independent part
    cuts = link_cut or {}
    p = np.zeros(n)
    fixed = fixed or {}
    for i, v in fixed.items():
        p[i] = v

    it = 0
    for it in range(1, max_iter + 1):
        num = (S * p[None, :]) @ Z                  # flows lost via suppliers' p
        if cuts:
            extra[:] = 0.0
            for (i, j), c in cuts.items():
                # lost = p + c(1-p): add c(1-p_i) Z_ij on top of p_i Z_ij
                extra[pid[i], j] += c * (1.0 - p[i]) * Z[i, j]
            num = num + extra
        new = np.max(num * inv_den, axis=0)
        for i, v in fixed.items():
            new[i] = v
        new = np.maximum(new, p)                    # monotone; guards round-off
        if np.max(np.abs(new - p)) < tol:
            p = new
            break
        p = new
    return p, it


def ghosh_link_shock(B: np.ndarray, Z: np.ndarray,
                     link_cut: dict[tuple[int, int], float]
                     ) -> tuple[np.ndarray, list[np.ndarray]]:
    """Cut flows i->j by share c. Round 1: buyer j loses c * Z[i, j] of output;
    later rounds pass it on via B. The seller is not charged (supply model)."""
    first = np.zeros(Z.shape[0])
    for (i, j), c in link_cut.items():
        first[j] += c * Z[i, j]
    rounds = ghosh_rounds(first, B)
    return np.sum(rounds, axis=0), rounds


def top_table(ic: ICIO, loss_usd: np.ndarray, pct: np.ndarray,
              k: int = 20, exclude: list[int] | None = None) -> pd.DataFrame:
    order = np.argsort(-pct, kind="stable")
    if exclude:
        order = order[~np.isin(order, exclude)]
    order = order[:k]
    return pd.DataFrame({
        "rank": np.arange(1, len(order) + 1),
        "node": ic.labels[order],
        "output_usd_m": ic.x[order].round(1),
        "loss_pct": (100 * pct[order]).round(3),
        "loss_usd_m": loss_usd[order].round(1),
    })
