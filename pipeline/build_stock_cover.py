"""Days of stock per ICIO manufacturing sector from US Census data on FRED.

Run from the repo root:  python -I pipeline/build_stock_cover.py [--refresh]

Source: US Census Bureau, Annual Integrated Economic Survey (AIES), republished
on FRED (Federal Reserve Bank of St. Louis). Public domain; citation requested.
One CSV per series, no API key:
    https://fred.stlouisfed.org/graph/fredgraph.csv?id=<SERIES>
    AIES<NAICS>INMUS  materials and supplies inventories, end of year, thousand USD
    AIES<NAICS>TCMUS  total cost of materials, year, thousand USD

Formula per ICIO sector:
    days = average(inventory end 2023, inventory end 2024), summed over its NAICS codes
           / (cost of materials 2024, summed over its NAICS codes / 365)
The average of two year-end stocks approximates the average stock over 2024.
If FRED has no end-2023 stock but has end-2022 and end-2024 (NAICS 335, ICIO C27),
end-2023 is estimated as the midpoint of the two, then the same average is used.

Raw downloads go to data/raw/fred/ (gitignored; reused unless --refresh).
Outputs (committed): data/derived/stock/aies_stock_days.csv (one row per ICIO
sector), aies_stock_days_by_naics.csv (one row per NAICS code) and
data/model/stock_cover.json (the days of stock the app and both engines use:
measured values for manufacturing, a benchmark for raw materials and
construction, labeled assumptions for services, utilities and transport).
Standard library only.
"""

from __future__ import annotations

import csv
import datetime as dt
import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw" / "fred"
DERIVED = ROOT / "data" / "derived" / "stock"
MODEL = ROOT / "data" / "model"
FRED_URL = "https://fred.stlouisfed.org/graph/fredgraph.csv?id={}"
USER_AGENT = "Mozilla/5.0 (compatible; ripple-pipeline)"

INV_YEARS = (2023, 2024)
COST_YEAR = 2024
ESTIMATE_BEFORE = 2022  # end-2023 is estimated from end-2022 and end-2024 when only 2023 is missing
ESTIMATED_NOTE = "end-2023 stock not published; estimated as the midpoint of end-2022 and end-2024"

# ICIO sector -> NAICS codes, each with a sign (C20 is 325 minus 3254).
MAPPING: dict[str, list[tuple[str, int]]] = {
    "C10T12": [("311", 1), ("312", 1)],
    "C13T15": [("313", 1), ("314", 1), ("315", 1), ("316", 1)],
    "C16": [("321", 1)],
    "C17_18": [("322", 1), ("323", 1)],
    "C19": [("324", 1)],
    "C20": [("325", 1), ("3254", -1)],
    "C21": [("3254", 1)],
    "C22": [("326", 1)],
    "C23": [("327", 1)],
    "C24A": [("3311", 1), ("3312", 1), ("33151", 1)],
    "C24B": [("3313", 1), ("3314", 1), ("33152", 1)],
    "C25": [("332", 1)],
    "C26": [("334", 1)],
    "C27": [("335", 1)],
    "C28": [("333", 1)],
    "C29": [("3361", 1), ("3362", 1), ("3363", 1)],
    "C301": [("3366", 1)],
    "C302T309": [("3364", 1), ("3365", 1), ("3369", 1)],
    "C31T33": [("337", 1), ("339", 1)],
}

C29_NAMES = {
    "3361": "motor vehicle assembly",
    "3362": "bodies and trailers",
    "3363": "motor vehicle parts",
}


def series_id(naics: str, kind: str) -> str:
    return f"AIES{naics}{kind}MUS"


def fetch(series: str, refresh: bool) -> dict[int, float] | None:
    """Year -> value (thousand USD), or None if FRED has no such series."""
    RAW.mkdir(parents=True, exist_ok=True)
    path = RAW / f"{series}.csv"
    if refresh or not path.exists():
        # FRED stalls on a bare client name; a browser-style name works.
        request = urllib.request.Request(FRED_URL.format(series), headers={"User-Agent": USER_AGENT})
        for attempt in range(3):
            try:
                with urllib.request.urlopen(request, timeout=60) as response:
                    path.write_bytes(response.read())
                break
            except urllib.error.HTTPError as error:
                if error.code in (400, 404):
                    return None
                raise
            except (TimeoutError, ConnectionError, urllib.error.URLError):
                if attempt == 2:
                    raise
                time.sleep(2 * (attempt + 1))
        time.sleep(0.2)
    values: dict[int, float] = {}
    with path.open(newline="", encoding="utf-8") as handle:
        reader = csv.reader(handle)
        header = next(reader, None)
        if not header or len(header) < 2 or header[1] != series:
            return None
        for row in reader:
            if len(row) < 2 or row[1] in ("", "."):
                continue  # suppressed or not published
            values[int(row[0][:4])] = float(row[1])
    return values


