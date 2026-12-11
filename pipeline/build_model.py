"""Build Ripple's runtime model files in data/model/ from OECD ICIO and CEPII BACI.

Run from the repo root:  python -I pipeline/build_model.py

Inputs (gitignored, already on disk; see docs/data-check-icio.md and docs/data-check-baci.md):
    data/raw/icio/cache_2024.npz (or 2024_SML.csv), data/raw/icio/ReadMe_ICIO_small.xlsx
    data/raw/BACI/BACI_HS22_Y2024_V202601.csv, country_codes_V202601.csv,
    product_codes_HS22_V202601.csv, indicator_check_8541.csv, magnet_check_8505.csv
    data/derived/icio/p9_hs22_to_icio.csv

Outputs (committed): industries.csv, countries.csv, sectors.csv, links.csv,
sector_inputs.csv, exports.csv, products.json, indicators.json,
exporters.json, meta.json, run_report.json.

Units: every money value in data/model is current USD (not USD million), so the
files, the Relate store and the API all use one unit. ICIO is USD million and
BACI thousand USD; both are converted here.
"""

from __future__ import annotations

import csv
import datetime as dt
import json
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline" / "icio"))
from icio_common import load_2024  # noqa: E402

RAW_BACI = ROOT / "data" / "raw" / "BACI"
BRIDGE = ROOT / "data" / "derived" / "icio" / "p9_hs22_to_icio.csv"
OUT = ROOT / "data" / "model"

MUSD = 1e6          # ICIO unit -> USD
KUSD = 1e3          # BACI unit -> USD
LINK_MIN = 0.001    # keep a link if >= 0.1% of the buyer's intermediate inputs
DISPLAY_MIN = 0.02  # display flag if >= 2% of the buyer's intermediate inputs
EXPORT_MIN_USD = 1e4  # export rows under USD 10k are dropped (size; negligible)
BACI_YEAR = 2024
BACI_TAIWAN = 490   # CEPII's "Other Asia, nes", used as the Taiwan proxy

# Display names. ICIO labels are cleaned for the interface; TWN is "Taiwan"
# (ICIO: "Chinese Taipei", BACI: "Other Asia, nes"), stated in the data panel.
COUNTRY_NAMES = {
    "CHN": "China", "TWN": "Taiwan", "HKG": "Hong Kong", "KOR": "Korea",
    "VNM": "Viet Nam", "USA": "United States", "TUR": "Türkiye",
    "CIV": "Côte d'Ivoire", "STP": "São Tomé and Príncipe", "CYP": "Cyprus",
    "ISR": "Israel", "LAO": "Lao PDR", "RUS": "Russia", "SVK": "Slovakia",
    "COD": "DR Congo", "BRN": "Brunei", "GBR": "United Kingdom",
    "E_O": "Other Europe", "O_O": "Other Oceania", "ROW": "Rest of the world",
}

# Short sector names for the interface (ICIO codes, ISIC Rev.4 based).
SECTOR_SHORT = {
    "A01": "agriculture", "A02": "forestry", "A03": "fishing",
    "B05": "coal mining", "B06": "oil and gas extraction", "B07": "metal ore mining",
    "B08": "other mining", "B09": "mining services", "C10T12": "food and drink",
    "C13T15": "textiles and clothing", "C16": "wood products", "C17_18": "paper and printing",
    "C19": "refined petroleum", "C20": "chemicals", "C21": "pharmaceuticals",
    "C22": "rubber and plastics", "C23": "non-metallic minerals", "C24A": "iron and steel",
    "C24B": "non-ferrous metals", "C25": "metal products", "C26": "electronics",
    "C27": "electrical equipment", "C28": "machinery", "C29": "motor vehicles",
    "C301": "shipbuilding", "C302T309": "other transport equipment",
    "C31T33": "furniture and other manufacturing", "D": "electricity and gas",
    "E": "water and waste", "F": "construction", "G": "wholesale and retail",
    "H49": "land transport", "H50": "water transport", "H51": "air transport",
    "H52": "warehousing", "H53": "postal services", "I": "hotels and restaurants",
    "J58T60": "publishing and media", "J61": "telecoms", "J62_63": "IT services",
    "K": "finance", "L": "real estate", "M": "professional services",
    "N": "administrative services", "O": "public administration", "P": "education",
    "Q": "health", "R": "arts and recreation", "S": "other services", "T": "households",
}

