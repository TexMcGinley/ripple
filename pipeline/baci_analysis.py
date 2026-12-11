"""Analyse CEPII BACI HS22 flows for HS 8541/8542 and Nexperia-relevant codes.

Reads the extracted 2024 file under data/raw/baci/, writes small summary CSV
files under data/derived/, and prints a short factual summary. Values are
kept in BACI's native unit (thousands of current USD) and also shown in USD.

Run after pipeline/baci_download.py:
    python pipeline/baci_analysis.py
"""

from __future__ import annotations

import os
import platform
import sys
import time
from pathlib import Path

import pandas as pd

BACI_RELEASE = "V202601"
BACI_HS_REVISION = "HS22"
YEAR = 2024

REPO_ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = REPO_ROOT / "data" / "raw" / "baci" / f"BACI_{BACI_HS_REVISION}_{BACI_RELEASE}"
DERIVED_DIR = REPO_ROOT / "data" / "derived"
FLOWS_PATH = RAW_DIR / f"BACI_{BACI_HS_REVISION}_Y{YEAR}_{BACI_RELEASE}.csv"
COUNTRY_PATH = RAW_DIR / f"country_codes_{BACI_RELEASE}.csv"
PRODUCT_PATH = RAW_DIR / f"product_codes_{BACI_HS_REVISION}_{BACI_RELEASE}.csv"
ZIP_PATH = REPO_ROOT / "data" / "raw" / "baci" / f"BACI_{BACI_HS_REVISION}_{BACI_RELEASE}.zip"

PRODUCT_HEADINGS = ("8541", "8542")
# HS22 has no 854150: the old photosensitive-device code was split. Discrete
# diodes/transistors/thyristors are these four HS6 codes.
DISCRETE_CODES = ("854110", "854121", "854129", "854130")
TAIWAN_CODE = 490  # "Other Asia, nes" - proxy for Taiwan, see FAQ.
HONG_KONG_CODE = 344
CHINA_CODE = 156

EU27_CODES = frozenset(
    {
        40, 56, 100, 191, 196, 203, 208, 233, 246, 251, 276, 300, 348, 372,
        380, 428, 440, 442, 470, 528, 616, 620, 642, 703, 705, 724, 752,
    }
)

DTYPES = {"t": "int16", "i": "int16", "j": "int16", "k": "str", "v": "float64", "q": "float64"}


def load_country_names(path: Path) -> dict[int, str]:
    countries = pd.read_csv(path, dtype={"country_code": "int16", "country_name": "str"})
    return dict(zip(countries["country_code"], countries["country_name"]))


def load_product_descriptions(path: Path) -> dict[str, str]:
    products = pd.read_csv(path, dtype={"code": "str", "description": "str"})
    return dict(zip(products["code"], products["description"]))


def load_flows_pandas(path: Path) -> tuple[pd.DataFrame, float]:
    started = time.perf_counter()
    flows = pd.read_csv(path, dtype=DTYPES)
    elapsed = time.perf_counter() - started
    return flows, elapsed


def time_pyarrow_load(path: Path) -> float:
    import pyarrow as pa
    import pyarrow.csv as pa_csv

    started = time.perf_counter()
    table = pa_csv.read_csv(
        path,
        convert_options=pa_csv.ConvertOptions(
            column_types={
                "t": pa.int16(),
                "i": pa.int16(),
                "j": pa.int16(),
                "k": pa.string(),
                "v": pa.float64(),
                "q": pa.float64(),
            }
        ),
    )
    elapsed = time.perf_counter() - started
    del table
    return elapsed


def filter_products(flows: pd.DataFrame) -> pd.DataFrame:
    heading = flows["k"].str[:4]
    return flows.loc[heading.isin(PRODUCT_HEADINGS)].copy()


def sum_value(frame: pd.DataFrame) -> float:
    return float(frame["v"].sum())


def exporter_rank(filtered: pd.DataFrame, code: int) -> tuple[int, int]:
    grouped = filtered.groupby("i")["v"].sum().sort_values(ascending=False)
    return int(grouped.index.get_loc(code) + 1), len(grouped)


def with_usd(frame: pd.DataFrame) -> pd.DataFrame:
    frame = frame.copy()
    frame["value_usd"] = frame["value_thousand_usd"] * 1000
    return frame


def taiwan_totals(filtered: pd.DataFrame, world_totals: pd.Series) -> pd.DataFrame:
    taiwan = filtered.loc[filtered["i"] == TAIWAN_CODE]
    rows = []
    for group, codes in (("8541", ("8541",)), ("8542", ("8542",)), ("8541+8542", PRODUCT_HEADINGS)):
        value = sum_value(taiwan.loc[taiwan["k"].str[:4].isin(codes)])
        world = float(world_totals.loc[list(codes)].sum())
        rows.append(
            {
                "product_group": group,
                "value_thousand_usd": round(value, 3),
                "value_usd": round(value * 1000, 2),
                "share_of_world_exports": round(value / world, 6) if world else 0.0,
            }
        )
    return pd.DataFrame(rows)


