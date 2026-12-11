"""Parts 2 and 3: structure of TWN_C26 in 2024 and its first-order buyers.

Writes to data/derived/icio/:
    p2_twn_c26_structure.csv       output, intermediate/final split, exports, BACI comparison
    p2_twn_c26_export_destinations.csv  exports by destination country (Z + FD)
    p3_twn_c26_top15_buyers.csv    top 15 buyers by value (seller and buyer view)
    p3_twn_c26_top15_dependent.csv top 15 buyers by buyer-view share (buyers with
                                   intermediate inputs >= USD 1,000 million)
Usage:  python -I pipeline/icio/icio_part2_3.py
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from icio_common import DERIVED, load_2024  # noqa: E402

BACI_TWN_CHIPS_USD_M = 226_399.432451   # BACI 2024, 8541+8542, exporter 490 (thousand USD / 1000)
SHOCK = "TWN_C26"


def main() -> None:
    ic = load_2024()
    s = ic.idx(SHOCK)
    x_s = ic.x[s]
    z_row = ic.Z[s, :]
    fd_row = ic.FD[s, :]
    inter = z_row.sum()
    final = fd_row.sum()
    foreign_z = ic.country != "TWN"
    foreign_fd = ic.fd_country != "TWN"
    exp_inter = z_row[foreign_z].sum()
    exp_final = fd_row[foreign_fd].sum()
    exports = exp_inter + exp_final

    c26 = ic.industry == "C26"
    world_c26 = ic.x[c26].sum()
    rank_c26 = int((ic.x[c26] > x_s).sum()) + 1
    twn_out = ic.x[ic.country == "TWN"].sum()
    twn_exports_all = (ic.Z[ic.country == "TWN"][:, foreign_z].sum()
                       + ic.FD[ic.country == "TWN"][:, foreign_fd].sum())

    rows = [
        ("TWN_C26 output (x)", x_s, ""),
        ("sold as intermediate inputs (Z row sum)", inter, inter / x_s),
        ("sold to final demand (FD row sum)", final, final / x_s),
        ("  of which to Taiwan's own intermediate users", z_row[~foreign_z].sum(), z_row[~foreign_z].sum() / x_s),
        ("  of which to Taiwan's own final demand", fd_row[~foreign_fd].sum(), fd_row[~foreign_fd].sum() / x_s),
        ("exported (sales to any other area, Z + FD)", exports, exports / x_s),
        ("  exported as intermediate inputs", exp_inter, exp_inter / x_s),
        ("  exported to final demand", exp_final, exp_final / x_s),
        ("share of exports that are intermediate inputs", exp_inter, exp_inter / exports),
        ("world C26 output", world_c26, x_s / world_c26),
        ("TWN_C26 rank among 96 areas' C26 output", rank_c26, ""),
        ("Taiwan total output, all industries", twn_out, x_s / twn_out),
        ("Taiwan total exports, all industries", twn_exports_all, exports / twn_exports_all),
        ("BACI 2024 Taiwan (code 490) exports HS 8541+8542, USD million", BACI_TWN_CHIPS_USD_M, BACI_TWN_CHIPS_USD_M / exports),
    ]
    struct = pd.DataFrame(rows, columns=["item", "usd_million", "share"])
    struct["usd_million"] = struct["usd_million"].astype(float).round(1)
    struct["share"] = pd.to_numeric(struct["share"], errors="coerce").round(4)
    struct.to_csv(DERIVED / "p2_twn_c26_structure.csv", index=False)
    print(struct.to_string(index=False))

    dest = (pd.Series(z_row, index=ic.country).groupby(level=0).sum()
            .add(pd.Series(fd_row, index=ic.fd_country).groupby(level=0).sum(), fill_value=0))
    dest = dest.drop("TWN").sort_values(ascending=False)
    dest_df = pd.DataFrame({"destination": dest.index, "usd_million": dest.values.round(1),
                            "share_of_twn_c26_exports": (dest.values / exports).round(4)})
    dest_df.insert(0, "rank", np.arange(1, len(dest_df) + 1))
    dest_df.to_csv(DERIVED / "p2_twn_c26_export_destinations.csv", index=False)
    print(dest_df.head(12).to_string(index=False))

    # Part 3: buyers
    inputs_inter = ic.Z.sum(axis=0)               # buyer's total intermediate inputs
    buyers = pd.DataFrame({
        "buyer": ic.labels,
        "value_usd_m": z_row,
        "seller_share_of_twn_c26_output": z_row / x_s,
        "seller_share_of_twn_c26_intermediate_sales": z_row / inter,
        "buyer_share_of_intermediate_inputs": np.divide(z_row, inputs_inter, out=np.zeros_like(z_row), where=inputs_inter > 0),
        "buyer_share_of_total_inputs_x": np.divide(z_row, ic.x, out=np.zeros_like(z_row), where=ic.x > 0),
        "buyer_intermediate_inputs_usd_m": inputs_inter,
        "buyer_output_usd_m": ic.x,
    })
    # share of the buyer's C26 purchases (from all countries) that comes from Taiwan
    c26_purch = ic.Z[c26].sum(axis=0)
    buyers["twn_share_of_buyer_c26_inputs"] = np.divide(z_row, c26_purch, out=np.zeros_like(z_row), where=c26_purch > 0)
    buyers = buyers[buyers["buyer"] != SHOCK]

    def fmt(df: pd.DataFrame) -> pd.DataFrame:
        df = df.copy()
        df.insert(0, "rank", np.arange(1, len(df) + 1))
        for c in df.columns:
            if c.endswith("usd_m"):
                df[c] = df[c].round(1)
            elif "share" in c:
                df[c] = df[c].round(4)
        return df

    top = fmt(buyers.sort_values("value_usd_m", ascending=False).head(15))
    top.to_csv(DERIVED / "p3_twn_c26_top15_buyers.csv", index=False)
    print(top.to_string(index=False))
    print("top15 share of TWN_C26 intermediate sales:",
          round(top["value_usd_m"].sum() / inter, 4))
    print("self-purchase TWN_C26->TWN_C26:", round(ic.Z[s, s], 1), round(ic.Z[s, s] / x_s, 4))

    dep = buyers[buyers["buyer_intermediate_inputs_usd_m"] >= 1000]
    dep = fmt(dep.sort_values("buyer_share_of_intermediate_inputs", ascending=False).head(15))
    dep.to_csv(DERIVED / "p3_twn_c26_top15_dependent.csv", index=False)
    print(dep.to_string(index=False))


if __name__ == "__main__":
    main()
