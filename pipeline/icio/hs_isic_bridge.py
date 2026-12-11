"""Part 9: build and test an HS 2022 -> ISIC Rev.4 -> ICIO industry bridge.

UNSD publishes no direct HS 2022 -> ISIC Rev.4 table, so the bridge chains
three official UNSD tables (all in data/raw/icio/hs_isic/):
    HS2022toHS2017ConversionAndCorrelationTables.xlsx  (sheet "HS2022-HS2017 Correlations")
    CPC21-HS2017.csv                                   (HS 2017 -> CPC 2.1)
    isic4-cpc21.txt                                    (ISIC Rev.4 <-> CPC 2.1)
and maps ISIC Rev.4 classes to the 50 ICIO industries using the "ISIC Rev.4"
column of the ICIO ReadMe ("Activities" sheet).

Writes to data/derived/icio/:
    p9_hs22_to_icio.csv          every HS22 code -> ICIO industries (with path counts)
    p9_bridge_tests.csv          8541/8542 and gallium/germanium codes
    p9_multi_mappings.csv        HS22 codes reaching more than one ICIO industry
    p9_twn_baci_vs_icio.csv      Taiwan's BACI exports mapped to ICIO vs ICIO TWN exports
Usage:  python -I pipeline/icio/hs_isic_bridge.py
"""

from __future__ import annotations

import re
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import openpyxl
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from icio_common import DERIVED, RAW, load_2024  # noqa: E402

SRC = RAW / "hs_isic"
README = RAW / "ReadMe_ICIO_small.xlsx"
TEST_CODES = ["854110", "854121", "854129", "854130", "854141", "854142", "854143",
              "854149", "854151", "854159", "854160", "854190", "854231", "854232",
              "854233", "854239", "854290", "811292", "811299", "282560"]


def icio_isic_rules() -> list[tuple[str, str]]:
    """(ISIC prefix, ICIO code) pairs, longest prefixes first."""
    wb = openpyxl.load_workbook(README, read_only=True, data_only=True)
    rules: list[tuple[str, str]] = []
    for row in wb["Activities"].iter_rows(values_only=True):
        code, isic = row[2], row[4]
        if not isinstance(row[1], int) or isic is None:
            continue
        isic = str(isic)
        for part in [p.strip() for p in isic.split(",")]:
            m = re.fullmatch(r"(\d+)\s*to\s*(\d+)", part)
            if m:
                a, b = m.groups()
                width = len(a)
                rules += [(str(v).zfill(width), code) for v in range(int(a), int(b) + 1)]
            elif part:
                rules.append((part, code))
    rules.sort(key=lambda r: -len(r[0]))
    return rules


def isic_to_icio(isic4: str, rules: list[tuple[str, str]]) -> str | None:
    for prefix, code in rules:
        if isic4.startswith(prefix):
            return code
    return None


