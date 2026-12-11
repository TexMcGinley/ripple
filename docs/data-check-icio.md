# Data check: OECD ICIO 2026 (Track R1)

## Verdict

**1. Do second- and third-order results look meaningful and believable for Taiwan -40%?**
**Meaningful in direction and ranking, small in size.** Under the proportional (Ghosh) model, the direct loss of USD 132.9B at TWN_C26 causes a further **USD 151.6B** of output losses elsewhere (1.14 times the direct hit). Including the direct hit, world output falls 0.13% and world value added 0.10%. The chain runs Taiwan to China's electronics (CHN_C26 -1.7%), then the rest of China, Southeast Asian electronics hubs (SGP -2.2%, THA -2.5%, VNM -1.4%), and on to cars and machinery. Second- and third-order effects are 39% of the knock-on total, and **3 hops explain 81%** (Part 5). That pattern is believable. The sizes far from Taiwan (German cars -0.04%) are too small to match real chip shortages, because the model treats a missing chip as worth only its price. The data also hide chip criticality: Taiwan supplies just 5-13% of foreign buyers' "C26" (all electronics) inputs (Part 3).

**2. Which model gives believable results, or should the tool show a range?**
**Show a range.** The no-substitution model as specified is **not usable**: passed on until it stops changing, it takes almost every industry in the world to -40%, and -100% for a permanent link cut (Parts 4 and 7). Ignoring inputs under 10% does not fix it. Ghosh is stable and ranks sensibly but is a lower bound. **Recommended range: Ghosh (low) to no-substitution for direct buyers only, first hop (high).** Example: DEU_C29 -0.04% to -0.89%, SGP_C26 -2.2% to -5.3% for Taiwan -40%. Label the high end "if buyers cannot replace the input at all".

**3. Can Nexperia and gallium work as demos at industry level? If not, what would?**
- **Nexperia: only as a range.** China supplies 27% of German car makers' electronics inputs (ICIO), and 27% of Germany's discrete-chip imports (BACI). A cut sized to BACI's discrete chips moves German car output by 0.01-0.25% under Ghosh but 0.7-18.8% under no-substitution at the first hop, depending on how much of the chip value reaches car makers. Ghosh alone contradicts the "lines stopped" story.
- **Gallium: no.** Gallium and germanium share HS codes with three other metals, are about 1% of China's non-ferrous metal (C24B) exports, and ICIO sends them to metal processors instead of chip makers. World C26 moves 0.002%.
- **What would work:** a thin **product layer** from BACI HS6 (4 discrete-chip codes, 811292/811299/282560) attached under the buying industries, with an explicit, visible "critical input" assumption driving a first-hop no-substitution loss, and Ghosh carrying it downstream. That is small (codes x 27 EU countries) and fits the scope.

