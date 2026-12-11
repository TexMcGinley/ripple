"""Fetch the OECD ICIO 2026 edition, regular ("SML") block 2020-2024.

The OECD file server (webfs-sti.oecd.org, behind Cloudflare) answers HEAD
requests from scripts but refused scripted GET requests on 2026-12-05 (HTTP
403). This script therefore:

1. records the zip's size, MD5 and Last-Modified headers as seen in one
   successful HEAD request (2026-12-05 16:44:50 GMT; later HEADs got a
   Cloudflare challenge page instead);
2. uses data/raw/icio/2024_SML.csv if it is already there (browser route), or
   extracts it from data/raw/icio/2020-2024_SML.zip if the zip is there;
3. otherwise tries a curl download, and on failure prints the manual steps.

Writes data/derived/icio/icio_download_stats.csv. Stdlib plus the curl CLI.

Usage:  python pipeline/icio/icio_download.py
"""

from __future__ import annotations

import csv
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "raw" / "icio"
DERIVED = ROOT / "data" / "derived" / "icio"

ZIP_URL = "https://webfs-sti.oecd.org/files/STI-PIE/ICIO/2026/2020-2024_SML.zip"
README_URL = "https://webfs-sti.oecd.org/files/STI-PIE/ICIO/2026/ReadMe_ICIO_small.xlsx"
TARGET = "2024_SML.csv"
# Headers from the HEAD request that succeeded, 2026-12-05 16:44:50 GMT.
OBSERVED = {
    "content-length": "144160549",
    "content-md5": "LcBHomvSuI+sFXhWYv6CVw==",
    "last-modified": "Tue, 27 Oct 2026 17:53:32 GMT",
}


def extract_from_zip(zpath: Path) -> None:
    with zipfile.ZipFile(zpath) as zf:
        for m in zf.infolist():
            out = RAW / Path(m.filename).name
            if not out.exists() or out.stat().st_size != m.file_size:
                with zf.open(m) as src, out.open("wb") as dst:
                    shutil.copyfileobj(src, dst, length=1 << 20)
            print(f"extracted {out.name} ({m.file_size:,} bytes)")


def main() -> None:
    RAW.mkdir(parents=True, exist_ok=True)
    DERIVED.mkdir(parents=True, exist_ok=True)
    h = OBSERVED
    zpath = RAW / "2020-2024_SML.zip"
    route = "already extracted (browser download)"
    if not (RAW / TARGET).exists():
        if not zpath.exists():
            res = subprocess.run(["curl", "-sSfL", "-o", str(zpath), ZIP_URL])
            if res.returncode != 0:
                zpath.unlink(missing_ok=True)
                sys.exit(
                    "Scripted download refused. Open this URL in a browser:\n"
                    f"  {ZIP_URL}\n"
                    f"and save the zip (or its extracted CSVs) into {RAW}, "
                    "then rerun this script."
                )
            route = "curl"
        else:
            route = "zip present"
        extract_from_zip(zpath)

    rows = [
        {"item": "server zip size (Content-Length)", "value": h.get("content-length", "not found")},
        {"item": "server zip Content-MD5 (base64)", "value": h.get("content-md5", "not found")},
        {"item": "server zip Last-Modified", "value": h.get("last-modified", "not found")},
        {"item": "zip url", "value": ZIP_URL},
        {"item": "readme url", "value": README_URL},
        {"item": "route used", "value": route},
        {"item": "zip present locally", "value": zpath.exists()},
    ]
    for f in sorted(RAW.glob("20*_SML.csv")):
        rows.append({"item": f"extracted {f.name} bytes", "value": f.stat().st_size})
    with (DERIVED / "icio_download_stats.csv").open("w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=["item", "value"])
        w.writeheader()
        w.writerows(rows)
    for r in rows:
        print(f"{r['item']}: {r['value']}")


if __name__ == "__main__":
    main()