def taiwan_by_hs6(
    filtered: pd.DataFrame, descriptions: dict[str, str]
) -> pd.DataFrame:
    taiwan = filtered.loc[filtered["i"] == TAIWAN_CODE]
    taiwan_totals = taiwan.groupby("k")["v"].sum()
    world_totals = filtered.groupby("k")["v"].sum()
    all_codes = sorted(
        code for code in descriptions if code[:4] in PRODUCT_HEADINGS
    )
    total_value = float(taiwan_totals.sum())
    rows = []
    for code in all_codes:
        value = float(taiwan_totals.get(code, 0.0))
        world_value = float(world_totals.get(code, 0.0))
        rows.append(
            {
                "k": code,
                "description": descriptions[code],
                "value_thousand_usd": round(value, 3),
                "value_usd": round(value * 1000, 2),
                "share_of_taiwan_total": round(value / total_value, 6) if total_value else 0.0,
                "world_exports_thousand_usd": round(world_value, 3),
                "taiwan_share_of_world_exports": round(value / world_value, 6) if world_value else 0.0,
            }
        )
    return pd.DataFrame(rows)


def top_importers_from_taiwan(
    filtered: pd.DataFrame, countries: dict[int, str], top_n: int = 10
) -> pd.DataFrame:
    taiwan = filtered.loc[filtered["i"] == TAIWAN_CODE]
    grouped = (
        taiwan.groupby("j")["v"]
        .sum()
        .sort_values(ascending=False)
        .head(top_n)
        .reset_index()
    )
    total = float(taiwan["v"].sum())
    grouped = grouped.rename(columns={"j": "importer_code", "v": "value_thousand_usd"})
    grouped.insert(0, "rank", range(1, len(grouped) + 1))
    grouped["importer_name"] = grouped["importer_code"].map(countries).fillna("Unknown")
    grouped["share_of_taiwan_exports"] = (grouped["value_thousand_usd"] / total).round(6)
    grouped["value_thousand_usd"] = grouped["value_thousand_usd"].round(3)
    return with_usd(grouped)


def top_other_exporters(
    filtered: pd.DataFrame,
    countries: dict[int, str],
    world_total: float,
    top_n: int = 10,
) -> pd.DataFrame:
    grouped = filtered.groupby("i")["v"].sum().sort_values(ascending=False).reset_index()
    grouped = grouped.loc[grouped["i"] != TAIWAN_CODE].head(top_n)
    grouped = grouped.rename(columns={"i": "exporter_code", "v": "value_thousand_usd"})
    grouped.insert(0, "rank", range(1, len(grouped) + 1))
    grouped["exporter_name"] = grouped["exporter_code"].map(countries).fillna("Unknown")
    grouped["share_of_world_exports"] = (grouped["value_thousand_usd"] / world_total).round(6)
    grouped["is_hong_kong"] = grouped["exporter_code"] == HONG_KONG_CODE
    grouped["value_thousand_usd"] = grouped["value_thousand_usd"].round(3)
    return with_usd(grouped)


def hong_kong_by_heading(
    filtered: pd.DataFrame, world_totals: pd.Series
) -> pd.DataFrame:
    hk = filtered.loc[filtered["i"] == HONG_KONG_CODE]
    rows = []
    for group, codes in (("8541", ("8541",)), ("8542", ("8542",)), ("8541+8542", PRODUCT_HEADINGS)):
        value = sum_value(hk.loc[hk["k"].str[:4].isin(codes)])
        world = float(world_totals.loc[list(codes)].sum())
        rows.append(
            {
                "product_group": group,
                "value_thousand_usd": round(value, 3),
                "value_usd": round(value * 1000, 2),
                "share_of_world_exports": round(value / world, 6) if world else 0.0,
            }
        )
    return pd.DataFrame(rows)


def hong_kong_top_destinations(
    filtered: pd.DataFrame, countries: dict[int, str], top_n: int = 10
) -> pd.DataFrame:
    hk = filtered.loc[filtered["i"] == HONG_KONG_CODE]
    grouped = hk.groupby("j")["v"].sum().sort_values(ascending=False).head(top_n).reset_index()
    total = float(hk["v"].sum())
    grouped = grouped.rename(columns={"j": "importer_code", "v": "value_thousand_usd"})
    grouped.insert(0, "rank", range(1, len(grouped) + 1))
    grouped["importer_name"] = grouped["importer_code"].map(countries).fillna("Unknown")
    grouped["share_of_hk_exports"] = (grouped["value_thousand_usd"] / total).round(6)
    grouped["value_thousand_usd"] = grouped["value_thousand_usd"].round(3)
    return with_usd(grouped)