def main() -> None:
    rules = icio_isic_rules()

    wb = openpyxl.load_workbook(SRC / "HS2022toHS2017ConversionAndCorrelationTables.xlsx", read_only=True)
    # Primary path: the "Conversions" sheet gives exactly one HS 2017 code per
    # HS 2022 code (UNSD's table for converting data). The "Correlations" sheet
    # lists every overlapping pair (1:1, n:1, 1:n, n:n); it is used to flag
    # codes whose HS 2017 origin is spread over several codes.
    conv: dict[str, str] = {}
    for i, r in enumerate(wb["HS2022-HS2017 Conversions"].iter_rows(values_only=True)):
        if i >= 1 and r[0] is not None:
            conv[str(r[0]).strip().zfill(6)] = str(r[1]).strip().zfill(6)
    hs22_17: dict[str, set[str]] = defaultdict(set)
    rel22: dict[str, str] = {}
    for i, r in enumerate(wb["HS2022-HS2017 Correlations"].iter_rows(values_only=True)):
        if i < 2 or r[0] is None:
            continue
        a, b = str(r[0]).strip().zfill(6), str(r[1]).strip().zfill(6)
        hs22_17[a].add(b)
        rel22[a] = str(r[2])

    cpc = pd.read_csv(SRC / "CPC21-HS2017.csv", dtype=str)
    cpc.columns = ["hs17", "hs_partial", "cpc", "cpc_partial"]
    cpc["hs17"] = cpc.hs17.str.replace(".", "", regex=False).str.zfill(6)
    hs17_cpc = cpc.groupby("hs17").cpc.apply(set).to_dict()

    isic = pd.read_csv(SRC / "isic4-cpc21.txt", dtype=str)
    isic.columns = ["isic4", "isic_partial", "cpc", "cpc_partial"]
    cpc_isic = isic.groupby("cpc").isic4.apply(set).to_dict()

    def chain(h17s: set[str]) -> tuple[set[str], set[str], list[str]]:
        cpcs = set().union(*(hs17_cpc.get(h, set()) for h in h17s))
        isics = set().union(*(cpc_isic.get(c, set()) for c in cpcs))
        icios = sorted({x for x in (isic_to_icio(i, rules) for i in isics) if x})
        return cpcs, isics, icios

    rows = []
    for h22 in sorted(conv):
        cpcs, isics, icios = chain({conv[h22]})
        _, _, icios_corr = chain(hs22_17.get(h22, set()))
        rows.append({"hs22": h22, "hs17_conversion": conv[h22],
                     "hs22_hs17_relationship": rel22.get(h22, ""),
                     "n_hs17_correlated": len(hs22_17.get(h22, set())),
                     "cpc21": " ".join(sorted(cpcs)), "isic4": " ".join(sorted(isics)),
                     "icio": " ".join(icios), "n_icio": len(icios),
                     "icio_via_all_correlated_hs17": " ".join(icios_corr)})
    br = pd.DataFrame(rows)
    br.to_csv(DERIVED / "p9_hs22_to_icio.csv", index=False)
    print("HS22 codes", len(br), "n_icio counts", br.n_icio.value_counts().sort_index().to_dict())

    tests = br[br.hs22.isin(TEST_CODES)].copy()
    tests["maps_to_c26_only"] = tests.icio == "C26"
    tests.to_csv(DERIVED / "p9_bridge_tests.csv", index=False)
    print(tests[["hs22", "hs17_conversion", "hs22_hs17_relationship", "n_hs17_correlated", "cpc21", "isic4", "icio"]].to_string(index=False))

    # Taiwan validation: BACI exports (thousand USD) mapped to ICIO industries,
    # value split equally where an HS code reaches several ICIO industries.
    tw = pd.read_csv(DERIVED / "b9_twn_exports_by_hs6.csv", dtype={"hs6": str})
    tw = tw.merge(br[["hs22", "icio", "n_icio"]], left_on="hs6", right_on="hs22", how="left")
    unmapped = tw[tw.n_icio.fillna(0) == 0]
    multi = tw[tw.n_icio > 1]
    alloc = defaultdict(float)
    for r in tw[tw.n_icio > 0].itertuples():
        inds = r.icio.split()
        for ind in inds:
            alloc[ind] += r.value_kusd / len(inds) / 1000.0
    ic = load_2024()
    tw_rows = ic.country == "TWN"
    foreign_z = ic.country != "TWN"
    foreign_fd = ic.fd_country != "TWN"
    icio_exp = {ind: ic.Z[i, foreign_z].sum() + ic.FD[i, foreign_fd].sum()
                for i, ind in zip(np.flatnonzero(tw_rows), ic.industry[tw_rows])}
    comp = pd.DataFrame({"icio": sorted(set(alloc) | {k for k, v in icio_exp.items() if v > 0})})
    comp["baci_twn_exports_usd_m"] = comp.icio.map(alloc).fillna(0).round(1)
    comp["icio_twn_exports_usd_m"] = comp.icio.map(icio_exp).fillna(0).round(1)
    comp["ratio_baci_over_icio"] = (comp.baci_twn_exports_usd_m / comp.icio_twn_exports_usd_m.replace(0, np.nan)).round(3)
    comp = comp.sort_values("baci_twn_exports_usd_m", ascending=False)
    comp.to_csv(DERIVED / "p9_twn_baci_vs_icio.csv", index=False)
    print(comp.head(15).to_string(index=False))
    goods = [c for c in comp.icio if c[0] in "ABC"]
    g = comp[comp.icio.isin(goods)]
    print("goods totals BACI", g.baci_twn_exports_usd_m.sum(), "ICIO", g.icio_twn_exports_usd_m.sum())
    print("TWN BACI total USD m", tw.value_kusd.sum() / 1000, "unmapped USD m", unmapped.value_kusd.sum() / 1000,
          "unmapped codes", list(unmapped.hs6)[:20])
    print("multi-industry share of TWN BACI value", multi.value_kusd.sum() / tw.value_kusd.sum())

    mm = tw[tw.n_icio > 1].sort_values("value_kusd", ascending=False)[["hs6", "icio", "value_kusd"]]
    mm["value_usd_m"] = (mm.value_kusd / 1000).round(1)
    allmm = br[br.n_icio > 1][["hs22", "hs22_hs17_relationship", "icio", "n_icio"]]
    allmm = allmm.merge(mm[["hs6", "value_usd_m"]], left_on="hs22", right_on="hs6", how="left").drop(columns="hs6")
    allmm = allmm.rename(columns={"value_usd_m": "twn_baci_exports_usd_m"}).sort_values(
        "twn_baci_exports_usd_m", ascending=False)
    allmm.to_csv(DERIVED / "p9_multi_mappings.csv", index=False)
    print(allmm.head(15).to_string(index=False))


if __name__ == "__main__":
    main()
