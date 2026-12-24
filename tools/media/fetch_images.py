#!/usr/bin/env python3
"""
Fetch the home page photography (Unsplash License — free for commercial use,
no attribution required; credits are still written to public/images/CREDITS.md).

Images are stored once as high-quality JPEG masters; next/image generates
AVIF/WebP variants per device at request time, so we never ship oversized files.

    python scripts/fetch_images.py            # skip files that already exist
    python scripts/fetch_images.py --force    # re-download everything

Swap any entry below for the brand's own photography later — the filenames
are what the components reference.
"""

from __future__ import annotations

import argparse
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / "apps" / "web"
OUT = ROOT / "public" / "images"

# filename, unsplash asset id, width to fetch, description
IMAGES: list[tuple[str, str, int, str]] = [
    # Editorial pour stories (full-bleed / tall cards)
    ("pour-espresso.jpg", "photo-1776548736734-0654a4d8b7ec", 2200, "Espresso pouring from a portafilter"),
    ("pour-cream.jpg", "photo-1592663527359-cf6642f54cff", 2200, "Cream poured into iced coffee"),
    ("pour-matcha.jpg", "photo-1631308491952-040f80133535", 2200, "Matcha poured over ice"),
    ("pour-affogato.jpg", "photo-1594631661960-34762327295a", 2200, "Espresso poured over ice cream"),
    # Press section
    ("press-tamp.jpg", "photo-1777600714846-2c5e9048df9d", 2400, "Barista tamping coffee into a portafilter"),
    ("beans-texture.jpg", "photo-1675306408031-a9aad9f23308", 2000, "Roasted coffee beans"),
    # Products
    ("product-house-blend.jpg", "photo-1695245503558-5cdb37f49092", 1400, "Kraft coffee bag"),
    ("product-single-origin.jpg", "photo-1562051036-e0eea191d42f", 1400, "Coffee beans in an open bag"),
    ("product-spanish-latte.jpg", "photo-1461023058943-07fcbe16d735", 1400, "Iced latte swirl"),
    ("product-cold-brew.jpg", "photo-1561641377-f7456d23aa9b", 1400, "Cold brew over ice"),
    ("product-matcha.jpg", "photo-1749280447307-31a68eb38673", 1400, "Iced matcha latte"),
    ("product-hibiscus.jpg", "photo-1760754726576-cd27f9857eaf", 1400, "Pink spritz mocktail"),
    ("product-energizer.jpg", "photo-1621330716555-5cad596c4562", 1400, "Sparkling citrus drink"),
    ("product-affogato.jpg", "photo-1638543284847-3a6bed3e1689", 1400, "Espresso poured over soft serve"),
]


def fetch(item: tuple[str, str, int, str], force: bool) -> str:
    name, asset, width, _ = item
    dest = OUT / name
    if dest.exists() and not force:
        return f"  = {name} (exists)"
    url = f"https://images.unsplash.com/{asset}?w={width}&q=88&fm=jpg&fit=max"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (image-fetch)"})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = r.read()
    if not data.startswith(b"\xff\xd8"):
        raise RuntimeError(f"{name}: response is not a JPEG")
    dest.write_bytes(data)
    return f"  ✓ {name} ({len(data) / 1e3:.0f} KB)"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(6) as pool:
        for line in pool.map(lambda it: fetch(it, args.force), IMAGES):
            print(line)
    credits = ["# Photography credits", "",
               "All images: Unsplash License (https://unsplash.com/license).", ""]
    credits += [f"- `{n}` — {d} — https://images.unsplash.com/{a}" for n, a, _, d in IMAGES]
    (OUT / "CREDITS.md").write_text("\n".join(credits) + "\n", encoding="utf-8")
    print(f"[✓] {len(IMAGES)} images in {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    sys.exit(main())