def china_discrete_to_eu(
    filtered: pd.DataFrame, countries: dict[int, str]
) -> pd.DataFrame:
    china_discrete = filtered.loc[
        (filtered["i"] == CHINA_CODE) & (filtered["k"].isin(DISCRETE_CODES))
    ]
    eu = china_discrete.loc[china_discrete["j"].isin(EU27_CODES)]
    grouped = eu.groupby("j")["v"].sum().sort_values(ascending=False).reset_index()
    total = float(eu["v"].sum())
    grouped = grouped.rename(columns={"j": "importer_code", "v": "value_thousand_usd"})
    grouped.insert(0, "rank", range(1, len(grouped) + 1))
    grouped["importer_name"] = grouped["importer_code"].map(countries).fillna("Unknown")
    grouped["share_of_china_discrete_to_eu"] = (
        grouped["value_thousand_usd"] / total
    ).round(6)
    grouped["value_thousand_usd"] = grouped["value_thousand_usd"].round(3)
    return with_usd(grouped)


def china_discrete_by_code(
    filtered: pd.DataFrame, descriptions: dict[str, str]
) -> pd.DataFrame:
    china_discrete = filtered.loc[
        (filtered["i"] == CHINA_CODE) & (filtered["k"].isin(DISCRETE_CODES))
    ]
    world = china_discrete.groupby("k")["v"].sum()
    eu = china_discrete.loc[china_discrete["j"].isin(EU27_CODES)].groupby("k")["v"].sum()
    rows = []
    for code in DISCRETE_CODES:
        world_value = float(world.get(code, 0.0))
        eu_value = float(eu.get(code, 0.0))
        rows.append(
            {
                "k": code,
                "description": descriptions[code],
                "china_exports_world_thousand_usd": round(world_value, 3),
                "china_exports_to_eu_thousand_usd": round(eu_value, 3),
                "share_to_eu_of_china_exports": round(eu_value / world_value, 6) if world_value else 0.0,
                "china_exports_world_usd": round(world_value * 1000, 2),
                "china_exports_to_eu_usd": round(eu_value * 1000, 2),
            }
        )
    return pd.DataFrame(rows)


def netherlands_china_flows(filtered: pd.DataFrame) -> pd.DataFrame:
    rows = []
    for direction, exporter, importer in (
        ("NL->CN", 528, CHINA_CODE),
        ("CN->NL", CHINA_CODE, 528),
    ):
        subset = filtered.loc[(filtered["i"] == exporter) & (filtered["j"] == importer)]
        for group, codes in (
            ("8541", ("8541",)),
            ("8542", ("8542",)),
            ("discrete", DISCRETE_CODES),
        ):
            if group == "discrete":
                matches = subset["k"].isin(codes)
            else:
                matches = subset["k"].str[:4] == group
            value = sum_value(subset.loc[matches])
            rows.append(
                {
                    "direction": direction,
                    "product_group": group,
                    "value_thousand_usd": round(value, 3),
                    "value_usd": round(value * 1000, 2),
                }
            )
    return pd.DataFrame(rows)