# Noun used in shock sentences ("Taiwan cuts chip exports ..."). C26 holds all
# electronics; the data panel says so. Other sectors use their short name.
SECTOR_EXPORT_NOUN = {"C26": "chip"}

PRODUCTS = {
    "850511": {"name": "rare earth magnets", "noun": "rare earth magnet",
               "exporter": "CHN", "user_sectors": ["C27", "C28", "C29", "C301", "C302T309"]},
}
CHIP_CODES = ["854110", "854121", "854129", "854130", "854141", "854142",
              "854143", "854149", "854151", "854159", "854160", "854190",
              "854231", "854232", "854233", "854239", "854290"]


def write_json(path: Path, text: str) -> None:
    """Write JSON with LF newlines on every platform."""
    with path.open("w", newline=chr(10), encoding="utf-8") as f:
        f.write(text)


def fmt(v: float) -> str:
    """Compact number text: 7 significant digits, no trailing noise."""
    return f"{v:.7g}"


def load_area_names() -> dict[str, str]:
    df = pd.read_excel(ROOT / "data" / "raw" / "icio" / "ReadMe_ICIO_small.xlsx",
                       sheet_name="Area", header=None)
    names: dict[str, str] = {}
    for code_col, name_col in ((2, 3), (5, 6)):
        for code, name in zip(df.iloc[3:60, code_col], df.iloc[3:60, name_col]):
            if isinstance(code, str) and isinstance(name, str):
                names[code.strip()] = name.strip()
    names.update(COUNTRY_NAMES)
    return names


def load_sector_names() -> dict[str, str]:
    df = pd.read_excel(ROOT / "data" / "raw" / "icio" / "ReadMe_ICIO_small.xlsx",
                       sheet_name="Activities", header=None)
    return {str(c).strip(): str(n).strip() for c, n in zip(df.iloc[3:53, 2], df.iloc[3:53, 3])}


def write_csv(path: Path, header: list[str], rows) -> int:
    n = 0
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(header)
        for r in rows:
            w.writerow(r)
            n += 1
    return n