def parent(naics: str) -> str | None:
    return naics[:-1] if len(naics) > 3 else None


class NaicsValues:
    def __init__(self, code: str, used: str, inv: dict[int, float], cost: dict[int, float], notes: list[str]):
        self.code = code          # the NAICS code asked for
        self.used = used          # the code whose series were used (a parent if the code had none)
        self.inv = inv
        self.cost = cost
        self.notes = notes

    @property
    def avg_inventory(self) -> float:
        known = [self.inv[y] for y in INV_YEARS if y in self.inv]
        return sum(known) / len(known)

    @property
    def days(self) -> float:
        return self.avg_inventory / (self.cost[COST_YEAR] / 365.0)

    @property
    def series(self) -> list[str]:
        return [series_id(self.used, "IN"), series_id(self.used, "TC")]


def load_naics(code: str, refresh: bool) -> NaicsValues | None:
    """Series for one NAICS code, walking up to the closest parent that has them."""
    notes: list[str] = []
    candidate: str | None = code
    while candidate:
        inv = fetch(series_id(candidate, "IN"), refresh)
        cost = fetch(series_id(candidate, "TC"), refresh)
        if inv and cost and INV_YEARS[-1] in inv and COST_YEAR in cost:
            if candidate != code:
                notes.append(f"NAICS {code} has no series; used parent {candidate}")
            if INV_YEARS[0] not in inv and ESTIMATE_BEFORE in inv:
                inv = {**inv, INV_YEARS[0]: (inv[ESTIMATE_BEFORE] + inv[INV_YEARS[1]]) / 2}
                notes.append(f"NAICS {candidate} {ESTIMATED_NOTE}")
            missing = [y for y in INV_YEARS if y not in inv]
            if missing:
                notes.append(
                    f"NAICS {candidate} inventory for {', '.join(map(str, missing))} not published; "
                    f"used the end-{INV_YEARS[-1]} stock alone"
                )
            return NaicsValues(code, candidate, inv, cost, notes)
        candidate = parent(candidate)
    return None


def fmt(value: float | None) -> str:
    return "" if value is None else f"{value:.0f}"


# --- data/model/stock_cover.json -------------------------------------------

AIES_SOURCE = "US Census Bureau, Annual Integrated Economic Survey (AIES), via FRED"
BENCHMARK_SECTORS = ["A01", "A02", "A03", "B05", "B06", "B07", "B08", "F"]
BENCHMARK = {
    "days": 39,
    "source": 'Guasch and Kogan, "Just-in-Case Inventories: A Cross-Country Analysis", '
              "World Bank Policy Research Working Paper 3012 (2003)",
    "year": 2003,
    "basis": "benchmark",
    "method": "The median US industry holds about 0.106 of a year of raw materials = 39 days. "
              "An old, general figure, not specific to this sector.",
}
ASSUMPTION_BUYERS = ["B09", "D", "E", "G", "H49", "H50", "H51", "H52", "H53", "I", "J58T60", "J61", "J62_63",
                     "K", "L", "M", "N", "O", "P", "Q", "R", "S", "T"]
ASSUMPTION_SOURCE = (
    'Hallegatte, S. (2012), "Modeling the Roles of Heterogeneity, Substitution, and Inventories in the '
    'Assessment of Natural Disaster Economic Costs", World Bank Policy Research Working Paper 6047, '
    "sections 3.1.1 and 3.2"
)
ASSUMPTION_BUYER_METHOD = (
    "Modelling choice: services hold little physical input stock, so 3 days for inputs from services, "
    "utilities and transport. Hallegatte (2012) allows at most three days for supplies that cannot be stocked."
)
UNSTOCKABLE_SUPPLIERS = ["D", "E", "H49", "H50", "H51", "H52", "H53"]
ASSUMPTION_SUPPLIER_METHOD = (
    "Modelling choice: electricity, water and transport cannot be stocked, so 3 days "
    "(Hallegatte 2012: non-stockable supplies last at most three days)."
)
# Inputs a service buyer takes from goods suppliers (A01 to C31T33, and F). B09 (mining support
# services) is in that range but is a service, so it is not a goods supplier.
GOODS_SUPPLIER_END = "C31T33"
GOODS_SUPPLIER_EXTRA = ["F"]
NOT_GOODS = ["B09"]
GOODS_INPUT_METHOD = (
    "Service and utility buyers hold little stock of services, but they do buy goods (computers, supplies, "
    "parts). For inputs from goods suppliers they get the median US industry benchmark: about 0.106 of a year "
    "of raw materials = 39 days. An old, general figure, not specific to this buyer."
)
CHIP_SOURCE = (
    'US Department of Commerce, "Results from Semiconductor Supply Chain Request for Information", 25 Jan 2022'
)
CHIP_OPTIONS = [
    {"name": "normal", "label": "Normal", "days": 40, "year": 2019, "basis": "measured",
     "method": "US Department of Commerce survey: median buyer inventory of hard-to-get chips was 40 days in 2019."},
    {"name": "thin", "label": "Thin", "days": 5, "year": 2021, "basis": "measured",
     "method": "Same survey: under 5 days in 2021, during the chip shortage."},
]
CHIP_DEFAULT = "normal"


