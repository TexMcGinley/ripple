"""Small BACI 2024 extracts needed by the ICIO check (parts 7, 8, 9).

Reads the BACI HS22 V202601 2024 file (thousand USD) and writes to
data/derived/icio/:
    b7_discrete_imports_eu.csv   EU27 imports of discrete chips (854110, 854121,
                                 854129, 854130): total, from China, China share
    b7_china_chips_to_eu.csv     China -> each EU27 country: 8541, 8542, discrete
    b8_gallium_germanium.csv     HS 811292, 811299, 282560: world exports, China
                                 exports, China share, China -> EU27/DEU/USA/JPN/KOR/TWN
    b8_china_ga_ge_top_importers.csv  top 15 importers from China per code
    b9_twn_exports_by_hs6.csv    exporter 490 (Taiwan proxy) exports by HS6
Usage:
    python -I pipeline/icio/baci_extract_for_icio.py [BACI_DIR]
BACI_DIR defaults to data/raw/baci/BACI_HS22_V202601 in this repo.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd
import pyarrow as pa
import pyarrow.csv as pacsv

ROOT = Path(__file__).resolve().parents[2]
DERIVED = ROOT / "data" / "derived" / "icio"
DEFAULT_DIR = ROOT / "data" / "raw" / "baci" / "BACI_HS22_V202601"

DISCRETE = ["854110", "854121", "854129", "854130"]
GA_GE = ["811292", "811299", "282560"]
EU27_ISO3 = ["AUT", "BEL", "BGR", "HRV", "CYP", "CZE", "DNK", "EST", "FIN", "FRA",
             "DEU", "GRC", "HUN", "IRL", "ITA", "LVA", "LTU", "LUX", "MLT", "NLD",
             "POL", "PRT", "ROU", "SVK", "SVN", "ESP", "SWE"]
CHN, TWN = 156, 490


def main() -> None:
    bdir = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_DIR
    DERIVED.mkdir(parents=True, exist_ok=True)
    cc = pd.read_csv(bdir / "country_codes_V202601.csv")
    iso = dict(zip(cc.country_code, cc.country_iso3))
    name = dict(zip(cc.country_code, cc.country_name))
    # 58 (Belgium-Luxembourg) and 280 (Fed. Rep. of Germany) are historical
    # codes sharing ISO3 with current members; they carry no 2024 flows.
    eu_codes = [c for c in cc.loc[cc.country_iso3.isin(EU27_ISO3), "country_code"]
                if c not in (58, 280)]
    assert len(eu_codes) == 27, eu_codes

    tbl = pacsv.read_csv(
        bdir / "BACI_HS22_Y2024_V202601.csv",
        convert_options=pacsv.ConvertOptions(column_types={
            "t": pa.int16(), "i": pa.int32(), "j": pa.int32(), "k": pa.string(),
            "v": pa.float64(), "q": pa.float64()}))
    df = tbl.to_pandas()
    df["iso_j"] = df.j.map(iso)

    # Part 7: discrete chips into the EU
    d = df[df.k.isin(DISCRETE) & df.j.isin(eu_codes)]
    imp = d.groupby("j").v.sum().rename("discrete_imports_total_kusd")
    from_cn = d[d.i == CHN].groupby("j").v.sum().rename("discrete_imports_from_china_kusd")
    t7 = pd.concat([imp, from_cn], axis=1).fillna(0)
    t7.loc["EU27"] = t7.sum()
    t7["china_share"] = (t7.discrete_imports_from_china_kusd / t7.discrete_imports_total_kusd).round(4)
    t7.index = [iso.get(i, i) for i in t7.index]
    t7 = t7.sort_values("discrete_imports_from_china_kusd", ascending=False)
    t7.round(3).to_csv(DERIVED / "b7_discrete_imports_eu.csv", index_label="importer")
    print(t7.head(8))

    c = df[(df.i == CHN) & df.j.isin(eu_codes) & df.k.str[:4].isin(["8541", "8542"])].copy()
    c["group"] = c.k.str[:4]
    t7b = c.pivot_table(index="iso_j", columns="group", values="v", aggfunc="sum").fillna(0)
    t7b["discrete"] = c[c.k.isin(DISCRETE)].groupby("iso_j").v.sum()
    t7b = t7b.fillna(0)
    t7b.loc["EU27"] = t7b.sum()
    t7b.columns = [f"china_exports_{g}_kusd" for g in t7b.columns]
    t7b.sort_values("china_exports_8541_kusd", ascending=False).round(3).to_csv(
        DERIVED / "b7_china_chips_to_eu.csv", index_label="importer")

    # Part 8: gallium / germanium lines
    g = df[df.k.isin(GA_GE)]
    rows = []
    for k in GA_GE:
        gk = g[g.k == k]
        world = gk.v.sum()
        cn = gk[gk.i == CHN]
        row = {"hs6": k, "world_exports_kusd": world, "china_exports_kusd": cn.v.sum(),
               "china_share_of_world": round(cn.v.sum() / world, 4) if world else None,
               "china_exports_tonnes": cn.q.sum(),
               "china_to_eu27_kusd": cn[cn.j.isin(eu_codes)].v.sum()}
        for code, lab in [(276, "deu"), (842, "usa"), (392, "jpn"), (410, "kor"), (TWN, "twn")]:
            row[f"china_to_{lab}_kusd"] = cn[cn.j == code].v.sum()
        rows.append(row)
    t8 = pd.DataFrame(rows)
    tot = t8.drop(columns=["hs6", "china_share_of_world"]).sum()
    tot["hs6"] = "total"
    tot["china_share_of_world"] = round(tot.china_exports_kusd / tot.world_exports_kusd, 4)
    t8 = pd.concat([t8, tot.to_frame().T], ignore_index=True)
    t8.to_csv(DERIVED / "b8_gallium_germanium.csv", index=False)
    print(t8.T)
    top = (g[g.i == CHN].groupby(["k", "j"]).v.sum().reset_index()
           .sort_values(["k", "v"], ascending=[True, False]).groupby("k").head(15))
    top["importer"] = top.j.map(name)
    top["iso3"] = top.j.map(iso)
    top.rename(columns={"k": "hs6", "v": "value_kusd"})[["hs6", "iso3", "importer", "value_kusd"]].to_csv(
        DERIVED / "b8_china_ga_ge_top_importers.csv", index=False)

    # Part 9: Taiwan proxy exports by HS6 (for the bridge validation)
    t9 = df[df.i == TWN].groupby("k").v.sum().rename("value_kusd").reset_index()
    t9.rename(columns={"k": "hs6"}).round(3).to_csv(DERIVED / "b9_twn_exports_by_hs6.csv", index=False)
    print("TWN total exports kUSD", round(t9.value_kusd.sum(), 1), "rows", len(t9))


if __name__ == "__main__":
    main()