def build_icio(report: dict) -> dict:
    t0 = time.perf_counter()
    d = load_2024()
    n = len(d.labels)
    Z = d.Z
    x = d.x
    inputs = Z.sum(axis=0)                       # intermediate inputs per buyer
    area_names = load_area_names()
    sector_names = load_sector_names()
    countries = list(dict.fromkeys(d.country.tolist()))
    sectors = list(dict.fromkeys(d.industry.tolist()))
    economies = countries[: countries.index("ZMB") + 1]  # ISO3 economies; the rest are regional aggregates

    # industries.csv
    write_csv(OUT / "industries.csv",
              ["id", "country", "sector", "sector_name", "country_name", "output_usd",
               "intermediate_inputs_usd"],
              ((d.labels[i], d.country[i], d.industry[i], SECTOR_SHORT[d.industry[i]],
                area_names.get(d.country[i], d.country[i]), fmt(x[i] * MUSD), fmt(inputs[i] * MUSD))
               for i in range(n)))

    # countries.csv
    out_by_country = pd.Series(x).groupby(d.country).sum()
    write_csv(OUT / "countries.csv", ["iso3", "name", "output_usd", "is_economy"],
              ((c, area_names.get(c, c), fmt(out_by_country[c] * MUSD), int(c in economies))
               for c in countries))

    # sectors.csv
    write_csv(OUT / "sectors.csv", ["code", "name", "short_name", "export_noun"],
              ((s, sector_names.get(s, s), SECTOR_SHORT[s], SECTOR_EXPORT_NOUN.get(s, SECTOR_SHORT[s]))
               for s in sectors))

    # links.csv: buyer rule at 0.1%, display flag at 2% (self-loops never displayed)
    with np.errstate(divide="ignore", invalid="ignore"):
        share_of_inputs = np.where(inputs[None, :] > 0, Z / inputs[None, :], 0.0)
    keep = (share_of_inputs >= LINK_MIN) & (Z > 0)
    ii, jj = np.nonzero(keep)
    vals = Z[ii, jj]
    input_share = np.where(x[jj] > 0, vals / np.where(x[jj] > 0, x[jj], 1), 0.0)
    alloc_share = np.where(x[ii] > 0, vals / np.where(x[ii] > 0, x[ii], 1), 0.0)
    display = (share_of_inputs[ii, jj] >= DISPLAY_MIN) & (ii != jj)
    n_links = write_csv(OUT / "links.csv",
                        ["seller", "buyer", "value_usd", "input_share", "alloc_share", "display"],
                        ((d.labels[a], d.labels[b], fmt(v * MUSD), fmt(s1), fmt(s2), int(f))
                         for a, b, v, s1, s2, f in zip(ii, jj, vals, input_share, alloc_share, display)))
    report["links"] = {"count": n_links, "display_count": int(display.sum()),
                       "cross_border": int((d.country[ii] != d.country[jj]).sum()),
                       "flow_value_kept_share": float(vals.sum() / Z.sum())}

    # sector_inputs.csv: full-table inputs per buyer from each supplier sector
    sec_idx = {s: k for k, s in enumerate(sectors)}
    sid = np.array([sec_idx[s] for s in d.industry])
    S = np.zeros((len(sectors), n))
    np.add.at(S, sid, Z)
    rows = ((d.labels[j], sectors[k], fmt(S[k, j] * MUSD))
            for j in range(n) for k in range(len(sectors)) if S[k, j] > 0)
    report["sector_inputs_rows"] = write_csv(OUT / "sector_inputs.csv",
                                             ["buyer", "sector", "value_usd"], rows)

    # exports.csv: intermediate + final demand of each foreign destination
    cidx = {c: k for k, c in enumerate(countries)}
    cid = np.array([cidx[c] for c in d.country])
    E = np.zeros((n, len(countries)))
    np.add.at(E.T, cid, Z.T)                     # E[i, c] += Z[i, j] for j in c
    fd_cid = np.array([cidx[c] for c in d.fd_country])
    np.add.at(E.T, fd_cid, d.FD.T)
    E[np.arange(n), cid] = 0.0                   # domestic sales are not exports
    E = np.maximum(E, 0.0)                       # negative inventory changes
    rows = ((d.labels[i], countries[c], fmt(E[i, c] * MUSD))
            for i in range(n) for c in np.flatnonzero(E[i] * MUSD >= EXPORT_MIN_USD))
    report["exports_rows"] = write_csv(OUT / "exports.csv", ["industry", "country", "value_usd"], rows)
    report["exports_dropped_share"] = float(E[E * MUSD < EXPORT_MIN_USD].sum() / max(E.sum(), 1e-12))

    report["industries"] = n
    report["countries"] = len(countries)
    report["economies"] = len(economies)
    report["world_output_usd"] = float(x.sum() * MUSD)
    report["icio_seconds"] = round(time.perf_counter() - t0, 1)
    return {"labels": d.labels, "countries": countries, "economies": set(economies),
            "area_names": area_names, "Z": Z, "country": d.country, "industry": d.industry}


def load_baci() -> tuple[pd.DataFrame, dict[int, str], dict[str, str]]:
    codes = pd.read_csv(RAW_BACI / "country_codes_V202601.csv", dtype=str, keep_default_na=False)
    code_to_iso = {int(c): iso for c, iso in zip(codes.country_code, codes.country_iso3)}
    code_to_iso[BACI_TAIWAN] = "TWN"
    iso_names = {iso: name for iso, name in zip(codes.country_iso3, codes.country_name)}
    wanted = {int(k) for k in list(PRODUCTS) + CHIP_CODES}
    parts = []
    for chunk in pd.read_csv(RAW_BACI / f"BACI_HS22_Y{BACI_YEAR}_V202601.csv",
                             usecols=["i", "j", "k", "v"], chunksize=2_000_000,
                             dtype={"i": "int32", "j": "int32", "k": "int32", "v": "float64"}):
        parts.append(chunk[chunk.k.isin(wanted)])
    df = pd.concat(parts, ignore_index=True)
    df["exp"] = df.i.map(code_to_iso)
    df["imp"] = df.j.map(code_to_iso)
    df["usd"] = df.v * KUSD
    return df, code_to_iso, iso_names