def main() -> None:
    for path in (FLOWS_PATH, COUNTRY_PATH, PRODUCT_PATH):
        if not path.exists():
            sys.exit(f"missing input: {path}. Run pipeline/baci_download.py first.")

    DERIVED_DIR.mkdir(parents=True, exist_ok=True)
    countries = load_country_names(COUNTRY_PATH)
    descriptions = load_product_descriptions(PRODUCT_PATH)

    print("timing pyarrow read_csv ...")
    pyarrow_seconds = time_pyarrow_load(FLOWS_PATH)
    print(f"pyarrow read_csv: {pyarrow_seconds:.2f}s")

    print("timing pandas read_csv ...")
    flows, pandas_seconds = load_flows_pandas(FLOWS_PATH)
    total_rows = len(flows)
    print(f"pandas read_csv: {pandas_seconds:.2f}s, rows={total_rows:,}")

    filtered = filter_products(flows)
    print(f"filtered rows for 8541/8542: {len(filtered):,}")
    del flows

    world_totals = filtered.groupby(filtered["k"].str[:4])["v"].sum()
    world_total = sum_value(filtered)

    taiwan_totals_frame = taiwan_totals(filtered, world_totals)
    taiwan_hs6_frame = taiwan_by_hs6(filtered, descriptions)
    taiwan_importers_frame = top_importers_from_taiwan(filtered, countries)
    exporters_frame = top_other_exporters(filtered, countries, world_total)
    hk_heading_frame = hong_kong_by_heading(filtered, world_totals)
    hk_dest_frame = hong_kong_top_destinations(filtered, countries)
    china_eu_frame = china_discrete_to_eu(filtered, countries)
    china_code_frame = china_discrete_by_code(filtered, descriptions)
    nl_cn_frame = netherlands_china_flows(filtered)
    taiwan_rank, exporter_count = exporter_rank(filtered, TAIWAN_CODE)
    hk_rank, _ = exporter_rank(filtered, HONG_KONG_CODE)

    outputs = {
        "baci_8541_8542_taiwan_totals.csv": taiwan_totals_frame,
        "baci_8541_8542_taiwan_by_hs6.csv": taiwan_hs6_frame,
        "baci_8541_8542_taiwan_top_importers.csv": taiwan_importers_frame,
        "baci_8541_8542_top_other_exporters.csv": exporters_frame,
        "baci_8541_8542_hk_by_heading.csv": hk_heading_frame,
        "baci_8541_8542_hk_top_destinations.csv": hk_dest_frame,
        "baci_nexperia_china_discrete_to_eu.csv": china_eu_frame,
        "baci_nexperia_china_discrete_by_code.csv": china_code_frame,
        "baci_nexperia_nl_cn_flows.csv": nl_cn_frame,
    }
    for name, frame in outputs.items():
        out_path = DERIVED_DIR / name
        frame.to_csv(out_path, index=False)
        print(f"wrote {out_path.relative_to(REPO_ROOT)} ({out_path.stat().st_size:,} bytes)")

    stats = pd.DataFrame(
        [
            ("baci_release", BACI_RELEASE),
            ("hs_revision", BACI_HS_REVISION),
            ("year", str(YEAR)),
            ("total_rows_2024", f"{total_rows:,}"),
            ("filtered_rows_8541_8542", f"{len(filtered):,}"),
            ("filtered_rows_8541", f"{int((filtered['k'].str[:4] == '8541').sum()):,}"),
            ("filtered_rows_8542", f"{int((filtered['k'].str[:4] == '8542').sum()):,}"),
            ("world_exports_8541_8542_thousand_usd", f"{world_total:.3f}"),
            ("total_exporters_in_filtered_data", str(exporter_count)),
            ("taiwan_exporter_rank", str(taiwan_rank)),
            ("hong_kong_exporter_rank", str(hk_rank)),
            ("pandas_read_csv_seconds", f"{pandas_seconds:.2f}"),
            ("pyarrow_read_csv_seconds", f"{pyarrow_seconds:.2f}"),
            ("zip_bytes", f"{ZIP_PATH.stat().st_size:,}"),
            ("csv_2024_bytes", f"{FLOWS_PATH.stat().st_size:,}"),
            ("country_codes_bytes", f"{COUNTRY_PATH.stat().st_size:,}"),
            ("product_codes_bytes", f"{PRODUCT_PATH.stat().st_size:,}"),
            ("python", sys.version.split()[0]),
            ("pandas", pd.__version__),
            ("platform", platform.platform()),
            ("cpu_count", str(os.cpu_count())),
        ],
        columns=["metric", "value"],
    )
    stats_path = DERIVED_DIR / "baci_run_stats.csv"
    stats.to_csv(stats_path, index=False)
    print(f"wrote {stats_path.relative_to(REPO_ROOT)}")
    print()
    print("KEY NUMBERS (BACI values are thousands of current USD)")
    print(f"world exports 8541+8542: {world_total:,.3f} thousand USD")
    print(taiwan_totals_frame.to_string(index=False))
    print()
    print("Taiwan exports by HS6:")
    print(taiwan_hs6_frame.to_string(index=False))
    print()
    print("Top 10 importers from Taiwan (8541+8542):")
    print(taiwan_importers_frame.to_string(index=False))
    print()
    print("Top 10 other exporters (8541+8542):")
    print(exporters_frame.to_string(index=False))
    print()
    print("Hong Kong by heading:")
    print(hk_heading_frame.to_string(index=False))
    print()
    print("Hong Kong top destinations:")
    print(hk_dest_frame.to_string(index=False))
    print()
    print("China discrete by code:")
    print(china_code_frame.to_string(index=False))
    print()
    print("China discrete exports to EU by importer:")
    print(china_eu_frame.to_string(index=False))
    print()
    print("Netherlands-China flows:")
    print(nl_cn_frame.to_string(index=False))


if __name__ == "__main__":
    main()