def billions(kusd: float) -> str:
    return f"USD {kusd / 1e6:.1f}B"


def goods_suppliers(codes: list[str]) -> list[str]:
    """Sector codes from the first through C31T33 in file order, plus F, without B09."""
    last = codes.index(GOODS_SUPPLIER_END)
    return [c for c in codes[: last + 1] if c not in NOT_GOODS] + GOODS_SUPPLIER_EXTRA


def whole_days(days: float) -> int:
    return int(days + 0.5)


def sector_codes() -> list[str]:
    with (MODEL / "sectors.csv").open(newline="", encoding="utf-8") as handle:
        return [row["code"] for row in csv.DictReader(handle)]


def measured_rule(row: dict[str, str]) -> dict:
    days = float(row["days"])
    avg = float(row["average_inventory_kusd"])
    cost = float(row["cost_2024_kusd"])
    if ESTIMATED_NOTE in row["note"]:
        when = "average of end 2023 and end 2024; end 2023 estimated as the midpoint of end 2022 and end 2024"
    elif row["inventory_2023_kusd"]:
        when = "average of end 2023 and end 2024"
    else:
        when = "end 2024 only; 2023 not published"
    return {
        "buyer": row["icio_sector"],
        "days": whole_days(days),
        "source": AIES_SOURCE,
        "series": row["series_ids"].split(" "),
        "year": COST_YEAR,
        "basis": "measured",
        "method": f"US Census {COST_YEAR}: {billions(avg)} of materials in stock ({when}) for {billions(cost)} "
                  f"a year of materials used = {days:.1f} days.",
    }


def write_stock_cover(sector_rows: list[dict[str, str]]) -> list[dict]:
    measured = {row["icio_sector"]: row for row in sector_rows if row["days"]}
    defaults = []
    fallbacks = []
    for code in sector_codes():
        if code in measured:
            defaults.append(measured_rule(measured[code]))
        elif code in BENCHMARK_SECTORS or code in MAPPING:
            if code in MAPPING:
                fallbacks.append(code)
            defaults.append({"buyer": code, **BENCHMARK})
        elif code in ASSUMPTION_BUYERS:
            defaults.append({"buyer": code, "days": 3, "source": ASSUMPTION_SOURCE, "year": None,
                             "basis": "assumption", "method": ASSUMPTION_BUYER_METHOD})
        else:
            raise SystemExit(f"Sector {code} has no rule for days of stock")
    chip = next(o for o in CHIP_OPTIONS if o["name"] == CHIP_DEFAULT)
    overrides = [{
        "supplier": "C26",
        "buyer": "*",
        "days": chip["days"],
        "source": CHIP_SOURCE,
        "year": chip["year"],
        "basis": chip["basis"],
        "method": chip["method"],
        "active": CHIP_DEFAULT,
        "options": [{**o, "source": CHIP_SOURCE} for o in CHIP_OPTIONS],
    }]
    for supplier in UNSTOCKABLE_SUPPLIERS:
        overrides.append({"supplier": supplier, "buyer": "*", "days": 3, "source": ASSUMPTION_SOURCE, "year": None,
                          "basis": "assumption", "method": ASSUMPTION_SUPPLIER_METHOD})
    # One rule for the 23 service and utility buyers: inputs from goods suppliers get the benchmark.
    # A group rule has supplier "@goods" and buyer "@services" plus the member lists. It ranks below
    # the supplier-into-any-buyer rules above (chips and non-stockable suppliers win) and above the
    # buyer's own default.
    overrides.append({
        "supplier": "@goods",
        "buyer": "@services",
        "supplierIn": goods_suppliers(sector_codes()),
        "buyerIn": ASSUMPTION_BUYERS,
        "days": BENCHMARK["days"],
        "source": BENCHMARK["source"],
        "year": BENCHMARK["year"],
        "basis": "benchmark",
        "method": GOODS_INPUT_METHOD,
    })
    document = {
        "description": (
            "Days of stock a buyer holds of its inputs. A buyer runs short only after this many days. "
            "Lookup order: (supplier, buyer), (supplier, any buyer), a group rule (goods suppliers into "
            "service buyers), (any supplier, buyer). "
            "Each value has a basis: measured (computed from data for that sector), benchmark (a published "
            "general figure) or assumption (a labeled modelling choice). US values stand in for every country. "
            "The group rule has member lists in supplierIn and buyerIn. "
            "Written by pipeline/build_stock_cover.py; used by the time model "
            "(docs/engine-cypher-spec.md sections 3 and 5)."
        ),
        "written": dt.date.today().isoformat(),
        "formula": "days = average(materials inventory end 2023, end 2024) / (cost of materials 2024 / 365), "
                   "summed over the NAICS codes of each ICIO sector (data/derived/stock/aies_stock_days.csv)",
        "defaults": defaults,
        "overrides": overrides,
    }
    with (MODEL / "stock_cover.json").open("w", encoding="utf-8", newline="\n") as handle:
        json.dump(document, handle, indent=2, ensure_ascii=False)
        handle.write("\n")
    return fallbacks