def build_products(icio: dict, report: dict) -> None:
    df, _, iso_names = load_baci()
    names = dict(iso_names)
    names.update(icio["area_names"])
    names.update(COUNTRY_NAMES)
    bridge = pd.read_csv(BRIDGE, dtype=str).set_index("hs22")
    economies = icio["economies"]

    def name_of(iso: str) -> str:
        return names.get(iso, iso)

    products: dict = {}
    exporters: dict = {}

    # Product shock data: 850511 from China
    for hs6, spec in PRODUCTS.items():
        sub = df[df.k == int(hs6)]
        exporter = spec["exporter"]
        from_exp = sub[sub.exp == exporter].groupby("imp").usd.sum()
        importer_total = sub.groupby("imp").usd.sum()
        world = float(sub.usd.sum())
        to_rows = []
        for iso, usd in from_exp.sort_values(ascending=False).items():
            to_rows.append({"iso3": iso, "name": name_of(iso), "value_usd": round(float(usd)),
                            "importer_total_usd": round(float(importer_total.get(iso, 0.0))),
                            "in_model": iso in economies})
        products[hs6] = {
            "hs6": hs6, "name": spec["name"], "noun": spec["noun"], "year": BACI_YEAR,
            "exporter": exporter, "source_sector": bridge.loc[hs6, "icio"],
            "user_sectors": spec["user_sectors"],
            "end_use_source_sectors": [bridge.loc[hs6, "icio"], "C27"],
            "exporter_total_usd": round(float(from_exp.sum())),
            "world_exports_usd": round(world),
            "exporter_world_share": float(from_exp.sum() / world),
            "to": to_rows,
        }
        exporters[hs6] = exporter_list(sub, exporter, name_of)
        report[f"product_{hs6}"] = {"exporter_total_usd": products[hs6]["exporter_total_usd"],
                                    "destinations": len(to_rows),
                                    "destinations_not_in_model": sum(not r["in_model"] for r in to_rows)}

    # Taiwan chips (8541 + 8542): exports by destination and world exporter list
    chips = df[df.k.isin([int(c) for c in CHIP_CODES])]
    twn = chips[chips.exp == "TWN"].groupby("imp").usd.sum().sort_values(ascending=False)
    products["8541_8542"] = {
        "hs6": "8541_8542", "name": "semiconductors (HS 8541 and 8542)", "year": BACI_YEAR,
        "exporter": "TWN", "source_sector": "C26", "codes": CHIP_CODES,
        "exporter_total_usd": round(float(twn.sum())),
        "world_exports_usd": round(float(chips.usd.sum())),
        "exporter_world_share": float(twn.sum() / chips.usd.sum()),
        "to": [{"iso3": iso, "name": name_of(iso), "value_usd": round(float(v))} for iso, v in twn.items()],
    }
    exporters["8541_8542"] = exporter_list(chips, "TWN", name_of)
    write_json(OUT / "products.json", json.dumps(products, indent=1, ensure_ascii=False))
    write_json(OUT / "exporters.json", json.dumps(exporters, indent=1, ensure_ascii=False))


def exporter_list(sub: pd.DataFrame, shocked: str, name_of) -> dict:
    by_exp = sub.groupby("exp").usd.sum().sort_values(ascending=False)
    world = float(by_exp.sum())
    others = by_exp.drop(labels=[shocked], errors="ignore").head(10)
    rows = [{"iso3": shocked, "name": name_of(shocked), "value_usd": round(float(by_exp.get(shocked, 0.0))),
             "world_share": float(by_exp.get(shocked, 0.0) / world), "shocked": True}]
    rows += [{"iso3": iso, "name": name_of(iso), "value_usd": round(float(v)),
              "world_share": float(v / world), "shocked": False} for iso, v in others.items()]
    return {"year": BACI_YEAR, "world_exports_usd": round(world), "rows": rows}


