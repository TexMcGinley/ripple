"""Part 9 follow-up: compare Taiwan's C26 exports in ICIO and BACI, 2022-2024,
and list the HS codes behind BACI's C26 total in 2024.

Needs p9_hs22_to_icio.csv (from hs_isic_bridge.py), the ICIO 2022-2024 CSVs in
data/raw/icio/ and the BACI HS22 V202601 files.
Writes data/derived/icio/p9_twn_c26_trend.csv and p9_twn_c26_top_hs.csv.
Usage:  python -I pipeline/icio/twn_c26_trend.py [BACI_DIR]
"""

from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd
import pyarrow as pa
import pyarrow.csv as pacsv

sys.path.insert(0, str(Path(__file__).resolve().parent))
from icio_common import DERIVED, RAW, ROOT  # noqa: E402

TWN_BACI = 490


def icio_twn_c26(year: int) -> dict[str, float]:
    df = pd.read_csv(RAW / f"{year}_SML.csv", index_col=0)
    row = df.loc["TWN_C26"]
    cols = df.columns
    foreign = [c for c in cols if c != "OUT" and not c.startswith("TWN_")]
    return {"icio_output": float(row["OUT"]), "icio_exports": float(row[foreign].sum())}


def main() -> None:
    bdir = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "data" / "raw" / "baci" / "BACI_HS22_V202601"
    br = pd.read_csv(DERIVED / "p9_hs22_to_icio.csv", dtype={"hs22": str})
    c26_codes = set(br.loc[br.icio == "C26", "hs22"])        # codes mapping to C26 only
    rows, top = [], None
    for year in (2022, 2023, 2024):
        t = pacsv.read_csv(bdir / f"BACI_HS22_Y{year}_V202601.csv", convert_options=pacsv.ConvertOptions(
            column_types={"i": pa.int32(), "k": pa.string(), "v": pa.float64()},
            include_columns=["i", "k", "v"])).to_pandas()
        tw = t[t.i == TWN_BACI]
        c26 = tw[tw.k.isin(c26_codes)]
        chips = tw[tw.k.str[:4].isin(["8541", "8542"])]
        r = {"year": year, "baci_twn_all_goods": tw.v.sum() / 1000,
             "baci_twn_c26_codes": c26.v.sum() / 1000, "baci_twn_8541_8542": chips.v.sum() / 1000,
             "baci_twn_8471_computers": tw[tw.k.str[:4] == "8471"].v.sum() / 1000,
             **icio_twn_c26(year)}
        rows.append(r)
        if year == 2024:
            top = c26.groupby("k").v.sum().sort_values(ascending=False).head(12) / 1000
    out = pd.DataFrame(rows).round(1)
    out["ratio_baci_c26_over_icio_exports"] = (out.baci_twn_c26_codes / out.icio_exports).round(3)
    out["ratio_baci_chips_over_icio_exports"] = (out.baci_twn_8541_8542 / out.icio_exports).round(3)
    out.to_csv(DERIVED / "p9_twn_c26_trend.csv", index=False)
    print(out.T.to_string())
    prod = pd.read_csv(bdir / "product_codes_HS22_V202601.csv", dtype=str, encoding="latin-1")
    desc = dict(zip(prod.code, prod.description))
    topdf = pd.DataFrame({"hs6": top.index, "usd_m": top.values.round(1),
                          "description": [desc.get(k, "")[:90] for k in top.index]})
    topdf.to_csv(DERIVED / "p9_twn_c26_top_hs.csv", index=False)
    print(topdf.to_string(index=False))


if __name__ == "__main__":
    main()