def main() -> int:
    refresh = "--refresh" in sys.argv
    DERIVED.mkdir(parents=True, exist_ok=True)
    cache: dict[str, NaicsValues | None] = {}

    def get(code: str) -> NaicsValues | None:
        if code not in cache:
            cache[code] = load_naics(code, refresh)
        return cache[code]

    sector_rows = []
    for sector, parts in MAPPING.items():
        values = [(get(code), sign) for code, sign in parts]
        codes = " ".join(("minus " if sign < 0 else "") + code for code, sign in parts)
        notes = [note for v, _ in values if v for note in v.notes]
        used = [v.used for v, _ in values if v]
        if any(v is None for v, _ in values) or len(set(used)) < len(used):
            # Missing data, or two codes fell back to the same parent (would double count).
            missing = [code for (code, _), (v, _) in zip(parts, values) if v is None]
            reason = f"no series for {', '.join(missing)}" if missing else "two codes share one parent series"
            sector_rows.append({
                "icio_sector": sector, "naics_codes": codes, "inventory_2023_kusd": "", "inventory_2024_kusd": "",
                "cost_2024_kusd": "", "days": "", "series_ids": "",
                "note": f"{reason}; falls back to the benchmark",
            })
            continue
        inv23_known = all(INV_YEARS[0] in v.inv for v, _ in values)
        inv23 = sum(sign * v.inv[INV_YEARS[0]] for v, sign in values) if inv23_known else None
        inv24 = sum(sign * v.inv[INV_YEARS[1]] for v, sign in values)
        avg = sum(sign * v.avg_inventory for v, sign in values)
        cost = sum(sign * v.cost[COST_YEAR] for v, sign in values)
        days = avg / (cost / 365.0)
        sector_rows.append({
            "icio_sector": sector,
            "naics_codes": codes,
            "inventory_2023_kusd": fmt(inv23),
            "inventory_2024_kusd": fmt(inv24),
            "cost_2024_kusd": fmt(cost),
            "average_inventory_kusd": fmt(avg),
            "days": f"{days:.1f}",
            "series_ids": " ".join(s for v, _ in values for s in v.series),
            "note": "; ".join(notes),
        })

    fields = ["icio_sector", "naics_codes", "inventory_2023_kusd", "inventory_2024_kusd", "average_inventory_kusd",
              "cost_2024_kusd", "days", "series_ids", "note"]
    with (DERIVED / "aies_stock_days.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields, lineterminator="\n")
        writer.writeheader()
        for row in sector_rows:
            writer.writerow({key: row.get(key, "") for key in fields})

    with (DERIVED / "aies_stock_days_by_naics.csv").open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(["naics", "used_naics", "inventory_2023_kusd", "inventory_2024_kusd", "cost_2024_kusd", "days", "note"])
        for code in sorted(cache):
            v = cache[code]
            if v is None:
                writer.writerow([code, "", "", "", "", "", "no series"])
                continue
            writer.writerow([code, v.used, fmt(v.inv.get(INV_YEARS[0])), fmt(v.inv.get(INV_YEARS[1])),
                             fmt(v.cost[COST_YEAR]), f"{v.days:.1f}", "; ".join(v.notes)])

    fallbacks = write_stock_cover(sector_rows)
    print(f"Wrote {MODEL / 'stock_cover.json'}" + (f"; benchmark fallback for {', '.join(fallbacks)}" if fallbacks else ""))
    print("Days of stock by ICIO sector (US Census AIES, 2024):")
    for row in sector_rows:
        flag = f"  ({row['note']})" if row["note"] else ""
        print(f"  {row['icio_sector']:<9} {row['days'] or 'fallback':>6}{flag}")
    print("C29 parts, per NAICS code:")
    for code, name in C29_NAMES.items():
        v = cache.get(code)
        if v:
            print(f"  {code} {name:<24} {v.days:5.1f} days  "
                  f"(stock {v.avg_inventory / 1e6:.1f}B, materials {v.cost[COST_YEAR] / 1e6:.1f}B a year)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