def build_indicators() -> None:
    ind = pd.read_csv(RAW_BACI / "indicator_check_8541.csv")
    ind = ind[ind.year == 2024]
    chips = []
    for rd in ind.to_dict("records"):
        tests = {
            "hhi_gt_0_4": bool(rd["pass_hhi_gt_0.4"]),
            "extra_eu_share_gt_50pct": bool(rd["pass_extra_share_gt_50pct"]),
            "imports_gt_exports_extra": bool(rd["pass_imp_gt_exp_extra"]),
            "imports_gt_exports_total": bool(rd["pass_imp_gt_exp_total"]),
            "oecd_hhi_gt_2x_world": bool(rd["pass_oecd_hhi_gt_2x_world"]),
        }
        chips.append({"hs6": str(rd["hs6"]), "year": 2024, "hhi": rd["hhi"],
                      "china_share": rd["china_share"], "top_supplier": rd["top_supplier"],
                      "top_share": rd["top_share"],
                      "extra_eu_imports_usd": round(rd["extra_eu_imports_usd_m"] * MUSD),
                      "tests": tests, "eu_tests_passed": sum(list(tests.values())[:4]),
                      "flagged": sum(list(tests.values())[:4]) >= 3})
    # HHI and China-share ranges across 2022-2024 for 854129 (shown as context)
    all_years = pd.read_csv(RAW_BACI / "indicator_check_8541.csv")
    t = all_years[all_years.hs6 == 854129]
    chip_range = {"hs6": "854129", "years": [2022, 2024],
                  "hhi_min": float(t.hhi.min()), "hhi_max": float(t.hhi.max()),
                  "china_share_min": float(t.china_share.min()), "china_share_max": float(t.china_share.max())}

    mag = pd.read_csv(RAW_BACI / "magnet_check_8505.csv", dtype=str)
    mag = mag[mag.year == "2024"]

    def val(table: str, group: str, metric: str) -> str:
        hit = mag[(mag.table == table) & (mag.group == group) & (mag.metric == metric)]
        if len(hit) != 1:
            raise KeyError((table, group, metric))
        return str(hit.value.iloc[0])

    tests = {
        "hhi_gt_0_4": val("eu_tests", "EU27", "pass_hhi_gt_0.4") == "True",
        "extra_eu_share_gt_50pct": val("eu_tests", "EU27", "pass_extra_share_gt_50pct") == "True",
        "imports_gt_exports_extra": val("eu_tests", "EU27", "pass_imp_gt_exp_extra") == "True",
        "imports_gt_exports_total": val("eu_tests", "EU27", "pass_imp_gt_exp_total") == "True",
        "oecd_hhi_gt_2x_world": val("eu_tests", "EU27", "pass_oecd_hhi_gt_2x_world") == "True",
    }
    shares = {}
    for label, group in (("EU27 (extra-EU imports)", "EU27 (extra-EU only)"),
                         ("Germany", "Germany (all partners)"), ("United States", "United States"),
                         ("Japan", "Japan")):
        shares[label] = {"china_share": float(val("importer_concentration", group, "china_share")),
                         "hhi": float(val("importer_concentration", group, "hhi")),
                         "top_supplier": val("importer_concentration", group, "top_supplier"),
                         "import_value_usd": round(float(val("importer_concentration", group, "import_value")) * MUSD)}
    magnets = {
        "hs6": "850511", "year": 2024,
        "hhi_extra_eu": float(val("importer_concentration", "EU27 (extra-EU only)", "hhi")),
        "world_export_hhi": float(val("world_export_hhi", "World", "hhi_all_exporters")),
        "tests": tests, "eu_tests_passed": int(val("eu_tests", "EU27", "tests_passed_of_5")),
        "china_world_share": float(val("china_totals", "China", "china_share_of_world")),
        "china_exports_usd": round(float(val("china_totals", "China", "export_value")) * MUSD),
        "china_shares": shares,
    }
    out = {"850511": magnets, "chips_8541": chips, "chips_854129_range": chip_range,
           "source": "CEPII BACI HS22 V202601; EU screen as in docs/data-check-baci.md"}
    write_json(OUT / "indicators.json", json.dumps(out, indent=1, ensure_ascii=False))


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    t0 = time.perf_counter()
    report: dict = {}
    icio = build_icio(report)
    build_products(icio, report)
    build_indicators()
    meta = {
        "run_date": dt.date.today().isoformat(),
        "units": "current USD",
        "link_threshold": LINK_MIN, "display_threshold": DISPLAY_MIN,
        "export_min_usd": EXPORT_MIN_USD,
        "data": [
            {"name": "OECD Inter-Country Input-Output Tables", "edition": "2026", "year": 2024,
             "file": "2024_SML.csv", "licence": "OECD Terms and Conditions",
             "credit": "OECD. (2026) OECD Inter-Country Input-Output Tables, https://oe.cd/icio"},
            {"name": "CEPII BACI", "edition": "HS22 V202601", "year": BACI_YEAR,
             "licence": "Etalab Open Licence 2.0",
             "credit": "Gaulier, G. and Zignago, S. (2010) BACI: International Trade Database at the Product-Level, CEPII"},
            {"name": "UNSD HS 2022 to ISIC Rev.4 correlation tables", "licence": "terms to confirm",
             "credit": "United Nations Statistics Division"},
        ],
        "rows": report,
        "build_seconds": round(time.perf_counter() - t0, 1),
    }
    write_json(OUT / "meta.json", json.dumps(meta, indent=1, ensure_ascii=False))
    print(json.dumps(meta, indent=1))


if __name__ == "__main__":
    main()
