"""Part 1: load the 2024 ICIO table, time it, check its accounting identities,
and cache it as a numpy file for the later parts.

Writes data/derived/icio/icio_load_stats.csv.
Usage:  python -I pipeline/icio/icio_part1_load.py
"""

from __future__ import annotations

import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from icio_common import CACHE_2024, CSV_2024, DERIVED, load_2024, read_csv_timed  # noqa: E402


def main() -> None:
    DERIVED.mkdir(parents=True, exist_ok=True)
    times = []
    for _ in range(3):
        df, secs = read_csv_timed()
        times.append(secs)
    try:
        import pyarrow.csv as pacsv
        t0 = time.perf_counter()
        pacsv.read_csv(CSV_2024)
        t_arrow = time.perf_counter() - t0
    except ImportError:
        t_arrow = float("nan")

    CACHE_2024.unlink(missing_ok=True)
    ic = load_2024(use_cache=False)
    t0 = time.perf_counter()
    load_2024(use_cache=True)
    t_cache = time.perf_counter() - t0

    n = len(ic.labels)
    row_total = ic.Z.sum(axis=1) + ic.FD.sum(axis=1)       # sales side
    col_total = ic.Z.sum(axis=0) + ic.tls + ic.va          # cost side
    nz = int((ic.Z > 0).sum())
    neg = int((ic.Z < 0).sum())
    stats = [
        ("file", CSV_2024.name),
        ("file bytes", CSV_2024.stat().st_size),
        ("data rows (excl. header)", df.shape[0]),
        ("data columns (excl. row-label column)", df.shape[1]),
        ("country-industry nodes (Z rows = Z columns)", n),
        ("countries/areas", len(np.unique(ic.country))),
        ("industries", len(np.unique(ic.industry))),
        ("final demand columns", ic.FD.shape[1]),
        ("Z cells > 0", nz),
        ("Z cells < 0", neg),
        ("Z cells == 0", n * n - nz - neg),
        ("FD cells < 0 (inventory changes etc.)", int((ic.FD < 0).sum())),
        ("nodes with zero output", int((ic.x == 0).sum())),
        ("world output, USD million", round(float(ic.x.sum()), 1)),
        ("world value added, USD million", round(float(ic.va.sum()), 1)),
        ("max |x - (Z row sum + FD row sum)|, USD million", float(np.abs(ic.x - row_total).max())),
        ("max |x - (Z col sum + TLS + VA)|, USD million", float(np.abs(ic.x - col_total).max())),
        ("pandas read_csv seconds (3 runs)", " / ".join(f"{t:.2f}" for t in times)),
        ("pyarrow read_csv seconds", round(t_arrow, 2)),
        ("numpy cache load seconds", round(t_cache, 2)),
        ("cache bytes", CACHE_2024.stat().st_size),
        ("pandas version", pd.__version__),
        ("numpy version", np.__version__),
        ("python version", sys.version.split()[0]),
    ]
    out = pd.DataFrame(stats, columns=["item", "value"])
    out.to_csv(DERIVED / "icio_load_stats.csv", index=False)
    print(out.to_string(index=False))


if __name__ == "__main__":
    main()