**4. Recommended pruning threshold and graph size.**
**Buyer rule at 2%** (keep a link if it supplies at least 2% of the buyer's intermediate inputs): **41,896 links (6,537 cross-border), 4,628 nodes.** It fits the 50,000-link browser budget and keeps 17 of the top 20 affected nodes. But it carries only 45% of the Ghosh effect, so **compute on the full table** (0.4 s in numpy, precomputable per scenario) and use the pruned graph for display and paths only (Part 6).

**5. Surprises that could change the scope.**
- **The no-substitution model degenerates** (above). Plan for a range plus first-hop rule from the start.
- **Industry aggregation hides chip criticality.** C26 mixes chips with phones, computers and displays, so leading-edge dependence is diluted. This is the main argument for the product layer.
- **BACI's Taiwan totals are unstable.** Code 490 chip exports drop 46% from 2022 to 2023 while ICIO's drop 13%, and BACI's Taiwan C26-type exports are 1.69 times ICIO's in 2024. Other industries match within 15% (Part 9). **Size Taiwan from ICIO; use BACI for product detail.**
- **The licence is not CC BY 4.0** but the OECD data terms. Credit is required, and our own licence must pass the acknowledgement on.
- **OECD's and the UN's servers block scripted access**, so the ICIO download is a manual browser step. Ship derived data in the repo rather than a fetch-on-build pipeline. The UN licence for the HS bridge is still unread.
- ICIO reassigns Hong Kong re-exports to their destination (Hong Kong is not a top TWN_C26 destination in ICIO, but takes 19.9% of Taiwan's chips in BACI), so ICIO and BACI country rankings will differ on screen.

### How to run

From the repository root, system Python 3.13 with pandas, numpy, pyarrow and openpyxl:

```bash
python pipeline/icio/icio_download.py            # uses CSVs in data/raw/icio/, else prints browser steps
python -I pipeline/icio/icio_part1_load.py        # load, check, cache (data/raw/icio/cache_2024.npz)
python -I pipeline/icio/icio_part2_3.py
python -I pipeline/icio/icio_part4_5.py
python -I pipeline/icio/icio_part6_prune.py       # about 2 minutes
python -I pipeline/icio/baci_extract_for_icio.py <BACI_DIR>   # BACI_HS22_V202601 folder from the BACI track
python -I pipeline/icio/icio_part7_8.py
python -I pipeline/icio/hs_isic_bridge.py         # needs the UNSD files in data/raw/icio/hs_isic/
python -I pipeline/icio/twn_c26_trend.py <BACI_DIR>
```

The UNSD files were fetched with plain curl from the URLs in Part 9 into `data/raw/icio/hs_isic/`. This run pointed `BACI_DIR` at a local copy of `BACI_HS22_V202601` outside the repository. All derived CSVs are under `data/derived/icio/` (about 0.7 MB in total).

All ICIO values are **current USD million** at basic prices, year **2024**, unless a row says otherwise. BACI values (from `docs/data-check-baci.md`) are converted from thousand USD to USD million where compared.

---

## Part 1. Download, file facts and licence

### What was downloaded

| Item | Value |
| --- | --- |
| Dataset | OECD Inter-Country Input-Output (ICIO) Tables, **2026 edition** |
| Version | Regular ("SML", small) version, not the extended one (the extended version splits CHN and MEX by production type) |
| Block | `2020-2024_SML.zip`, contains one CSV per year 2020 to 2024 |
| URL | https://webfs-sti.oecd.org/files/STI-PIE/ICIO/2026/2020-2024_SML.zip |
| Listed on | https://www.oecd.org/en/data/datasets/inter-country-input-output-tables.html (saved copy of that page was used to find the link) |
| Server headers (HEAD, 2026-12-05 16:44:50 GMT) | Content-Length 144,160,549 bytes; Content-MD5 `LcBHomvSuI+sFXhWYv6CVw==`; Last-Modified Tue, 27 Oct 2026 17:53:32 GMT |
| Code lists | `ReadMe_ICIO_small.xlsx` (2026 edition), same folder on the OECD server; copied from the earlier download |
| Citation requested by the ReadMe (verbatim) | "OECD. (2026) OECD Inter-Country Input-Output Tables, https://oe.cd/icio" |
| Unit stated in the ReadMe (verbatim) | "Data are expressed in current USD, million" |

**Download route.** The OECD file server sits behind Cloudflare. It answered one scripted HEAD request, then refused scripted GET requests (HTTP 403) and later served a challenge page even to HEAD. We did not try to get around this. A team member downloaded the zip in a browser on 2026-12-05 and extracted the CSVs into `data/raw/icio/`. The zip itself was not kept, so **its MD5 could not be checked against the server value**. Instead the 2024 CSV was checked against its own accounting identities (below), and it passes. `pipeline/icio/icio_download.py` uses the CSVs if present, extracts them if the zip is present, and otherwise tries curl and prints the manual steps.

### File facts (2024)

Source: `data/derived/icio/icio_download_stats.csv`, `data/derived/icio/icio_load_stats.csv`.

| Item | Value |
| --- | ---: |
| `2024_SML.csv` size | 122,185,203 bytes (116.5 MiB) |
| Other CSVs in the block | 2020: 118,279,533; 2021: 119,827,388; 2022: 121,167,979; 2023: 122,134,311 bytes |
| Data rows (excluding header) | 4,803 = 4,800 country-industry rows + TLS + VA + OUT |
| Data columns (excluding the row-label column) | 5,377 = 4,800 country-industry columns + 576 final demand columns (96 areas x 6 categories) + OUT |
| Areas | 96 (80 economies + 15 regional "unspecified" aggregates + ROW) |
| Industries | 50 (ISIC Rev.4 based, see ReadMe "Activities" sheet) |
| Intermediate cells > 0 | 13,542,527 of 23,040,000 (58.8%) |
| Negative intermediate cells | 0 |
| Negative final demand cells | 707 (inventory changes and similar, expected) |
| Nodes with zero output | 88 |
| World output 2024 | USD 215,250,754 million |
| World value added 2024 | USD 103,904,093 million |
| Load time, pandas `read_csv` | 4.04 / 3.86 / 3.66 s (3 runs) |
| Load time, pyarrow `read_csv` | 3.80 s |
| Load time, numpy cache (`data/raw/icio/cache_2024.npz`, 207 MB) | 0.24 s |

**Accounting check.** In an input-output table each industry's output must equal what it sells (intermediate sales + final demand) and also what it spends (intermediate inputs + taxes on products + value added). Both identities hold to within rounding for almost every row. The largest gaps are USD 1,188M for MEX_G on the sales side (0.26% of its output) and USD 360M for CHN_L on the cost side. The sum of all absolute gaps is USD 8,175M (sales side) and USD 425M (cost side), against world output of USD 215 trillion. For TWN_C26 the gaps are USD 0.09M and USD 0.005M. Conclusion: the file is complete and internally consistent.

Machine: Windows 11 Home, Intel Core i7-10875H, 15.9 GB RAM, Python 3.13.5, pandas 2.2.3, numpy 2.1.3, scipy 1.15.3, system Python (no venv).

### Licence and terms

**Licence: the OECD Terms and Conditions, section 3 "Data".** This is an attribution licence written by the OECD, **not** CC BY 4.0. CC BY 4.0 applies to most OECD *written content* published since 1 July 2024 (section 1.1), not to data. The earlier secondary source ("CC BY 4.0 style") was close in spirit, but section 3 adds one obligation CC BY does not have: anyone we sub-license our work to must pass the acknowledgement requirement on.

- URL: https://www.oecd.org/en/about/terms-conditions.html
- Access date: 2026-12-05. Page footer: "Last updated on 1 July 2024".
- The page refuses automated fetches (HTTP 403), so a team member copied the text from a browser. The full page text is kept in `docs/sources/oecd-terms-and-conditions-2026-12-05.txt`.
- The ICIO dataset page itself could not be read by script (HTTP 403); the only dataset-specific terms text we have is the ReadMe citation line above.

Section 3, verbatim (copy-paste line breaks restored at the sub-headings):

> **3. Data**
> The OECD makes data (the "Data") available for use and consultation by the public. Data may be subject to restrictions beyond the scope of these Terms and Conditions, either because specific terms apply to those Data or because third parties may have ownership interests. It is the user's responsibility to verify, either directly in the metadata or, if available, by clicking on the icon and then referring to the "source" tab, whether the Data is fully or partially owned by third parties and/or whether additional restrictions may apply, and to contact the owner of the Data before incorporating it in your work in order to secure the necessary permissions. The OECD in no way represents or warrants that it owns or controls all rights in all Data, and the OECD will not be liable to any user for any claims brought against the user by third parties in connection with the use of any Data.
>
> **Permitted Use**
> Except where additional restrictions apply as stated above, you can extract from, download, copy, adapt, print, distribute, share and embed Data for any purpose, even for commercial use. You must give appropriate credit to the OECD by using the citation associated with the relevant Data, or, if no specific citation is available, you must cite the source information using the following format: OECD (year), (dataset name),(data source) DOI or URL (accessed on (date)). When sharing or licensing work created using the Data, you agree to include the same acknowledgment requirement in any sub-licenses that you grant, along with the requirement that any further sub-licensees do the same.
>
> **Availability of Data**
> The availability of the Data is contingent upon the availability of the OECD's corresponding resources, whose capacity is subject to change at any time. The OECD may monitor your use of the Data and reserves the right, at its sole discretion and without limitation, to modify the amount of Data you may request in a single query, to modify the number of queries you may make over a specified time, to remove certain Data and to alter the file formats in which Data are available.

The general clause on third-party material, verbatim from the top of the page:

> Unless otherwise stated, the material is the intellectual property of the OECD and protected by copyright or other similar rights. Some content in the material may be owned by third parties. You are responsible for verifying whether this is the case and, if so, securing the appropriate permissions from these third parties before using the content.

**What this means for us.** We may download the tables, derive a graph from them, ship derived numbers in a public demo and adapt them, including commercially. We must credit "OECD. (2026) OECD Inter-Country Input-Output Tables, https://oe.cd/icio" visibly in the app and repo, and if we license our repo or data (for example under MIT or CC BY), the licence must carry the same acknowledgement requirement onward. Third-party ownership: ICIO is built from national statistics. The ReadMe flags no third-party restriction, and we found none, but the terms put the burden of checking on the user.

---

## Part 2. Basic structure for 2024: TWN_C26

Script: `pipeline/icio/icio_part2_3.py`. Outputs: `data/derived/icio/p2_twn_c26_structure.csv`, `data/derived/icio/p2_twn_c26_export_destinations.csv`.

**The three building blocks, in plain words.**
- **Z (intermediate flows)** is a 4,800 x 4,800 table. Cell Z[i, j] is how much industry i sold to industry j as an input in 2024. Example: Z[TWN_C26, CHN_C26] = 53,757 means Taiwan's electronics industry sold USD 53.8 billion of inputs to China's electronics industry.
- **Final demand (FD)** is 4,800 x 576: sales to households, government, investment and inventories in each of the 96 areas.
- **Output x** is each industry's total sales: x[i] = (sum of row i of Z) + (sum of row i of FD). It also equals total costs: intermediate inputs + taxes on products + value added. The file's `OUT` column is used directly and matches both sums (Part 1).

| Item | USD million | Share of TWN_C26 output |
| --- | ---: | ---: |
| **TWN_C26 output** | **332,301.9** | 100% |
| Sold to other industries (intermediate) | 209,365.7 | **63.0%** |
| Sold to final demand | 122,936.1 | **37.0%** |
| of which to Taiwan's own industries | 70,385.4 | 21.2% |
| of which to Taiwan's own final demand | 50,347.4 | 15.2% |
| **Exported** (sold to any other area, Z + FD) | **211,569.0** | **63.7%** |
| exported as intermediate inputs | 138,980.3 | 41.8% (65.7% of exports) |
| exported to final demand | 72,588.7 | 21.8% |
| Self-purchase TWN_C26 to TWN_C26 | 51,006.6 | 15.3% |

Context: TWN_C26 is the 3rd-largest C26 industry of the 96 areas (6.65% of world C26 output of USD 4.997 trillion), 20.3% of Taiwan's output and 44.9% of Taiwan's total exports (USD 471.7 billion, all industries, goods and services).

Top export destinations of TWN_C26 (Z + FD; `p2_twn_c26_export_destinations.csv`): China 113,663.8 (53.7%), USA 27,189.0 (12.9%), Singapore 12,793.2 (6.0%), Korea 10,486.4 (5.0%), Thailand 7,577.1 (3.6%), Japan 6,840.9 (3.2%), Mexico 5,950.4 (2.8%), Viet Nam 5,833.6 (2.8%), Germany 3,069.3 (1.5%), India 2,794.8 (1.3%). **Hong Kong is not among them**, unlike in BACI, where it takes 19.9% of Taiwan's chips. ICIO assigns re-exports through Hong Kong to their real destination, which is why China's share is higher here (53.7%) than China's own share in BACI (24.0%; China + Hong Kong together are 43.9%).

### How much of TWN_C26 is chips?

| Measure | USD million |
| --- | ---: |
| ICIO TWN_C26 exports, 2024 | 211,569.0 |
| BACI Taiwan (code 490) exports of HS 8541 + 8542, 2024 (226,399,432 thousand USD) | 226,399.4 |
| Ratio BACI chips / ICIO C26 exports | **1.070** |

**The ratio is above 1, so it cannot be read literally as a "share".** The chip exports BACI records are 7% larger than all of TWN_C26's exports in ICIO. A plain-words estimate: **chips are the bulk of Taiwan's C26 exports**. Part 9 shows the ratio is unstable across years in BACI (1.65 in 2022, 1.02 in 2023), so no precise share can be given. Computers, phones and servers designed by Taiwanese firms are mostly assembled abroad, so they count as Chinese, Mexican or Vietnamese output, not Taiwanese. Why the ratio can exceed 1 without either source being wrong:
- **Valuation.** ICIO is at basic prices: transport and trade margins are counted as output of the transport and trade industries, not C26. BACI is FOB (free on board) gross trade.
- **Re-exports.** BACI counts goods leaving Taiwan's customs territory, including re-exports of chips made elsewhere. ICIO counts Taiwan's own production.
- **Reconciliation.** BACI is reconciled from mirror flows (CEPII weights importer and exporter reports); ICIO is balanced to national accounts. They are built to different targets.
- **Proxy.** BACI code 490 is CEPII's documented proxy for Taiwan, not a literal Taiwan code.

Part 9 checks this further by mapping all of Taiwan's BACI exports to ICIO industries.

---

## Part 3. First order: who buys TWN_C26's intermediate output

Outputs: `data/derived/icio/p3_twn_c26_top15_buyers.csv`, `data/derived/icio/p3_twn_c26_top15_dependent.csv`.

**Two views of one flow, in plain words.** Take the flow from TWN_C26 to SGP_C26 of USD 6,557M.
- **Seller view**: what share of Taiwan's sales is it? 6,557 / 332,302 = **2.0%** of TWN_C26 output.
- **Buyer view**: what share of Singapore's inputs is it? 6,557 / 99,795 (SGP_C26's total intermediate inputs) = **6.6%**.
The buyer view says how much the buyer would miss if the flow stopped, so it drives the shock.

We also show **Taiwan's share of the buyer's C26 inputs**: of everything the buyer buys from any country's C26 industry, how much comes from Taiwan. This is the number the no-substitution model (Part 4b) uses.

### Top 15 buyers by value

| # | Buyer | Value | Share of TWN_C26 output (seller) | Share of buyer's intermediate inputs (buyer) | Taiwan's share of buyer's C26 inputs |
| ---: | --- | ---: | ---: | ---: | ---: |
| 1 | CHN_C26 | 53,756.9 | 16.18% | 2.99% | 5.42% |
| 2 | SGP_C26 | 6,556.9 | 1.97% | 6.57% | 13.33% |
| 3 | CHN_C27 | 5,510.7 | 1.66% | 0.57% | 5.85% |
| 4 | KOR_C26 | 5,139.7 | 1.55% | 2.56% | 5.03% |
| 5 | CHN_C28 | 4,988.8 | 1.50% | 0.42% | 5.85% |
| 6 | VNM_C26 | 3,806.8 | 1.15% | 1.99% | 2.58% |
| 7 | THA_C26 | 3,736.0 | 1.12% | 4.34% | 7.51% |
| 8 | CHN_J62_63 | 3,403.7 | 1.02% | 1.12% | 5.74% |
| 9 | CHN_C29 | 3,216.4 | 0.97% | 0.34% | 5.82% |
| 10 | CHN_M | 2,899.7 | 0.87% | 0.32% | 5.77% |
| 11 | CHN_F | 2,847.0 | 0.86% | 0.08% | 6.08% |
| 12 | TWN_C20 | 2,706.1 | 0.81% | 3.73% | 98.09% |
| 13 | CHN_G | 2,227.7 | 0.67% | 0.20% | 5.76% |
| 14 | MEX_C26 | 1,884.0 | 0.57% | 2.50% | 5.00% |
| 15 | CHN_J61 | 1,657.9 | 0.50% | 1.05% | 5.73% |

The top 15 take 49.8% of TWN_C26's intermediate sales. The biggest single buyer after China's C26 is TWN_C26 itself (USD 51,006.6M, 15.3% of output, excluded from the table).

### Top 15 buyers by dependence (buyer view), buyers with at least USD 1,000M of intermediate inputs

| # | Buyer | Value | Share of buyer's intermediate inputs | Taiwan's share of buyer's C26 inputs |
| ---: | --- | ---: | ---: | ---: |
| 1 | TWN_J62_63 | 757.3 | 11.57% | 83.62% |
| 2 | TWN_C27 | 1,638.5 | 7.69% | 73.71% |
| 3 | SGP_C26 | 6,556.9 | 6.57% | 13.33% |
| 4 | TWN_M | 617.7 | 5.61% | 76.26% |
| 5 | TWN_Q | 592.6 | 4.54% | 79.69% |
| 6 | THA_C26 | 3,736.0 | 4.34% | 7.51% |
| 7 | TWN_C13T15 | 581.6 | 4.23% | 99.27% |
| 8 | TWN_P | 185.9 | 4.12% | 74.60% |
| 9 | TWN_C28 | 1,211.4 | 4.05% | 79.68% |
| 10 | TWN_J61 | 198.3 | 3.89% | 86.40% |
| 11 | TWN_C21 | 103.7 | 3.86% | 87.92% |
| 12 | TWN_G | 1,576.9 | 3.82% | 93.57% |
| 13 | TWN_C20 | 2,706.1 | 3.73% | 98.09% |
| 14 | TWN_N | 148.3 | 3.34% | 74.60% |
| 15 | TWN_C22 | 483.2 | 3.32% | 96.07% |

**What the buyer view tells us.**
1. **Measured by value, foreign dependence on TWN_C26 is shallow at industry level.** The most exposed foreign industry, SGP_C26, gets 6.6% of its inputs from TWN_C26. China's C26 industry, by far the largest buyer, gets 3.0%.
2. **Taiwan's share of foreign buyers' C26 inputs is only 5 to 13%.** C26 is a broad industry (computers, phones, displays, instruments and chips). A Chinese electronics maker buys most of its "C26" from other Chinese C26 firms (assembly, boards, displays), so Taiwanese chips look like a small slice of C26. In reality, leading-edge logic chips have no Chinese substitute. **The industry aggregate hides that criticality.** This is the main limitation found in this check and it shapes Part 4.
3. The most dependent industries are inside Taiwan, which is expected for a domestic supplier.

---

## Part 4. Propagation of "TWN_C26 output drops 40%"

Script: `pipeline/icio/icio_part4_5.py` (models in `pipeline/icio/icio_common.py`). Outputs: `data/derived/icio/p4_*.csv`, including every node's result in `p4_results_all_nodes.csv`.

**The shock.** TWN_C26 output is set to 60% of its 2024 value: a direct loss of 0.4 x 332,301.9 = **USD 132,920.7M**. TWN_C26 is held at -40% throughout (no feedback onto it). All other numbers are the further losses this causes.

### Model (a): proportional forward (Ghosh supply-side model)

**In plain words.** Every supplier keeps selling the same *shares* of its output to the same buyers. If a supplier's output falls, each buyer receives proportionally less, and the buyer's output falls by the same dollar amount as the inputs it did not receive. The buyer then passes its own loss on to its buyers in the same way, round after round, until the amounts become negligible.

**Formula.** Allocation share B[i, j] = Z[i, j] / x[i] (share of i's output sold to j).
Round 1: loss[j] = 0.4 x x[TWN_C26] x B[TWN_C26, j].
Round k+1: loss[j] = sum over suppliers i of (round-k loss[i] x B[i, j]).
Total loss = sum of all rounds. Percent loss of j = total loss[j] / x[j]. In matrix form this is the Ghosh inverse, loss' = first-round' x (I - B)^-1.

**Tiny example.** Taiwan's chip industry makes 100 and sells 30 to Singapore's electronics industry (B = 0.30), whose output is 200. Taiwan falls 40% to 60. Singapore now gets 0.30 x 60 = 18 instead of 30, so it loses 12 of output (6% of 200). If Singapore sells 50% of its output to Chinese electronics, China loses 0.5 x 12 = 6 in round 2, and so on.

Result: 48 rounds to converge, 0.4 s.

**Top 20 by USD loss**

| # | Node | Output | Loss % | Loss USD m |
| ---: | --- | ---: | ---: | ---: |
| 1 | CHN_C26 | 2,192,472.1 | 1.716% | 37,630.0 |
| 2 | CHN_F | 5,046,958.9 | 0.114% | 5,763.9 |
| 3 | CHN_C28 | 1,622,281.5 | 0.314% | 5,091.1 |
| 4 | CHN_C27 | 1,232,527.6 | 0.396% | 4,886.5 |
| 5 | CHN_C29 | 1,248,058.3 | 0.313% | 3,911.0 |
| 6 | VNM_C26 | 254,119.9 | 1.405% | 3,570.8 |
| 7 | SGP_C26 | 153,851.7 | 2.246% | 3,455.8 |
| 8 | KOR_C26 | 317,005.0 | 1.049% | 3,326.0 |
| 9 | CHN_M | 1,444,181.9 | 0.208% | 3,002.4 |
| 10 | CHN_J62_63 | 531,630.0 | 0.525% | 2,790.3 |
| 11 | CHN_G | 2,974,968.5 | 0.089% | 2,661.6 |
| 12 | THA_C26 | 97,836.5 | 2.542% | 2,487.3 |
| 13 | TWN_C20 | 86,387.0 | 2.141% | 1,849.8 |
| 14 | CHN_J61 | 411,124.2 | 0.339% | 1,393.1 |
| 15 | MEX_C26 | 107,277.8 | 1.166% | 1,251.0 |
| 16 | TWN_F | 78,544.6 | 1.373% | 1,078.3 |
| 17 | MYS_C26 | 80,327.0 | 1.216% | 976.5 |
| 18 | CHN_C20 | 1,692,110.4 | 0.056% | 948.9 |
| 19 | CHN_H49 | 1,306,574.2 | 0.072% | 945.4 |
| 20 | CHN_C13T15 | 1,968,560.7 | 0.047% | 927.4 |

**Top 20 by percent loss** (nodes with output of at least USD 1,000M, so tiny nodes do not crowd the list)

| # | Node | Output | Loss % | Loss USD m |
| ---: | --- | ---: | ---: | ---: |
| 1 | TWN_C27 | 28,195.5 | 3.061% | 863.1 |
| 2 | THA_C26 | 97,836.5 | 2.542% | 2,487.3 |
| 3 | SGP_C26 | 153,851.7 | 2.246% | 3,455.8 |
| 4 | TWN_C20 | 86,387.0 | 2.141% | 1,849.8 |
| 5 | TWN_C301 | 18,118.6 | 1.998% | 362.0 |
| 6 | TWN_J62_63 | 18,672.8 | 1.930% | 360.3 |
| 7 | TWN_C13T15 | 19,364.1 | 1.859% | 360.0 |
| 8 | TWN_C28 | 41,099.3 | 1.750% | 719.4 |
| 9 | CHN_C26 | 2,192,472.1 | 1.716% | 37,630.0 |
| 10 | TWN_C302T309 | 16,890.9 | 1.562% | 263.9 |
| 11 | TWN_C22 | 21,783.8 | 1.483% | 323.0 |
| 12 | VNM_C26 | 254,119.9 | 1.405% | 3,570.8 |
| 13 | TWN_F | 78,544.6 | 1.373% | 1,078.3 |
| 14 | TWN_C31T33 | 29,269.4 | 1.350% | 395.2 |
| 15 | TWN_C17_18 | 13,040.7 | 1.343% | 175.1 |
| 16 | TWN_C16 | 1,930.0 | 1.263% | 24.4 |
| 17 | TWN_E | 9,522.3 | 1.259% | 119.9 |
| 18 | MYS_C26 | 80,327.0 | 1.216% | 976.5 |
| 19 | TWN_C25 | 42,047.5 | 1.207% | 507.3 |
| 20 | MEX_C26 | 107,277.8 | 1.166% | 1,251.0 |

### Model (b): no substitution, largest missing input

**In plain words.** A buyer cannot replace a missing input from anyone else and cannot produce without it, so its output falls by the same share as the input it is shortest of. Inputs are counted by **product**, so "C26 bought from Taiwan, China, Korea..." is one input, C26. If a buyer gets 10% of its C26 from Taiwan and Taiwan's output falls 40%, 4% of its C26 is missing, so its output falls 4% (unless another input is shorter still). Every buyer's loss then makes its own buyers short, and this repeats until nothing changes.

**Formula.** p[i] = share of i's output lost (TWN_C26 fixed at 0.40).
Missing share of product k for buyer j = (sum over suppliers i of product k of Z[i, j] x p[i]) / (sum over the same suppliers of Z[i, j]).
New p[j] = the largest missing share over all products k. Repeat until no p changes by more than 1e-10.

**Tiny example.** German car makers buy C26 worth 100: 20 from Taiwan, 80 from elsewhere. Taiwan falls 40%, so 0.4 x 20 = 8 of the 100 is missing: 8%. If no other input is short, German car output falls 8%. Then everyone who buys German cars as an input is short of them, and so on.

**Result: the model collapses to -40% almost everywhere.** It converged in 83 iterations (1.9 s) to a state where **4,625 of the other 4,709 producing nodes lose 40%** (the remaining 84 are all industry T, households as employers, which buys no intermediate inputs) and world output falls **39.96%**. The ranking by USD is then simply a ranking by size.

**Top 20 by USD loss (all at 40%)**

| # | Node | Output | Loss % | Loss USD m |
| ---: | --- | ---: | ---: | ---: |
| 1 | CHN_F | 5,046,958.9 | 40.000% | 2,018,783.6 |
| 2 | USA_L | 4,904,916.9 | 40.000% | 1,961,966.7 |
| 3 | USA_G | 4,835,208.0 | 40.000% | 1,934,083.2 |
| 4 | USA_K | 4,042,052.4 | 40.000% | 1,616,821.0 |
| 5 | USA_O | 3,803,585.7 | 40.000% | 1,521,434.3 |
| 6 | USA_Q | 3,516,954.2 | 40.000% | 1,406,781.7 |
| 7 | USA_M | 3,479,364.8 | 40.000% | 1,391,745.9 |
| 8 | CHN_G | 2,974,968.5 | 40.000% | 1,189,987.4 |
| 9 | USA_F | 2,390,269.7 | 40.000% | 956,107.9 |
| 10 | CHN_A01 | 2,368,320.9 | 40.000% | 947,328.4 |
| 11 | CHN_C10T12 | 2,237,732.9 | 40.000% | 895,093.2 |
| 12 | CHN_C26 | 2,192,472.1 | 40.000% | 876,988.8 |
| 13 | CHN_C13T15 | 1,968,560.7 | 40.000% | 787,424.3 |
| 14 | USA_P | 1,913,617.8 | 40.000% | 765,447.1 |
| 15 | USA_N | 1,902,432.8 | 40.000% | 760,973.1 |
| 16 | CHN_K | 1,715,981.2 | 40.000% | 686,392.5 |
| 17 | CHN_C20 | 1,692,110.4 | 40.000% | 676,844.1 |
| 18 | CHN_C28 | 1,622,281.5 | 40.000% | 648,912.6 |
| 19 | USA_I | 1,556,219.2 | 40.000% | 622,487.7 |
| 20 | USA_J62_63 | 1,475,077.7 | 40.000% | 590,031.1 |

**Why it collapses.** With zero substitution, every buyer loses *at least* the average loss of its suppliers of each product it buys. Economies are full of loops (construction buys electronics, electronics buys construction services; every industry buys from trade and transport). Once any loop is short, it passes the shortage around until every industry in it is as short as the worst supplier: 40%. Ignoring small inputs does not help: when only products worth at least 1%, 5% or 10% of a buyer's inputs may bind, world output still falls 39.96%, 39.94% and 39.00%. This was tested and not kept as a model.

**Round-limited version, kept for reference** (`b_nosub_rounds_k`: stop after k rounds). After 1 round (direct buyers only), world output already falls 2.06%; after 2 rounds 6.11%; after 3 rounds 13.00%. Even round 1 shows the Leontief flaw: China's agriculture (CHN_A01) loses 6.8% because 6.8% of its small C26 purchases are missing, as if a farm stopped without them.

**Top 20 by USD loss, no substitution, round 1 only** (`p4b1_nosub_round1_top20_usd.csv`)

| # | Node | Output | Loss % | Loss USD m |
| ---: | --- | ---: | ---: | ---: |
| 1 | CHN_A01 | 2,368,320.9 | 6.813% | 161,349.9 |
| 2 | CHN_F | 5,046,958.9 | 2.432% | 122,745.9 |
| 3 | CHN_C13T15 | 1,968,560.7 | 5.819% | 114,551.1 |
| 4 | CHN_C20 | 1,692,110.4 | 5.513% | 93,291.9 |
| 5 | USA_G | 4,835,208.0 | 1.751% | 84,643.8 |
| 6 | IND_A01 | 899,020.7 | 9.381% | 84,339.0 |
| 7 | CHN_C10T12 | 2,237,732.9 | 3.224% | 72,134.4 |
| 8 | CHN_G | 2,974,968.5 | 2.306% | 68,596.8 |
| 9 | USA_L | 4,904,916.9 | 1.338% | 65,630.4 |
| 10 | USA_O | 3,803,585.7 | 1.716% | 65,250.9 |
| 11 | TWN_G | 163,500.8 | 37.429% | 61,196.3 |
| 12 | USA_K | 4,042,052.4 | 1.447% | 58,483.2 |
| 13 | USA_M | 3,479,364.8 | 1.661% | 57,779.3 |
| 14 | USA_Q | 3,516,954.2 | 1.617% | 56,886.1 |
| 15 | CHN_C26 | 2,192,472.1 | 2.169% | 47,551.2 |
| 16 | USA_F | 2,390,269.7 | 1.689% | 40,372.3 |
| 17 | CHN_C24A | 1,427,472.3 | 2.810% | 40,116.1 |
| 18 | CHN_K | 1,715,981.2 | 2.293% | 39,352.9 |
| 19 | CHN_C23 | 1,295,005.9 | 2.940% | 38,079.3 |
| 20 | CHN_C28 | 1,622,281.5 | 2.339% | 37,949.3 |

### Totals

Source: `data/derived/icio/p4_totals.csv`. "Other nodes" excludes TWN_C26's own direct loss of USD 132,920.7M.

| Measure | (a) Ghosh | (b) No substitution | (b) after 1 round | (b) after 2 rounds | (b) after 3 rounds |
| --- | ---: | ---: | ---: | ---: | ---: |
| Loss at other nodes, USD M | **151,571.7** | 85,872,302.0 | 4,305,125.1 | 13,024,352.1 | 27,846,406.5 |
| of which outside Taiwan | 138,775.0 | 85,352,696.9 | 3,826,100.8 | 12,514,976.0 | 27,335,847.0 |
| Loss incl. direct shock, USD M | 284,492.5 | 86,005,222.7 | 4,438,045.8 | 13,157,272.9 | 27,979,327.2 |
| Ratio other / direct | 1.14 | 646.0 | 32.4 | 98.0 | 209.5 |
| Value added lost incl. shock, USD M | 108,613.0 | 41,466,558.5 | 1,986,005.8 | 6,096,628.9 | 12,947,735.2 |
| World output lost | 0.132% | 39.96% | 2.06% | 6.11% | 13.00% |
| World value added lost | 0.105% | 39.91% | 1.91% | 5.87% | 12.46% |
| Nodes losing >= 0.1% | 288 | 4,627 | 4,304 | 4,627 | 4,627 |
| Nodes losing >= 1% | 31 | 4,627 | 1,580 | 4,627 | 4,627 |
| Nodes losing >= 10% | 0 | 4,627 | 160 | 1,016 | 2,451 |
| DEU_C29 | -0.040% | -40% | -0.89% | -2.68% | -9.28% |
| USA_C26 | -0.053% | -40% | -1.78% | -4.59% | -10.91% |
| CHN_C26 | -1.716% | -40% | -2.17% | -17.68% | -23.39% |
| JPN_C29 | -0.110% | -40% | -1.75% | -9.93% | -14.86% |
| MEX_C29 | -0.166% | -40% | -1.96% | -4.77% | -15.10% |

**A note on adding up.** Output losses summed across industries double count: a lost chip is counted again inside the lost phone. The value-added row avoids this and is the better "size of the hit" number (comparable to GDP).

Loss by country (Ghosh, `p4_country_totals.csv`): China 83,699.3 (0.18% of China's output), Taiwan excluding TWN_C26 12,796.7 (0.78%), USA 7,711.5 (0.02%), Viet Nam 6,780.2 (0.38%), Korea 6,575.0 (0.15%), Singapore 5,732.4 (0.42%), Japan 3,466.0 (0.05%), Thailand 3,382.0 (0.29%), Mexico 3,019.1 (0.10%), India 1,911.1 (0.03%).

### Why the two models differ

- **Ghosh treats inputs as value, not as necessities.** A buyer loses exactly the dollars of input it did not get. Losing 2% of its inputs costs it 2% of output, whatever the input is. Chips worth 2% of a car's cost cost 2% of the car industry, and only in proportion. That is why DEU_C29 loses only 0.04%. Ghosh is also known in the literature to be weak as a quantity model, because it assumes buyers absorb whatever they are sent. Its ranking of who is exposed is sound; its size is a lower bound when the missing input is critical.
- **No substitution treats every input as critical.** A buyer stops for any missing input, however small: a farm stops for lack of electronics. Through loops this spreads to the whole economy. Its size is not believable beyond the first hop.
- **The truth for chips lies between the two, and much nearer Ghosh at economy level.** Real chip shortages did stop car lines (the Nexperia warnings in Part 7). They did not shut down construction or agriculture. Firms also have inventories and some substitution, which neither model has.
- **A data limit makes both worse: C26 aggregation.** Taiwan supplies only 5-13% of foreign buyers' C26 inputs (Part 3), so "40% of Taiwan" is a small share of "C26" for everyone outside Taiwan. In the no-substitution model this *understates* the critical-chip effect at the first hop; in Ghosh it is the whole story.

**Do second- and third-order results look meaningful?** Under Ghosh, yes in *direction and ranking*: the path TWN_C26 to CHN_C26 to the rest of China dominates, then Southeast Asian electronics hubs (SGP, THA, VNM, MYS), then car and machinery makers. Taiwan's own industries are hit hardest in percent. These patterns match what we know of the chip supply chain. The *sizes* are small (DEU_C29 -0.04%) and should be presented as "minimum knock-on from lost value", not as a forecast.

---

## Part 5. Orders and paths (model a, Ghosh)

Outputs: `data/derived/icio/p5_orders.csv`, `data/derived/icio/p5_paths.csv`.

**Orders in plain words.** Order 1 is the loss at TWN_C26's direct buyers. Order 2 is the loss their buyers suffer, order 3 one step further, and so on. Each order is one round of the Ghosh calculation above.

| Scope | Order 1 | Order 2 | Order 3 | Order > 3 | Total (USD M) | Share within 3 hops |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| World, all nodes except TWN_C26 | 41.8% | 24.8% | 14.2% | 19.3% | 151,571.7 | **80.7%** |
| Outside Taiwan | 40.1% | 24.9% | 14.6% | 20.4% | 138,775.0 | 79.6% |
| DEU_C29 | 24.6% | 26.1% | 19.2% | 30.3% | 194.2 | 69.8% |
| USA_C26 | 70.1% | 16.5% | 7.1% | 6.2% | 216.4 | 93.8% |
| CHN_C26 | 57.1% | 24.0% | 10.3% | 8.6% | 37,630.0 | 91.4% |
| JPN_C29 | 26.1% | 27.7% | 19.2% | 27.0% | 428.8 | 73.0% |
| MEX_C29 | 37.0% | 28.8% | 16.3% | 18.0% | 429.9 | 82.0% |

**Do 3 hops explain most of the total? Yes:** 80.7% worldwide, 70-94% at the five end points. Car industries depend most on longer chains (DEU_C29 has 30% beyond hop 3) because chips reach them through electronics, electrical equipment and parts suppliers. A tool that stops at 3 hops captures roughly four fifths of the Ghosh effect. It should say so and show the remainder as "further rounds".

**Paths.** A path's value is the loss that travels along it: for TWN_C26 to a to b to e, it is 132,920.7 x B[TWN_C26, a] x B[a, b] x B[b, e]. The share is that value divided by the end point's total loss over all orders. Paths may pass through the same industry twice (for example DEU_C29 to DEU_C29: German car makers buying parts from other German car makers). They never pass back through TWN_C26.

| End point (total loss) | # | Hops | Path | Loss USD M | Share of end point's loss |
| --- | ---: | ---: | --- | ---: | ---: |
| DEU_C29 (194.2) | 1 | 1 | TWN_C26 → DEU_C29 | 47.69 | 24.6% |
|  | 2 | 2 | TWN_C26 → CHN_C26 → DEU_C29 | 14.16 | 7.3% |
|  | 3 | 2 | TWN_C26 → DEU_C29 → DEU_C29 | 7.48 | 3.9% |
|  | 4 | 3 | TWN_C26 → CHN_C26 → CHN_C26 → DEU_C29 | 5.02 | 2.6% |
|  | 5 | 2 | TWN_C26 → CHN_C27 → DEU_C29 | 2.77 | 1.4% |
| USA_C26 (216.4) | 1 | 1 | TWN_C26 → USA_C26 | 151.73 | 70.1% |
|  | 2 | 2 | TWN_C26 → CHN_C26 → USA_C26 | 14.40 | 6.7% |
|  | 3 | 3 | TWN_C26 → CHN_C26 → CHN_C26 → USA_C26 | 5.11 | 2.4% |
|  | 4 | 2 | TWN_C26 → MEX_C26 → USA_C26 | 4.89 | 2.3% |
|  | 5 | 2 | TWN_C26 → THA_C26 → USA_C26 | 3.01 | 1.4% |
| CHN_C26 (37,631.7) | 1 | 1 | TWN_C26 → CHN_C26 | 21,502.76 | 57.1% |
|  | 2 | 2 | TWN_C26 → CHN_C26 → CHN_C26 | 7,623.37 | 20.3% |
|  | 3 | 3 | TWN_C26 → CHN_C26 → CHN_C26 → CHN_C26 | 2,702.71 | 7.2% |
|  | 4 | 2 | TWN_C26 → SGP_C26 → CHN_C26 | 291.80 | 0.8% |
|  | 5 | 2 | TWN_C26 → KOR_C26 → CHN_C26 | 287.34 | 0.8% |
| JPN_C29 (428.8) | 1 | 1 | TWN_C26 → JPN_C29 | 111.96 | 26.1% |
|  | 2 | 2 | TWN_C26 → JPN_C29 → JPN_C29 | 36.57 | 8.5% |
|  | 3 | 2 | TWN_C26 → CHN_C26 → JPN_C29 | 17.14 | 4.0% |
|  | 4 | 2 | TWN_C26 → JPN_C27 → JPN_C29 | 16.26 | 3.8% |
|  | 5 | 3 | TWN_C26 → JPN_C29 → JPN_C29 → JPN_C29 | 11.95 | 2.8% |
| MEX_C29 (429.9) | 1 | 1 | TWN_C26 → MEX_C29 | 158.89 | 37.0% |
|  | 2 | 2 | TWN_C26 → CHN_C26 → MEX_C29 | 25.51 | 5.9% |
|  | 3 | 2 | TWN_C26 → MEX_C29 → MEX_C29 | 22.34 | 5.2% |
|  | 4 | 2 | TWN_C26 → MEX_C26 → MEX_C29 | 17.31 | 4.0% |
|  | 5 | 3 | TWN_C26 → CHN_C26 → CHN_C26 → MEX_C29 | 9.04 | 2.1% |

Top 5 paths together explain: CHN_C26 86.1%, DEU_C29 39.7%, JPN_C29 45.2%, MEX_C29 54.2%, USA_C26 82.8%.

**What the paths show.** For the direct buyers (CHN_C26, USA_C26) one or two paths dominate. For car makers the effect is spread thinly: the top five paths explain only 39.7% of DEU_C29's loss, because the rest arrives through hundreds of small chains. For the demo the strongest storytelling path is usually TWN_C26 to CHN_C26 to the end point (the "made in China with Taiwanese chips" route). The UI should show the top few paths plus an "other paths" remainder, so judges see the result is not hand-picked.

---

## Part 6. Pruning

Script: `pipeline/icio/icio_part6_prune.py`. Output: `data/derived/icio/p6_pruning.csv`.

**Rules in plain words.** A link from seller i to buyer j is dropped if it is small:
- **buyer rule**: the link is less than t of the buyer's total intermediate inputs (Z[i, j] / sum of column j of Z). It drops inputs the buyer would barely miss.
- **seller rule**: the link is less than t of the seller's output (Z[i, j] / x[i], the Ghosh share B). It drops sales the seller barely depends on.
- **either**: keep a link if it is big for the buyer or for the seller. **both**: keep only if it is big for both.

Example: TWN_C26 to DEU_C29 is USD 119.2M. That is 0.036% of TWN_C26's output and 0.038% of DEU_C29's intermediate inputs, so it is dropped under every threshold tested here, even 0.1%.

After pruning, the Part 4 models are rerun on the pruned table (output x unchanged, so dropped links simply carry no loss). **"Total kept"** is the pruned model's loss at all other nodes divided by the full model's. **"Top-20 overlap"** is how many of the full model's top 20 nodes by USD loss are still in the pruned top 20. The task asked for 0.1%, 0.5% and 1%; 2%, 5% and 10% were added to find a threshold under the 50,000-link browser limit.

| Rule | Threshold | Links | Cross-border links | Nodes | Flow value kept | Ghosh total kept | Ghosh top-20 overlap | No-sub round 1 total kept | No-sub round 1 top-20 overlap | No-sub (full iteration) world output loss | TWN_C26 buyers kept | Under 50k links |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| none (full table) | - | 13,542,527 | 13,320,953 | 4,628 | 100.0% | 100.0% | 20 | 100.0% | 20 | 39.96% | 4,544 | no |
| buyer | 0.1% | 338,516 | 203,024 | 4,628 | 93.7% | 82.9% | 18 | 27.8% | 4 | 39.96% | 331 | no |
| buyer | 0.5% | 118,692 | 39,628 | 4,628 | 86.7% | 61.3% | 17 | 15.8% | 2 | 39.96% | 100 | no |
| buyer | 1% | 71,750 | 16,743 | 4,628 | 81.2% | 53.1% | 17 | 13.4% | 2 | 39.96% | 69 | no |
| buyer | 2% | 41,896 | 6,537 | 4,628 | 73.9% | 44.6% | 17 | 10.0% | 2 | 39.85% | 42 | yes |
| buyer | 5% | 17,952 | 1,618 | 4,627 | 58.5% | 3.1% | 4 | 1.0% | 0 | 0.34% | 5 | yes |
| buyer | 10% | 7,743 | 489 | 4,324 | 42.1% | 0.2% | 0 | 0.2% | 0 | 0.07% | 2 | yes |
| seller | 0.1% | 207,325 | 98,289 | 4,628 | 91.4% | 74.4% | 17 | 27.2% | 9 | 39.95% | 55 | no |
| seller | 0.5% | 69,486 | 18,133 | 4,610 | 81.6% | 53.7% | 18 | 10.8% | 4 | 39.63% | 15 | no |
| seller | 1% | 39,133 | 7,584 | 4,579 | 73.4% | 43.7% | 16 | 3.8% | 2 | 36.84% | 9 | yes |
| seller | 2% | 20,820 | 3,034 | 4,472 | 62.8% | 24.8% | 11 | 1.1% | 1 | 2.08% | 2 | yes |
| seller | 5% | 8,142 | 817 | 3,919 | 44.5% | 22.0% | 1 | 1.1% | 1 | 0.18% | 2 | yes |
| seller | 10% | 3,573 | 249 | 2,831 | 30.2% | 22.0% | 1 | 1.2% | 1 | 0.20% | 2 | yes |
| either | 0.1% | 429,996 | 276,767 | 4,628 | 95.7% | 88.0% | 17 | 36.7% | 9 | 39.96% | 337 | no |
| either | 0.5% | 148,159 | 54,975 | 4,628 | 89.9% | 73.2% | 17 | 22.8% | 5 | 39.96% | 105 | no |
| either | 1% | 89,213 | 23,464 | 4,628 | 85.5% | 62.1% | 17 | 15.0% | 3 | 39.96% | 71 | no |
| either | 2% | 51,652 | 9,320 | 4,628 | 78.6% | 46.5% | 17 | 9.9% | 2 | 39.96% | 42 | no |
| either | 5% | 21,778 | 2,391 | 4,628 | 63.9% | 30.6% | 13 | 2.1% | 1 | 39.66% | 6 | yes |
| either | 10% | 9,474 | 728 | 4,412 | 47.1% | 24.4% | 7 | 1.3% | 1 | 0.58% | 3 | yes |
| both | 0.1% | 115,845 | 24,546 | 4,567 | 89.4% | 70.4% | 18 | 18.2% | 4 | 39.95% | 49 | no |
| both | 0.5% | 40,019 | 2,786 | 4,423 | 78.4% | 44.5% | 17 | 3.7% | 1 | 39.28% | 10 | yes |
| both | 1% | 21,670 | 863 | 4,267 | 69.2% | 37.4% | 16 | 2.2% | 1 | 36.17% | 7 | yes |
| both | 2% | 11,064 | 251 | 3,935 | 58.0% | 24.8% | 10 | 1.2% | 1 | 4.39% | 2 | yes |
| both | 5% | 4,316 | 44 | 3,022 | 39.1% | 0.0% | 0 | 0.0% | 0 | 0.06% | 1 | yes |
| both | 10% | 1,842 | 10 | 1,797 | 25.2% | 0.0% | 0 | 0.0% | 0 | 0.06% | 1 | yes |

"Nodes" counts nodes with at least one kept link (the full table has 4,628 nodes with any intermediate link; the other 172 are zero-output nodes or industry T).

**What pruning does to the results.**
1. **The Ghosh total shrinks fast, its ranking does not.** At buyer 1% the graph keeps 81% of all flow value but only 53% of the Ghosh effect. The effect travels along many small links: TWN_C26 alone sells to 4,544 industries, and only 69 of them pass the 1% buyer rule. Even so, 17 of the top 20 nodes stay the same down to buyer 2%.
2. **The no-substitution model stays degenerate** (world loss about 40%) until pruning cuts the loops apart (buyer 5%, seller 2%). It then falls to almost nothing. It is not a stable basis for a demo.
3. **The round-1 no-substitution numbers mostly come from small links** (agriculture, construction and services buying a little Taiwanese C26), so pruning removes most of them. This confirms that most of that model's size comes from implausibly "critical" small inputs.

**Recommendation.**
- **Display graph: buyer rule at 2%: 41,896 links (6,537 cross-border), 4,628 nodes.** It fits the browser budget, keeps 74% of flow value and keeps 17 of the Ghosh top 20. Each kept link is at least 2% of some industry's inputs, which is easy to explain to judges ("we show every supplier that provides at least 2% of an industry's inputs").
- **Do not compute the totals on the pruned graph.** It drops 55% of the Ghosh effect. Compute propagation on the full 4,800 x 4,800 table: it takes 0.4 s in numpy and can be precomputed per scenario. Then show the result on the pruned graph, with a line such as "links shown carry X% of the effect".
- If the computation must run inside the graph database, use buyer 0.5% or either 0.5% (119k to 148k links, 61-73% of the effect) on the server and send only the 2% graph to the browser.


---

## Part 7. Nexperia test

Scripts: `pipeline/icio/baci_extract_for_icio.py` (BACI extracts, run against the BACI files from the BACI track), `pipeline/icio/icio_part7_8.py`. Outputs: `data/derived/icio/p7_chn_c26_to_eu_c29.csv`, `p7_scenarios.csv`, `p7_scenario_top10.csv`, `b7_discrete_imports_eu.csv`, `b7_china_chips_to_eu.csv`.

Background, from the brief: Nexperia makes cheap discrete chips (diodes, transistors). China blocked its exports in October 2025, and European car makers warned of stopped lines. ICIO 2024 and BACI 2024 both predate the event, so this tests whether the 2024 structure can *tell* the story, not whether it records it.

### 7a. CHN_C26 sales to EU car industries

| Buyer | CHN_C26 sales (USD M) | Share of buyer's intermediate inputs | China's share of buyer's C26 inputs | C26 share of buyer's intermediate inputs |
| --- | ---: | ---: | ---: | ---: |
| **DEU_C29** | **1,444.0** | **0.46%** | **27.0%** | 1.69% |
| FRA_C29 | 296.7 | 0.45% | 30.4% | 1.48% |
| CZE_C29 | 288.0 | 0.47% | 29.5% | 1.59% |
| ESP_C29 | 266.3 | 0.35% | 28.9% | 1.23% |
| ITA_C29 | 224.9 | 0.35% | 15.8% | 2.23% |
| HUN_C29 | 146.8 | 0.49% | 12.0% | 4.07% |
| POL_C29 | 122.0 | 0.26% | 29.4% | 0.87% |
| PRT_C29 | 89.5 | 0.74% | 17.6% | 4.19% |
| SVK_C29 | 64.0 | 0.17% | 11.1% | 1.55% |
| AUT_C29 | 56.6 | 0.39% | 24.0% | 1.61% |
| **EU27 C29 total** | **3,161.5** | **0.39%** | **22.3%** | 1.73% |

The other 17 EU car industries together buy USD 162.7M (full list in the CSV). Two readings:
- **Seen as value, the dependence is tiny.** Chinese electronics are under 0.5% of what German car makers buy from other industries, and all electronics (C26 from anywhere) are only 1.7%.
- **Seen within the electronics input, the dependence is large.** China supplies 27% of German car makers' C26 inputs and 22% across the EU. That is the number that matters if those parts cannot be replaced.

### 7b. Comparison with BACI

| Measure (2024) | USD M |
| --- | ---: |
| ICIO: CHN_C26 sales to DEU_C29 | 1,444.0 |
| ICIO: CHN_C26 sales to all German users (Z + FD) | 37,866.9 |
| BACI: China to Germany, discrete chips 854110 + 854121 + 854129 + 854130 | 1,006.3 |
| BACI: China to Germany, all 8541 + 8542 | 4,607.4 |
| BACI: China's share of Germany's discrete-chip imports (from all sources, USD 3,724.8M) | **27.0%** |
| BACI: China's share of EU27 discrete-chip imports (USD 8,677.6M) | 18.0% |

- Discrete chips are 2.7% of everything China's C26 industry sells to Germany (1,006.3 / 37,866.9). C26 also contains computers, phones, displays and instruments.
- The BACI figure goes to all German buyers, not only car makers. ICIO cannot tell us how much of it reaches DEU_C29. Two allocations bracket it. **Proportional:** car makers take the same 3.8% share of Chinese discrete chips as of all CHN_C26 sales to Germany, which gives USD 38.4M. This is surely too low, because cars are heavy users of discretes. **All to cars:** USD 1,006.3M, 70% of the whole CHN_C26 to DEU_C29 flow. This is surely too high.
- China's share is 27.0% both of Germany's discrete-chip imports (BACI) and of DEU_C29's C26 inputs (ICIO). This is a coincidence of two different ratios, but it means both sources tell the same order of magnitude.

### 7c. Scenarios

**How the link cut is modelled.** A scenario cuts a share c of the flow CHN_C26 to buyer j. This is the same logic as Part 4, but the shock enters at a link instead of a whole node.
- Ghosh: in round 1 the buyer loses c x Z[CHN_C26, j] of output. Later rounds pass it on as before. China's C26 output is not reduced: a supply model does not charge the seller.
- No substitution: the missing share of j's C26 input is c x Z[CHN_C26, j] / (j's C26 inputs from all countries), and j's output falls by that share. Example: the full cut (i) removes 1,444.0 of DEU_C29's 5,341.4 of C26 inputs, so 27.0% of its C26 is missing and its output falls 27.0% in round 1.

Scenarios:
- **(i)** All CHN_C26 sales to all 27 EU car industries are cut (USD 3,161.5M).
- **(ii)** The cut is sized to BACI's discrete-chip value, proportional allocation (USD 57.8M across the EU; DEU_C29 cut USD 38.4M = 2.66% of its CHN_C26 link).
- **(ii-high)** As (ii), but each country's whole BACI discrete value lands on its car industry, capped at the link (USD 1,479.8M across the EU; DEU_C29 cut USD 1,006.3M = 69.7% of the link).

| Scenario | Model | DEU_C29 loss | DEU_C29 loss % | EU27 C29 loss | EU27 C29 loss % | World output loss |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| (i) all CHN_C26 to EU C29 | Ghosh | 1,806.6 | **0.37%** | 4,069.7 | 0.36% | 5,748.2 (0.003%) |
| (i) | No-sub, round 1 | 132,883.5 | **27.0%** | 270,431.9 | 23.7% | 270,431.9 (0.13%) |
| (i) | No-sub, full iteration | 491,528.1 | 100% | 1,139,447.6 | 100% | 99.9% of world output |
| (ii) BACI discrete, proportional | Ghosh | 46.9 | **0.0095%** | 74.3 | 0.0065% | 104.4 |
| (ii) | No-sub, round 1 | 3,531.3 | **0.72%** | 4,805.1 | 0.42% | 4,805.1 |
| (ii) | No-sub, full iteration | 379,429.3 | 77.2% | 878,650.0 | 77.1% | 76.9% of world output |
| (ii-high) BACI discrete, all to cars | Ghosh | 1,226.7 | **0.25%** | 1,890.1 | 0.17% | 2,656.4 |
| (ii-high) | No-sub, round 1 | 92,601.7 | **18.8%** | 131,915.4 | 11.6% | 131,915.4 |
| (ii-high) | No-sub, full iteration | 491,528.1 | 100% | 1,139,447.6 | 100% | 99.9% of world output |

The fully iterated no-substitution model is even more degenerate here than in Part 4. With a *permanent* link cut and no node held fixed, the iteration has no ceiling and climbs towards 100% (two runs stopped at the 1,000-iteration cap). It is reported only to show that it must not be used.

Top affected nodes (Ghosh, `p7_scenario_top10.csv`): in all three scenarios they are EU car industries (DEU, CZE, FRA, ESP, ITA, HUN, POL C29), followed by German trade (DEU_G) and machinery (DEU_C28). The ranking is sensible.

### 7d. Verdict on Nexperia

**At industry level the demo works only as a range, and only with the no-substitution rule limited to the first hop.**
- **Ghosh alone fails the story.** Even cutting *every* Chinese electronics part to EU car makers costs German car output 0.37%. That contradicts the event itself (stopped lines), because Ghosh treats a USD 0.50 chip as worth exactly USD 0.50 of car.
- **No-substitution, first hop, tells the story.** China supplies 27% of German car makers' electronics inputs (ICIO) and 27% of Germany's discrete-chip imports (BACI). If those cannot be replaced at once, up to 27% of German car output is at risk. The discrete-chip-only cut gives 0.7% to 18.8% depending on how much of the BACI value reaches car makers. That is a believable "lines at risk" upper bound, and it can be explained in one sentence.
- **Iterating no-substitution further is not believable** (it ends at 100%).
- **Recommended framing:** "Between 0.01% and 19% of German car output in the first round. The low end assumes chips are worth only their price; the high end assumes no plant can replace them." Treat it as a range, not a forecast.
- **What would make it stronger:** a product layer. Attach BACI HS6 flows (discrete chips, China to each EU country) as a separate "critical input" under C26, with China's share of each country's discrete imports driving the first-hop no-substitution loss, and Ghosh carrying it downstream. That is 4 HS6 codes x 27 countries, well within scope.

---

## Part 8. Gallium and germanium test (short)

Outputs: `data/derived/icio/b8_gallium_germanium.csv`, `b8_china_ga_ge_top_importers.csv`, `p8_ga_ge_icio.csv`, `p8_scenarios.csv`, `p8_scenario_top10.csv`.

**HS 2022 codes** (from the BACI product file `product_codes_HS22_V202601.csv`). Gallium and germanium have **no HS6 code of their own**:
- `811292` "Gallium, germanium, indium, niobium (columbium) and vanadium: articles thereof, unwrought, including waste and scrap, powders"
- `811299` "Gallium, germanium, indium, niobium (columbium) and vanadium: articles thereof, other than unwrought including waste and scrap and powders"
- `282560` "Germanium oxides and zirconium dioxide"

All values below are therefore **upper bounds**: they include indium, niobium, vanadium and zirconium dioxide.

**ICIO industry.** Unwrought gallium and germanium (8112.92, 8112.99) are basic non-ferrous metals, ISIC 2420, which falls in ICIO **C24B** "Manufacture of basic precious and other non-ferrous metals" (ISIC 242, 2432). Germanium oxides are inorganic basic chemicals, ISIC 2011, in ICIO **C20** "Manufacture of chemicals and chemical products". The code-level mapping is tested in Part 9.

| BACI 2024, China's exports | 811292 | 811299 | 282560 | Total |
| --- | ---: | ---: | ---: | ---: |
| World exports, USD M | 856.4 | 787.4 | 425.0 | 2,068.7 |
| China's exports, USD M | **242.9** | **184.8** | **166.6** | **594.3** |
| China's share of world | 28.4% | 23.5% | 39.2% | 28.7% |
| China's exports, tonnes | 1,401 | 1,649 | 20,370 | 23,420 |
| to EU27 | 37.4 | 34.9 | 60.2 | 132.6 |
| to Germany | 21.5 | 10.0 | 17.3 | 48.8 |
| to USA | 53.3 | 14.8 | 11.2 | 79.3 |
| to Japan | 15.7 | 11.9 | 28.2 | 55.9 |
| to Korea | 92.7 | 15.3 | 24.5 | 132.4 |

Context in ICIO: CHN_C24B exports USD 40,856.6M, so the two metal lines are **1.05%** of them. CHN_C20 exports USD 164,599.4M, so the oxide line is **0.10%** of them.

**Scenario.** China's exports in these lines (USD 546.2M of ICIO intermediate flows) are cut. Each export flow of CHN_C24B is cut by 1.05% and each of CHN_C20 by 0.10%.

| Model | World C26 (outside China) loss | JPN_C26 | KOR_C26 | USA_C26 | DEU_C26 | World output loss |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Ghosh | 58.6 (0.0021%) | 0.0024% | 0.0023% | 0.0001% | 0.0008% | 1,376.6 (0.0006%) |
| No-sub, round 1 | 2,119.5 (0.076%) | 0.035% | 0.048% | 0.012% | 0.011% | 52,288.6 (0.024%) |
| No-sub, full iteration | 62.7% | 62.7% | 62.7% | 62.7% | 62.7% | 62.7% (degenerate) |

Top affected (Ghosh): CAN_C24B, IND_F, IND_C24B, JPN_C24B, MEX_C24B, CHN_C26, MEX_C29 and so on: **metal processors and construction, not chip makers.** ICIO spreads CHN_C24B's exports over all its buyers in proportion to what they buy from C24B as a whole (aluminium, copper, precious metals). It has no way to know that gallium goes to compound-semiconductor and LED makers.

**Verdict on gallium: does not work at industry level.** The flow is about 1% of a broad metals industry, it reaches the wrong buyers, and the HS codes mix five metals. Even no-substitution at the first hop shows nothing. **What would work:** a product layer, as for Nexperia. Take the BACI flows of 811292 from China to each country, state an explicit assumption ("gallium is a critical input to C26 in each importing country; share X of 811292 is gallium"), and apply first-hop no-substitution to C26 there. The assumption must be visible in the UI, because no public dataset splits the HS code by metal. Also note that China put gallium and germanium exports under licensing in 2023, so the 2024 BACI values already reflect controls (public record, not from this data).

---

## Part 9. Product-to-industry bridge (HS 2022 to ISIC Rev.4 to ICIO)

Script: `pipeline/icio/hs_isic_bridge.py`, follow-up `pipeline/icio/twn_c26_trend.py`. Outputs: `data/derived/icio/p9_hs22_to_icio.csv` (all 5,613 HS 2022 codes), `p9_bridge_tests.csv`, `p9_multi_mappings.csv`, `p9_twn_baci_vs_icio.csv`, `p9_twn_c26_trend.csv`, `p9_twn_c26_top_hs.csv`. Raw files: `data/raw/icio/hs_isic/`.

### Source

**UNSD publishes no direct HS 2022 to ISIC Rev.4 table.** Its classifications page (https://unstats.un.org/unsd/classifications/Econ, section "Correspondence tables", read 2026-12-05) offers HS 2022 only against older HS versions, SITC and BEC. Its ISIC Rev.4 tables run against CPC, ISIC 3.1, ISIC 5, NACE and NAICS. The official route is therefore a chain of three UNSD tables:

| Step | File | URL | Format | Version / date |
| --- | --- | --- | --- | --- |
| HS 2022 to HS 2017 | HS2022toHS2017ConversionAndCorrelationTables.xlsx | https://unstats.un.org/unsd/classifications/Econ/tables/HS2022toHS2017ConversionAndCorrelationTables.xlsx | xlsx, two sheets: "Conversions" (one HS 2017 code per HS 2022 code, 5,613 rows) and "Correlations" (all overlaps, typed 1:1 / n:1 / 1:n / n:n) | no date in file; general note "HS2022 conversion to earlier HS versions and other classifications - v.1.0" |
| HS 2017 to CPC 2.1 | CPC21-HS2017.csv (+ Technical_note_CPC21-HS2017.pdf) | https://unstats.un.org/unsd/classifications/Econ/tables/CPC/CPCv21_HS2017/CPC21-HS2017.csv | csv with partial-match flags | no date in file |
| CPC 2.1 to ISIC Rev.4 | isic4-cpc21.txt (+ readme.txt) | https://unstats.un.org/unsd/classifications/Econ/tables/ISIC/ISIC4_CPCv21/isic4-cpc21.txt | csv text with partial-match flags | readme: "Initial publication: 19.08.2015" |
| ISIC Rev.4 to ICIO industry | ICIO ReadMe, sheet "Activities", column "ISIC Rev.4" | (Part 1) | xlsx | 2026 edition |

**Licence: not found.** The UNSD page footer links "Terms of Use" to http://www.un.org/en/aboutun/terms/. That page, https://www.un.org/en/about-us/terms-of-use, and https://unstats.un.org/UNSDWebsite/terms-of-use all refused automated reading on 2026-12-05 (HTTP 403, or an empty page that only renders in a browser). No licence text appears in the downloaded files. Someone needs to read the UN terms in a browser before we redistribute the derived bridge. Using it internally to aggregate BACI is low risk; redistributing it is the open question.

**Not checked:** OECD's own HS-to-ISIC conversion keys for its Bilateral Trade by Industry and End-use database (BTDIxE). They may be a more direct, OECD-consistent alternative. The WITS concordance page offers HS 2022 only against BEC, GTAP, older HS and SITC; it has no HS 2022 to ISIC Rev.4 table.

### How the bridge works, in plain words

Each HS 2022 code is first converted to the HS 2017 code UNSD assigns it in the "Conversions" sheet. Then we look up which CPC 2.1 products that HS 2017 code belongs to, and which ISIC Rev.4 classes make those products. Finally each ISIC class is placed in its ICIO industry by the ReadMe's ISIC column (for example ISIC 2610 belongs to division 26, so ICIO C26; ISIC 2420 belongs to group 242, so ICIO C24B). Tiny example: 854231 (processors) to HS 2017 854231, to CPC 47160 ("electronic integrated circuits"), to ISIC 2610 ("manufacture of electronic components and boards"), to ICIO C26.

### Test: 8541 and 8542 map to C26, and the gallium and germanium codes

| HS 2022 | HS 2017 (conversion) | HS22 to HS17 relation | CPC 2.1 | ISIC Rev.4 | ICIO |
| --- | --- | --- | --- | --- | --- |
| 282560 | 282560 | 1:1 | 34220 | 2011 | **C20** |
| 811292 | 811292 | n:1 | 41601 | 2420 | **C24B** |
| 811299 | 811299 | n:1 | 41602 | 2420 | **C24B** |
| 854110 | 854110 | n:1 | 47150 | 2610 | **C26** |
| 854121 | 854121 | n:1 | 47150 | 2610 | **C26** |
| 854129 | 854129 | n:1 | 47150 | 2610 | **C26** |
| 854130 | 854130 | n:1 | 47150 | 2610 | **C26** |
| 854141 | 854140 | n:1 | 47150 | 2610 | **C26** |
| 854142 | 854140 | n:1 | 47150 | 2610 | **C26** |
| 854143 | 854140 | n:1 | 47150 | 2610 | **C26** |
| 854149 | 854140 | n:1 | 47150 | 2610 | **C26** |
| 854151 | 851712 | n:n (157 HS 2017 codes) | 47222 | 2630 | **C26** |
| 854159 | 851712 | n:n (157 HS 2017 codes) | 47222 | 2630 | **C26** |
| 854160 | 854160 | n:1 | 47150 | 2610 | **C26** |
| 854190 | 854190 | n:1 | 47173 | 2610 | **C26** |
| 854231 | 854231 | n:1 | 47160 | 2610 | **C26** |
| 854232 | 854232 | n:1 | 47160 | 2610 | **C26** |
| 854233 | 854233 | n:1 | 47160 | 2610 | **C26** |
| 854239 | 854239 | n:1 | 47160 | 2610 | **C26** |
| 854290 | 854290 | n:1 | 47173 | 2610 | **C26** |

**Result: all 17 HS 2022 codes under 8541 and 8542 map to C26 only. 811292 and 811299 map to C24B, and 282560 to C20, confirming Part 8.** One wrinkle: 854151 (semiconductor-based transducers) and 854159 are new in HS 2022 and belong to an n:n group of 157 HS 2017 codes. UNSD's conversion sends them to 851712 (telephones), which is still C26 but via ISIC 2630, not 2610. If instead every correlated HS 2017 code is followed, they spread over C25, C26, C27, C28, C29, C31T33 and J58T60. Their combined Taiwan exports are USD 0.48 billion, so this does not matter for the chip demo.

### Many-to-many mappings

Of 5,613 HS 2022 codes, **5,304 map to exactly one ICIO industry**, 175 to two, 21 to three and one to seven (962000, monopods and tripods). **112 map to none.** These are almost all waste and scrap (CPC division 39, for example copper scrap 740400), which the UNSD ISIC-CPC table does not assign to any industry. They need a manual rule (assign scrap to the industry of the base material, for example copper scrap to C24B).

Weighted by Taiwan's 2024 BACI exports, only **2.2%** of value sits in codes that reach more than one ICIO industry. The largest are below (value split equally across industries in the validation):

| HS 2022 | ICIO industries | Taiwan BACI exports 2024, USD M |
| --- | --- | ---: |
| 851220 | C27 C29 | 1,553.0 |
| 900219 | C26 C27 | 1,506.6 |
| 853224 | C26 C27 | 1,326.5 |
| 900120 | C26 C27 | 778.7 |
| 900130 | C26 C27 | 521.0 |
| 853321 | C26 C27 | 463.2 |
| 900190 | C26 C27 | 445.6 |
| 847050 | C26 C28 | 352.5 |

None of these touch 8541/8542. The mix that matters for us is C26 against C27 (optical parts, capacitors, resistors: 9002, 8532, 8533) and C27 against C29 (vehicle lighting, 8512). For a chip-and-car demo these should be fixed by hand to one industry each.

### Validation: Taiwan's BACI exports mapped to ICIO industries vs ICIO's Taiwan exports, 2024

| ICIO | BACI Taiwan (490) exports mapped, USD M | ICIO TWN exports, USD M | Ratio |
| --- | ---: | ---: | ---: |
| C26 | 358,265.5 | 211,569.0 | 1.69 |
| C20 | 30,964.0 | 29,685.9 | 1.04 |
| C28 | 25,447.8 | 22,252.9 | 1.14 |
| C27 | 17,300.5 | 13,358.1 | 1.29 |
| C25 | 14,371.9 | 14,276.3 | 1.01 |
| C24A | 10,085.2 | 11,471.2 | 0.88 |
| C22 | 8,743.8 | 7,924.7 | 1.10 |
| C31T33 | 8,386.7 | 5,120.1 | 1.64 |
| C29 | 7,189.6 | 7,563.3 | 0.95 |
| C13T15 | 7,177.5 | 7,304.1 | 0.98 |
| C302T309 | 7,103.3 | 8,650.0 | 0.82 |
| C24B | 6,462.4 | 6,493.7 | 0.99 |

**Of the 15 largest goods industries, 10 agree within 15%** (for example C20 1.04, C25 1.01, C24B 1.00, C29 0.95, C13T15 0.98). That is good evidence the bridge works. Larger gaps: C31T33 1.64, C27 1.30, C302T309 0.82 and C17_18 0.76 (full list in the CSV). Refined petroleum (C19) is almost absent from BACI's Taiwan data (USD 267M against ICIO's USD 15,836M), which looks like a mirror-data gap. **C26 is the big outlier: BACI is 1.69 times ICIO, a gap of USD 146.7B, larger than all other industries' gaps combined.** The BACI C26 total is chips (the three largest 8542 codes alone: USD 216.2B) plus computers and servers (847150, 847180, 847330: USD 63.9B) plus network equipment, storage and displays:

| HS 2022 | Taiwan BACI exports 2024, USD M | Description |
| --- | ---: | --- |
| 854239 | 108,316.2 | Electronic integrated circuits: n.e.c. in heading no. 8542 |
| 854231 | 80,364.9 | Electronic integrated circuits: processors and controllers, whether or not combined with m |
| 854232 | 27,528.4 | Electronic integrated circuits: memories |
| 847150 | 24,301.9 | Units of automatic data processing machines: processing units other than those of item no. |
| 847180 | 21,465.7 | Units of automatic data processing machines: n.e.c. in item no. 8471.50, 8471.60 or 8471.7 |
| 847330 | 18,118.0 | Machinery: parts and accessories (other than covers, carrying cases and the like) of the m |
| 851762 | 14,432.1 | Communication apparatus (excluding telephone sets or base stations): machines for the rece |
| 852351 | 8,239.1 | Semiconductor media: solid-state non-volatile storage devices, whether or not recorded, ex |

**Trend check, 2022-2024 (USD million):**

| Year | BACI Taiwan all goods | BACI Taiwan C26 codes | BACI Taiwan 8541+8542 | ICIO TWN_C26 output | ICIO TWN_C26 exports | BACI C26 / ICIO exports | BACI chips / ICIO exports |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2022 | 707,995.6 | 486,548.2 | 369,691.3 | 337,067.1 | 223,361.4 | 2.18 | 1.66 |
| 2023 | 468,690.1 | 291,665.1 | 198,801.7 | 314,380.5 | 194,537.3 | 1.50 | 1.02 |
| 2024 | 526,138.6 | 354,549.2 | 226,399.4 | 332,301.9 | 211,569.0 | 1.68 | 1.07 |

**Surprise: BACI's Taiwan figures are unstable between years.** BACI Taiwan chip exports fall from USD 369.7B in 2022 to USD 198.8B in 2023 (-46%), and total goods exports from USD 708.0B to USD 468.7B (-34%). Over the same years ICIO's TWN_C26 exports move from USD 223.4B to USD 194.5B (-13%). Taiwan does not report to UN Comtrade, so BACI code 490 is built entirely from partners' mirror reports. Swings of this size look like a reporting artefact (for example how partners record Taiwan or re-exports via Hong Kong) rather than real trade. We did not find the cause. **Consequences:**
- The Part 2 ratio (BACI chips / ICIO C26 exports = 1.07) is not robust: the same ratio is 1.65 for 2022 and 1.02 for 2023. The safe reading stays the same, "chips are the bulk of Taiwan's C26 exports", but no precise share can be computed from these two sources.
- The BACI track's Taiwan figures (USD 226.4B, 21.6% of world chip exports) should carry this caveat. If the demo shows Taiwan's world share, the 2023 and 2024 values (199B, 226B) are mutually consistent; 2022 is not.
- ICIO's Taiwan numbers are smooth and match BACI for non-electronics goods, so **ICIO should be the base for Taiwan's sizes in the graph**, with BACI used for product detail.

