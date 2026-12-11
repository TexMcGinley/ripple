"""Download and extract the CEPII BACI HS22 archive.

Runs from any working directory: all paths are resolved relative to the repo
root (the parent of this file's directory).

Usage:
    python pipeline/baci_download.py
"""

from __future__ import annotations

import urllib.request
import zipfile
from pathlib import Path

BACI_RELEASE = "V202601"
BACI_HS_REVISION = "HS22"
BACI_URL = (
    "https://www.cepii.fr/DATA_DOWNLOAD/baci/data/"
    f"BACI_{BACI_HS_REVISION}_{BACI_RELEASE}.zip"
)

REPO_ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = REPO_ROOT / "data" / "raw" / "baci"
ZIP_PATH = RAW_DIR / f"BACI_{BACI_HS_REVISION}_{BACI_RELEASE}.zip"
EXTRACT_DIR = RAW_DIR / f"BACI_{BACI_HS_REVISION}_{BACI_RELEASE}"


def download(url: str, dest: Path) -> None:
    if dest.exists():
        print(f"already downloaded: {dest} ({dest.stat().st_size:,} bytes)")
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    print(f"downloading {url}")
    request = urllib.request.Request(url, headers={"User-Agent": "ripple-data-check/1.0"})
    with urllib.request.urlopen(request, timeout=600) as response:
        with dest.open("wb") as handle:
            while chunk := response.read(1024 * 1024):
                handle.write(chunk)
    print(f"downloaded: {dest} ({dest.stat().st_size:,} bytes)")


def extract(zip_path: Path, dest_dir: Path) -> None:
    if dest_dir.exists() and any(dest_dir.iterdir()):
        print(f"already extracted: {dest_dir}")
        return
    dest_dir.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path) as archive:
        archive.extractall(dest_dir)
    print(f"extracted to: {dest_dir}")


def main() -> None:
    download(BACI_URL, ZIP_PATH)
    extract(ZIP_PATH, EXTRACT_DIR)
    print("BACI archive member sizes:")
    with zipfile.ZipFile(ZIP_PATH) as archive:
        for info in archive.infolist():
            print(f"  {info.filename}: {info.file_size:,} bytes")


if __name__ == "__main__":
    main()