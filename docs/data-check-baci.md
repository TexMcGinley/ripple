# Data check: CEPII BACI (Track 2a)

## Summary

- Downloaded CEPII BACI **HS22, version V202601** (release date 2026-01-22, access date 2026-12-05) directly from CEPII; it covers 2022-2024, so **2024 is the latest year and was used**.
- HS 8541 + 8542 world exports in 2024 were **1,048,824,671.780 thousand USD (USD 1.049 trillion)**; **Taiwan (BACI code 490, "Other Asia, nes") was the largest exporter at USD 226.40 billion, 21.59% of world exports**.
- Taiwan's exports split: **8541 USD 5.57 billion (4.10% of world 8541)** and **8542 USD 220.83 billion (24.19% of world 8542)**. The single largest line is **854239 (ICs n.e.c.) at USD 108.32 billion, 36.53% of world exports of that code**.
- Other large exporters are China (20.95%), Korea (13.54%), Malaysia (8.27%), Singapore (7.48%), USA (5.12%) and Japan (4.47%); plausible alternative suppliers exist at country level, but several are re-export/assembly hubs.
- **Verdict input: yes**, the BACI numbers look meaningful for a country-level Taiwan shock demo and as a 2024 baseline for the Nexperia story. Main caveats: 2024 predates the October 2025 Nexperia event, BACI is annual/product-country only, has no company-level data, does not separate re-exports, and HS6 854239 is a coarse residual category.

All values below are from BACI's `v` variable, whose native unit is **thousands of current USD**. Converted USD values are also shown. Derived CSVs are in `data/derived/`.

---

## Source and licence

| Item | Value |
| --- | --- |
| Database | CEPII BACI, HS revision 22 (HS22) |
| Release | V202601 |
| Release date (Readme) | 2026-01-22 |
| Coverage in this release | 2022-2024 for HS22 |
| Year used | 2024 (latest available) |
| Official database page | https://www.cepii.fr/CEPII/en/bdd_modele/bdd_modele_item.asp?id=37 |
| BACI documentation page | https://www.cepii.fr/DATA_DOWNLOAD/baci/doc/baci_webpage.html |
| Download URL used | https://www.cepii.fr/DATA_DOWNLOAD/baci/data/BACI_HS22_V202601.zip |
| Access date | 2026-12-05 |
| Licence | Etalab Open Licence 2.0 |

The CEPII item page states:

> **Licence:** [Etalab 2.0](https://www.etalab.gouv.fr/wp-content/uploads/2018/11/open-licence.pdf)

The BACI FAQ on the official BACI page states:

> BACI is distributed under the Etalab [Open Licence 2.0](https://www.etalab.gouv.fr/wp-content/uploads/2018/11/open-licence.pdf), which means that any use is authorized, provided the source is mentionned. Mentioning BACI and the CEPII is an appropriate reference, ideally a link to the webpage can be added.

The reference CEPII asks users to cite, quoted from the official BACI page:

> Gaulier, G. and Zignago, S. (2010) BACI: International Trade Database at the Product-Level. The 1994-2007 Version. CEPII Working Paper, N°2010-23

The official BACI page also carries the release notes link, https://www.cepii.fr/DATA_DOWNLOAD/baci/doc/release_notes_202601.pdf. The page text was read on 2026-12-05. No licence text beyond the official CEPII wording above is reproduced here; the full Etalab 2.0 terms are in the PDF linked by CEPII.

---

## How to run

No virtual environment was used; the scripts were run with the **system Python 3.13.5** already carrying pandas 2.2.3, numpy 2.1.3 and pyarrow 21.0.0. From the repository root:

```bash
python -m pip install -r pipeline/requirements.txt
python pipeline/baci_download.py
python -I pipeline/baci_analysis.py
```

`python -I` is used for the analysis because it reads downloaded files. The download script is plain Python standard library (`urllib`, `zipfile`) and needs no extra package.

Manual fallback if the direct URL ever requires a click-through: open https://www.cepii.fr/CEPII/en/bdd_modele/bdd_modele_item.asp?id=37, click the HS22 (2022-2024) link, save `BACI_HS22_V202601.zip` into `data/raw/baci/`, then run `python pipeline/baci_download.py` (it detects the existing zip and only extracts) and `python -I pipeline/baci_analysis.py`.

The scripts resolve all paths from the repository root, so they work from any current directory.

---

## Taiwan code handling

The country metadata file shipped in the archive, `country_codes_V202601.csv`, was checked directly. The exact row is:

```csv
490,"Other Asia, nes",,S19
```

Taiwan has no own code in BACI. The official BACI FAQ says:

> The United Nations does not publish trade statistics for Taiwan. As a result, neither COMTRADE nor BACI include trade data explicitly labeled for Taiwan. However, the category “Asia, not elsewhere specified” (country code 490) serves as a reliable proxy. In theory, this code could include trade with any unspecified Asian territory, but in practice, it almost exclusively reflects trade with Taiwan, aside from a few exceptions among specific reporting countries.

All "Taiwan" figures in this report and in the derived CSVs use exporter/importer code **490**. The proxy caveat is carried into the verdict: 490 is treated as Taiwan because CEPII documents it as an almost-exclusive proxy, not because the data contain a literal Taiwan label.

---

## Results tables

### Taiwan total exports, 2024

Source: `data/derived/baci_8541_8542_taiwan_totals.csv`.

| Product group | Value (thousand USD) | Value (USD) | Share of world exports |
| --- | ---: | ---: | ---: |
| 8541 | 5,570,363.285 | 5,570,363,285 | 4.1004% |
| 8542 | 220,829,069.166 | 220,829,069,166 | 24.1879% |
| 8541 + 8542 | 226,399,432.451 | 226,399,432,451 | 21.5860% |

Taiwan ranked **1st of 223 exporters** in the filtered data for 8541 + 8542 combined.

### Taiwan exports by HS6, 2024

Source: `data/derived/baci_8541_8542_taiwan_by_hs6.csv`. Codes absent from the filtered flows are shown as zero because BACI records only strictly positive flows. "Share of Taiwan" is share of the USD 226.40 billion combined total; "share of world" is Taiwan's share of world exports of that HS6 code.

| HS6 | Short description | Value (thousand USD) | Value (USD) | Share of Taiwan | Share of world |
| --- | --- | ---: | ---: | ---: | ---: |
| 854110 | Diodes, other than photosensitive/LED | 1,061,750.363 | 1,061,750,363 | 0.4690% | 9.9747% |
| 854121 | Transistors, dissipation < 1 W | 166,250.685 | 166,250,685 | 0.0734% | 3.7471% |
| 854129 | Transistors, dissipation >= 1 W | 971,588.854 | 971,588,854 | 0.4291% | 3.4569% |
| 854130 | Thyristors, diacs and triacs | 17,496.700 | 17,496,700 | 0.0077% | 1.1796% |
| 854141 | Photosensitive devices: LEDs | 1,125,398.330 | 1,125,398,330 | 0.4971% | 8.6689% |
| 854142 | Photovoltaic cells, not assembled | 38,707.107 | 38,707,107 | 0.0171% | 0.6785% |
| 854143 | Photovoltaic cells, assembled in modules/panels | 42,966.667 | 42,966,667 | 0.0190% | 0.0885% |
| 854149 | Other photosensitive diodes | 571,640.064 | 571,640,064 | 0.2525% | 7.1321% |
| 854151 | Semiconductor-based transducers | 34,668.596 | 34,668,596 | 0.0153% | 4.4846% |
| 854159 | Photosensitive devices n.e.c. | 450,056.514 | 450,056,514 | 0.1988% | 11.6465% |
| 854160 | Mounted piezo-electric crystals | 640,180.546 | 640,180,546 | 0.2828% | 10.9004% |
| 854190 | Parts for diodes/transistors/photosensitive devices | 449,658.859 | 449,658,859 | 0.1986% | 8.3347% |
| 854231 | Processors and controllers | 80,364,863.399 | 80,364,863,399 | 35.4969% | 21.1940% |
| 854232 | Memories | 27,528,435.693 | 27,528,435,693 | 12.1592% | 13.6956% |
| 854233 | Amplifiers | 1,502,820.882 | 1,502,820,882 | 0.6638% | 9.7540% |
| 854239 | Electronic integrated circuits n.e.c. | 108,316,174.891 | 108,316,174,891 | 47.8430% | 36.5293% |
| 854290 | Parts of electronic integrated circuits | 3,116,774.301 | 3,116,774,301 | 1.3767% | 14.9429% |

The combined total is dominated by **8542 (97.5% of Taiwan's 8541+8542 exports)**, and within 8542 by **854239 (47.8% of the combined Taiwan total)** and **854231 (35.5%)**.

### Top 10 importers from Taiwan, 8541 + 8542, 2024

Source: `data/derived/baci_8541_8542_taiwan_top_importers.csv`. Shares are of Taiwan's combined exports (USD 226.40 billion).

| Rank | Code | Importer | Value (thousand USD) | Value (USD) | Share of Taiwan exports |
| ---: | ---: | --- | ---: | ---: | ---: |
| 1 | 156 | China | 54,235,866.441 | 54,235,866,441 | 23.9558% |
| 2 | 344 | China, Hong Kong SAR | 45,085,258.340 | 45,085,258,340 | 19.9140% |
| 3 | 702 | Singapore | 40,575,383.113 | 40,575,383,113 | 17.9220% |
| 4 | 410 | Rep. of Korea | 21,896,603.740 | 21,896,603,740 | 9.6717% |
| 5 | 392 | Japan | 13,023,913.188 | 13,023,913,188 | 5.7526% |
| 6 | 842 | USA | 10,652,910.663 | 10,652,910,663 | 4.7054% |
| 7 | 458 | Malaysia | 8,834,317.208 | 8,834,317,208 | 3.9021% |
| 8 | 764 | Thailand | 8,091,236.542 | 8,091,236,542 | 3.5739% |
| 9 | 699 | India | 5,756,232.783 | 5,756,232,783 | 2.5425% |
| 10 | 704 | Viet Nam | 4,538,565.930 | 4,538,565,930 | 2.0047% |

The top 10 absorb **93.94%** of Taiwan's combined exports; China + Hong Kong + Singapore alone absorb **61.79%**. Those three are also assembly/transshipment hubs, so this is not the same as final demand.

### Top 10 other exporters of 8541 + 8542, 2024

Source: `data/derived/baci_8541_8542_top_other_exporters.csv`. Taiwan (rank 1 overall) is excluded. Shares are of world exports (USD 1.049 trillion).

| Rank | Code | Exporter | Value (thousand USD) | Value (USD) | Share of world |
| ---: | ---: | --- | ---: | ---: | ---: |
| 1 | 156 | China | 219,732,475.853 | 219,732,475,853 | 20.9504% |
| 2 | 410 | Rep. of Korea | 141,969,888.434 | 141,969,888,434 | 13.5361% |
| 3 | 458 | Malaysia | 86,714,756.140 | 86,714,756,140 | 8.2678% |
| 4 | 702 | Singapore | 78,436,567.299 | 78,436,567,299 | 7.4785% |
| 5 | 842 | USA | 53,735,816.808 | 53,735,816,808 | 5.1234% |
| 6 | 392 | Japan | 46,923,881.524 | 46,923,881,524 | 4.4739% |
| 7 | 704 | Viet Nam | 39,997,365.759 | 39,997,365,759 | 3.8135% |
| 8 | 608 | Philippines | 25,754,820.166 | 25,754,820,166 | 2.4556% |
| 9 | 276 | Germany | 23,808,291.238 | 23,808,291,238 | 2.2700% |
| 10 | 764 | Thailand | 18,294,776.215 | 18,294,776,215 | 1.7443% |

Adding Taiwan back in, the top three exporters (Taiwan, China, Korea) account for **56.07%** of world 8541 + 8542 exports; the top six (adding Malaysia, Singapore, USA) account for **76.94%**. Alternative country-level suppliers exist, but capacity substitutability cannot be read from BACI.

---

## Hong Kong re-exports

Sources: `data/derived/baci_8541_8542_hk_by_heading.csv` and `data/derived/baci_8541_8542_hk_top_destinations.csv`.

| Product group | Value (thousand USD) | Value (USD) | Share of world exports |
| --- | ---: | ---: | ---: |
| 8541 | 901,256.411 | 901,256,411 | 0.6634% |
| 8542 | 12,318,119.798 | 12,318,119,798 | 1.3492% |
| 8541 + 8542 | 13,219,376.209 | 13,219,376,209 | 1.2604% |

Hong Kong is **rank 13 of 223 exporters**, just outside the top 10, with **USD 13.22 billion** of exports. Its top destinations are concentrated in assembly locations:

| Rank | Code | Destination | Value (thousand USD) | Value (USD) | Share of HK exports |
| ---: | ---: | --- | ---: | ---: | ---: |
| 1 | 704 | Viet Nam | 8,587,962.203 | 8,587,962,203 | 64.9650% |
| 2 | 410 | Rep. of Korea | 1,045,482.731 | 1,045,482,731 | 7.9087% |
| 3 | 458 | Malaysia | 928,269.986 | 928,269,986 | 7.0220% |
| 4 | 528 | Netherlands | 455,784.070 | 455,784,070 | 3.4478% |
| 5 | 608 | Philippines | 420,275.318 | 420,275,318 | 3.1792% |
| 6 | 699 | India | 228,714.976 | 228,714,976 | 1.7301% |
| 7 | 643 | Russian Federation | 194,362.174 | 194,362,174 | 1.4703% |
| 8 | 348 | Hungary | 177,313.087 | 177,313,087 | 1.3413% |
| 9 | 156 | China | 145,077.055 | 145,077,055 | 1.0975% |
| 10 | 376 | Israel | 119,508.216 | 119,508,216 | 0.9040% |

**What this means.** BACI reconciles mirror flows (reported exports against reported imports, with CIF costs removed and reporter reliability weighted) but **does not separate re-exports from domestic exports**. A flow is attributed to the reporting exporter, not to the country where value was added. Hong Kong's 64.97% destination share to Viet Nam, and its very large 8542 share relative to tiny domestic production, are the signature of re-export/transshipment. For the "other exporters" view this means Hong Kong's USD 13.22 billion should not be read as Hong Kong chip production. HK itself is outside the top 10 (rank 13), so it does not directly displace a top-10 row, but the same caveat applies to Singapore (7.48%) and Malaysia (8.27%), which combine domestic production and re-export. A country-level "exporter" in BACI is a gross-flow origin, not a value-added origin.

---

## Nexperia-relevant flows

### What BACI can and cannot show, and the HS22 code issue

- **Can show:** annual 2024 bilateral country-product gross flows, reconciled across mirror reports, for the HS6 codes that contain discrete diodes/transistors/thyristors and for all of 8541/8542.
- **Cannot show:** company-level Nexperia flows, monthly timing, inventories, prices, production capacity, or the October 2025 export block itself. **The latest BACI year is 2024, which predates the shock.** BACI is therefore a baseline and topology input, not evidence of the shock's impact.
- **HS22 has no 854150.** The task's example code 854150 does not exist in the HS22 product file; the old photosensitive-device code was split. The four discrete semiconductor codes used here are **854110 (diodes), 854121 and 854129 (transistors), 854130 (thyristors/diacs/triacs)**. They are a subset of 8541, so they must not be added on top of the 8541 total.

### China exports of discrete codes, world and EU, 2024

Source: `data/derived/baci_nexperia_china_discrete_by_code.csv`.

| HS6 | Value to world (thousand USD) | Value to world (USD) | Value to EU27 (thousand USD) | Value to EU27 (USD) | EU share of China exports |
| --- | ---: | ---: | ---: | ---: | ---: |
| 854110 | 4,113,488.576 | 4,113,488,576 | 582,224.434 | 582,224,434 | 14.1540% |
| 854121 | 1,607,927.004 | 1,607,927,004 | 170,229.720 | 170,229,720 | 10.5869% |
| 854129 | 7,966,620.906 | 7,966,620,906 | 761,262.934 | 761,262,934 | 9.5557% |
| 854130 | 407,074.461 | 407,074,461 | 47,028.798 | 47,028,798 | 11.5529% |
| **Total** | **14,095,110.947** | **14,095,110,947** | **1,560,745.886** | **1,560,745,886** | **11.0730%** |

### China discrete-code exports to EU27 by importer, 2024

Source: `data/derived/baci_nexperia_china_discrete_to_eu.csv`. EU27 is an explicit code list in the script because BACI has no EU aggregate. Shares are of China's USD 1.5607 billion discrete exports to the EU27.

| Rank | Code | Importer | Value (thousand USD) | Value (USD) | Share of China-to-EU |
| ---: | ---: | --- | ---: | ---: | ---: |
| 1 | 276 | Germany | 1,006,303.121 | 1,006,303,121 | 64.4758% |
| 2 | 251 | France | 81,724.758 | 81,724,758 | 5.2363% |
| 3 | 348 | Hungary | 73,964.477 | 73,964,477 | 4.7390% |
| 4 | 203 | Czechia | 59,846.396 | 59,846,396 | 3.8345% |
| 5 | 616 | Poland | 58,064.116 | 58,064,116 | 3.7203% |
| 6 | 724 | Spain | 43,198.856 | 43,198,856 | 2.7678% |
| 7 | 528 | Netherlands | 36,250.081 | 36,250,081 | 2.3226% |
| 8 | 100 | Bulgaria | 28,314.996 | 28,314,996 | 1.8142% |
| 9 | 56 | Belgium | 26,721.473 | 26,721,473 | 1.7121% |
| 10 | 40 | Austria | 24,522.758 | 24,522,758 | 1.5712% |

Germany alone takes **64.48%** of China's 2024 discrete-semiconductor exports to the EU27 (USD 1.006 billion); the Netherlands is **2.32%** (USD 36.25 million). The full 27-row table is in the CSV.

### Netherlands-China two-way flows, 2024

Source: `data/derived/baci_nexperia_nl_cn_flows.csv`. "8541 (all)" and "8542 (all)" are headings; "discrete (subset of 8541)" is included inside the 8541 row and must not be added to it.

| Direction | Product group | Value (thousand USD) | Value (USD) |
| --- | --- | ---: | ---: |
| NL -> CN | 8541 (all) | 15,789.817 | 15,789,817 |
| NL -> CN | 8542 (all) | 211,924.196 | 211,924,196 |
| NL -> CN | discrete (subset of 8541) | 1,475.287 | 1,475,287 |
| CN -> NL | 8541 (all) | 2,064,172.822 | 2,064,172,822 |
| CN -> NL | 8542 (all) | 384,778.682 | 384,778,682 |
| CN -> NL | discrete (subset of 8541) | 36,250.081 | 36,250,081 |

In 2024 the Netherlands exported **USD 227.71 million** of 8541+8542 to China and imported **USD 2.449 billion** from China. The two-way discrete-semiconductor flow is small on the Dutch export side (USD 1.48 million) and material on the China-to-Netherlands side (USD 36.25 million). These are country-product totals; **none of it is attributable to Nexperia in BACI**, and the data cannot show whether goods are wafers, packaged parts, or re-exports.

---

## File sizes, row counts, load times

Source: `data/derived/baci_run_stats.csv` (regenerated on each run).

| Metric | Value |
| --- | ---: |
| Zip download | 301,386,611 bytes (287.4 MiB) |
| Extracted 2022 CSV | 358,848,697 bytes |
| Extracted 2023 CSV | 378,631,303 bytes |
| Extracted 2024 CSV | 366,160,727 bytes (349.2 MiB) |
| Country metadata CSV | 5,346 bytes |
| Product metadata CSV | 630,077 bytes |
| Total rows, 2024 file | 11,250,411 |
| Rows after filtering to 8541/8542 | 61,174 (8541: 37,661; 8542: 23,513) |
| Distinct exporters in filtered data | 223 |
| Load time, pandas `read_csv` with dtypes | 8.57 s (6.18-8.57 s across runs) |
| Load time, `pyarrow.csv.read_csv` with explicit column types | 0.50 s |
| Analysis script total runtime (including both loads and CSV writes) | about 12 s |

Machine context: Windows 11 Home 10.0.26300, Intel Core i7-10875H (8 cores / 16 logical processors), 15.9 GB RAM, 42 GB free disk at run time, Python 3.13.5, pandas 2.2.3, numpy 2.1.3, pyarrow 21.0.0, system Python (no venv). `k` was read as a string to preserve leading zeros; `i` and `j` as int16; `t` as int16; `v` and `q` as float64.

---

## Caveats

- **Data window:** 2024 is the latest BACI year in V202601 and predates the October 2025 Nexperia export block. BACI can support a pre-shock baseline, not the event itself. CEPII's FAQ warns that the most recent year is not necessarily definitive and may be revised; some flows may be missing or reported by only one partner.
- **Reconciliation:** BACI values are reconciled mirror flows, not raw customs declarations. They are not directly comparable to a single country's published export statistics. CEPII removes estimated CIF costs from import values and weights reporter reliability.
- **Re-exports:** BACI does not separate re-exports. Hong Kong (rank 13, 1.26% of world) is the clearest example, with 64.97% of its 8541+8542 exports going to Viet Nam; Singapore and Malaysia are also mixed production/re-export hubs.
- **Country proxy:** all Taiwan figures use code 490 "Other Asia, nes", documented by CEPII as an almost-exclusive Taiwan proxy but not a literal Taiwan code.
- **Product granularity:** HS6 cannot distinguish leading-edge from mature nodes. 854239 is a residual "n.e.c." IC code and carries 47.8% of Taiwan's combined exports and 36.5% of world exports of that code, so it is both economically important and analytically coarse. 8541 also includes LEDs, photovoltaic cells, crystals and parts, not only discrete semiconductors.
- **Gross flows, not value added:** a BACI "exporter" is the reporting country of export, not the country where value was added. Double counting across borders is possible.
- **No company data:** BACI contains no firms, so the Nexperia story can only be examined through country-product aggregates; the task explicitly excludes company-level data.
- **Zeros:** BACI records only strictly positive flows, so a missing HS6/importer pair means no recorded positive flow, not necessarily a measured zero.
- **Machine-specific timings:** load times and machine context above describe this run only.

---

## Verdict input

**Yes, the BACI numbers look meaningful, with caveats.**

Reasons:

1. **Supply concentration is real and visible.** Taiwan is the world's largest exporter of 8541+8542 combined (21.59%), with 36.53% of world 854239 and 21.19% of world 854231. A "Taiwan semiconductor exports drop 40%" shock is therefore a large, non-trivial event in the data, not a rounding error.
2. **Alternative exporters exist at country level.** China (20.95%), Korea (13.54%), Malaysia (8.27%), Singapore (7.48%), USA (5.12%) and Japan (4.47%) give the scenario engine plausible substitution destinations. Whether those countries can actually absorb the volume is a modelling assumption BACI cannot validate.
3. **Demand concentration is also meaningful.** China + Hong Kong + Singapore take 61.79% of Taiwan's combined chip exports, so a Taiwan shock will propagate visibly into those nodes and then into final assembly. That is exactly the first/second-order structure the demo needs.
4. **The Nexperia baseline is usable.** In 2024 China exported USD 1.561 billion of discrete codes 854110/854121/854129/854130 to the EU27, 64.48% of it to Germany; the Netherlands-China two-way chip flows are also present. BACI can establish the baseline topology and magnitudes for the story.

Caveats that limit the claim:

- BACI cannot show the October 2025 shock, monthly dynamics, inventories, prices, capacity, or anything Nexperia-specific.
- Re-export hubs and gross-flow attribution inflate "exporter" totals and blur origin.
- HS6 aggregation, especially residual 854239, hides the leading-edge/mature split that matters for chips.
- The latest year (2024) is subject to revision, and 490 is a documented proxy rather than a literal Taiwan label.

For a hackathon demo, BACI is fit for **baseline country-product topology and order-of-magnitude shares**, not for claiming causal or firm-level precision. The scenario assumptions (shock size, substitutability, pass-through) must be stated as assumptions, not derived from BACI.

---

## Derived CSVs

- `data/derived/baci_8541_8542_taiwan_totals.csv`
- `data/derived/baci_8541_8542_taiwan_by_hs6.csv`
- `data/derived/baci_8541_8542_taiwan_top_importers.csv`
- `data/derived/baci_8541_8542_top_other_exporters.csv`
- `data/derived/baci_8541_8542_hk_by_heading.csv`
- `data/derived/baci_8541_8542_hk_top_destinations.csv`
- `data/derived/baci_nexperia_china_discrete_by_code.csv`
- `data/derived/baci_nexperia_china_discrete_to_eu.csv`
- `data/derived/baci_nexperia_nl_cn_flows.csv`
- `data/derived/baci_run_stats.csv`

All are under 3 KB and are committed. Raw downloads under `data/raw/baci/` stay gitignored.