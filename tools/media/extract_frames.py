#!/usr/bin/env python3
"""
Soft Culture — hero frame extractor.

Turns the hero banner video into an evenly-timed image sequence for the
scroll-scrubbed <canvas> on the home page.

Why this script exists instead of a one-line ffmpeg call:
  * The source is 4K/30fps but only ~6.4 s long, so it holds 193 native frames.
    The brief asks for ~250. We sample the timeline uniformly (so every scroll
    pixel maps to the same amount of time) and synthesise the in-between
    frames with motion-compensated (DIS optical-flow) interpolation rather than
    duplicating frames (stutter) or cross-fading (ghosting).
  * Hard cuts are detected; we never interpolate *across* a cut (that would
    morph one shot into the next) — those slots snap to the nearest real frame.
  * Every frame is decoded at full 4K and downsampled once (area filter for the
    working size, Lanczos for each tier), which keeps far more detail than
    letting the browser shrink a 4K bitmap on canvas at runtime.
  * Output is written as high-quality WebP tiers (sRGB, method 6) so desktop,
    retina and mobile each fetch an appropriate resolution. Optional lossless
    PNG masters at the source resolution can be written for archival/regrades.
  * A portrait tier (centre-cropped 9:16 straight from the 4K source) is
    written too: cover-fitting a 16:9 frame onto a phone would otherwise show
    ~25% of each frame, upscaled and soft.
  * Frames are streamed (only a couple of decoded frames live in memory).

Usage (from the project root):
    python scripts/extract_frames.py
    python scripts/extract_frames.py --count 250 --tiers 2560,1920,1280 --quality 90
    python scripts/extract_frames.py --interp nearest          # no synthesis
    python scripts/extract_frames.py --portrait 0              # skip the mobile portrait tier
    python scripts/extract_frames.py --masters                 # + 4K PNG masters (~4 GB)

Equivalent raw extraction with ffmpeg, if you have it installed:
    ffmpeg -i hero-banner/hero-banner.mp4 -vf "fps=250/6.433" -q:v 1 masters/%04d.jpg
(this script does not need ffmpeg; OpenCV decodes the H.264 stream itself).
"""

from __future__ import annotations

import argparse
import json
import math
import shutil
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2] / "apps" / "web"
DEFAULT_SRC = ROOT / "media-src" / "hero-banner" / "hero-banner.mp4"
DEFAULT_OUT = ROOT / "public" / "frames" / "hero"
DEFAULT_MASTERS = ROOT / "media-src" / "hero-banner" / "frames-master"


# --------------------------------------------------------------------------- #
# Pass 1 — probe + cut detection on tiny thumbnails
# --------------------------------------------------------------------------- #
def probe(path: Path) -> tuple[int, float, int, int, list[float]]:
    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        sys.exit(f"[x] Cannot open video: {path}")
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    prev, diffs, n = None, [], 0
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        small = cv2.resize(frame, (320, 180), interpolation=cv2.INTER_AREA).astype(np.float32)
        if prev is not None:
            diffs.append(float(np.mean(np.abs(small - prev))))
        prev, n = small, n + 1
    cap.release()
    if n < 2:
        sys.exit("[x] Video has fewer than 2 decodable frames.")
    return n, fps, w, h, diffs


def find_cuts(diffs: list[float], threshold: float) -> set[int]:
    """Indices i where a hard cut sits between source frame i-1 and i."""
    median = float(np.median(diffs)) or 1.0
    return {i + 1 for i, d in enumerate(diffs) if d > max(threshold, median * 4.0)}


# --------------------------------------------------------------------------- #
# Pass 2 — streamed decode
# --------------------------------------------------------------------------- #
class FrameStream:
    """Sequential reader that keeps only the frames still needed, downscaled
    once (INTER_AREA from the full 4K decode) to the working size."""

    def __init__(self, path: Path, size: tuple[int, int]):
        self.cap = cv2.VideoCapture(str(path))
        self.size = size
        self.cache: dict[int, np.ndarray] = {}
        self.next_idx = 0

    def get(self, idx: int) -> np.ndarray:
        while self.next_idx <= idx:
            ok, frame = self.cap.read()
            if not ok:
                raise RuntimeError(f"decode failed at frame {self.next_idx}")
            if (frame.shape[1], frame.shape[0]) != self.size:
                frame = cv2.resize(frame, self.size, interpolation=cv2.INTER_AREA)
            self.cache[self.next_idx] = frame
            self.next_idx += 1
        # keep one frame behind: consecutive outputs often share the same `lo`
        for k in [k for k in self.cache if k < idx - 1]:
            del self.cache[k]
        return self.cache[idx]

    def close(self) -> None:
        self.cap.release()


# --------------------------------------------------------------------------- #
# Motion-compensated interpolation
# --------------------------------------------------------------------------- #
_DIS = None


def _dis():
    global _DIS
    if _DIS is None:
        _DIS = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    return _DIS


def interpolate_flow(a: np.ndarray, b: np.ndarray, t: float, flow_scale: float) -> np.ndarray:
    """Synthesise the frame at fraction t (0..1) between a and b.

    Flow is estimated at reduced resolution (fast, and more robust on liquids)
    then upsampled; both neighbours are backward-warped toward t and blended
    with weights favouring the temporally closer frame.
    """
    h, w = a.shape[:2]
    sw, sh = max(64, int(w * flow_scale)), max(36, int(h * flow_scale))
    ga = cv2.cvtColor(cv2.resize(a, (sw, sh), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
    gb = cv2.cvtColor(cv2.resize(b, (sw, sh), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)

    dis = _dis()
    f_ab = dis.calc(ga, gb, None)  # a -> b
    f_ba = dis.calc(gb, ga, None)  # b -> a

    sx, sy = w / sw, h / sh
    f_ab = cv2.resize(f_ab, (w, h), interpolation=cv2.INTER_LINEAR)
    f_ba = cv2.resize(f_ba, (w, h), interpolation=cv2.INTER_LINEAR)
    f_ab[..., 0] *= sx
    f_ab[..., 1] *= sy
    f_ba[..., 0] *= sx
    f_ba[..., 1] *= sy

    gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    wa = cv2.remap(a, gx - t * f_ab[..., 0], gy - t * f_ab[..., 1],
                   cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT)
    wb = cv2.remap(b, gx - (1.0 - t) * f_ba[..., 0], gy - (1.0 - t) * f_ba[..., 1],
                   cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT)

    out = wa.astype(np.float32) * (1.0 - t) + wb.astype(np.float32) * t
    return np.clip(out, 0, 255).astype(np.uint8)


def interpolate_blend(a: np.ndarray, b: np.ndarray, t: float) -> np.ndarray:
    return cv2.addWeighted(a, 1.0 - t, b, t, 0.0)


# --------------------------------------------------------------------------- #
# Writing
# --------------------------------------------------------------------------- #
def resize_lanczos(img: Image.Image, width: int) -> Image.Image:
    if img.width <= width:
        return img
    height = round(img.height * width / img.width)
    return img.resize((width, height), Image.Resampling.LANCZOS)


def portrait_crop(img: Image.Image, width: int, ratio: float = 9 / 16) -> Image.Image:
    """Centre-crop a portrait window from the full-resolution frame, then Lanczos."""
    cw = round(img.height * ratio)
    left = (img.width - cw) // 2
    crop = img.crop((left, 0, left + cw, img.height))
    return resize_lanczos(crop, width)


def write_frame(idx: int, bgr: np.ndarray, tiers: list[int], out: Path, quality: int,
                masters: Path | None, portrait: int, portrait_quality: int) -> None:
    rgb = Image.fromarray(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB))
    name = f"{idx + 1:04d}"
    for width in tiers:
        resize_lanczos(rgb, width).save(out / str(width) / f"{name}.webp", "WEBP",
                                        quality=quality, method=6)
    if portrait:
        portrait_crop(rgb, portrait).save(out / f"p{portrait}" / f"{name}.webp", "WEBP",
                                          quality=portrait_quality, method=6)
    if masters is not None:
        rgb.save(masters / f"{name}.png", "PNG", compress_level=3)


# --------------------------------------------------------------------------- #
def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--src", type=Path, default=DEFAULT_SRC, help="source film (default: %(default)s)")
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT, help="output folder (default: %(default)s)")
    ap.add_argument("--count", type=int, default=250, help="number of output frames (default 250)")
    ap.add_argument("--tiers", type=str, default="2560,1920,1280",
                    help="comma-separated output widths in px; 'native' = source width")
    ap.add_argument("--quality", type=int, default=90, help="WebP quality 1-100 (default 90)")
    ap.add_argument("--interp", choices=["flow", "blend", "nearest"], default="flow")
    ap.add_argument("--snap", type=float, default=0.12,
                    help="use the real frame when within this fraction of it (default 0.12)")
    ap.add_argument("--flow-scale", type=float, default=0.25,
                    help="resolution factor for optical-flow estimation (default 0.25)")
    ap.add_argument("--cut-threshold", type=float, default=30.0)
    ap.add_argument("--portrait", type=int, default=1080,
                    help="width of the 9:16 portrait tier for phones (0 = skip, default 1080)")
    ap.add_argument("--portrait-quality", type=int, default=86)
    ap.add_argument("--masters", action="store_true", help="also write lossless PNG masters at source res")
    ap.add_argument("--workers", type=int, default=6)
    args = ap.parse_args()

    t0 = time.time()
    print(f"[i] Probing {args.src.name} …")
    n_src, fps, src_w, src_h, diffs = probe(args.src)
    cuts = find_cuts(diffs, args.cut_threshold)
    print(f"[i] {n_src} frames @ {fps:.2f} fps, {src_w}x{src_h} ({n_src / fps:.2f}s)")
    print(f"[i] Hard cuts before source frames: {sorted(cuts) or 'none'}")

    tiers = sorted({src_w if t.strip() == "native" else min(int(t), src_w)
                    for t in args.tiers.split(",")}, reverse=True)
    # Work at native resolution so every tier (and the portrait crop) is a single
    # high-quality resample from the 4K decode.
    work_size = (src_w, src_h)

    if args.out.exists():
        shutil.rmtree(args.out)
    for w in tiers:
        (args.out / str(w)).mkdir(parents=True, exist_ok=True)
    if args.portrait:
        (args.out / f"p{args.portrait}").mkdir(parents=True, exist_ok=True)
    masters = None
    if args.masters:
        masters = DEFAULT_MASTERS
        if masters.exists():
            shutil.rmtree(masters)
        masters.mkdir(parents=True)

    n_out = args.count
    stats = {"native": 0, "interpolated": 0, "cut_snapped": 0}
    stream = FrameStream(args.src, work_size)

    def build(i: int) -> np.ndarray:
        pos = i * (n_src - 1) / (n_out - 1) if n_out > 1 else 0.0
        lo = int(math.floor(pos))
        hi = min(lo + 1, n_src - 1)
        frac = pos - lo
        a = stream.get(lo)
        if lo == hi or args.interp == "nearest" or frac <= args.snap or frac >= 1 - args.snap:
            stats["native"] += 1
            return a if frac < 0.5 else stream.get(hi)
        b = stream.get(hi)
        if hi in cuts:  # never morph one shot into the next
            stats["cut_snapped"] += 1
            return a if frac < 0.5 else b
        stats["interpolated"] += 1
        if args.interp == "blend":
            return interpolate_blend(a, b, frac)
        return interpolate_flow(a, b, frac, args.flow_scale)

    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        pending = []
        for i in range(n_out):
            img = build(i).copy()
            pending.append(pool.submit(write_frame, i, img, tiers, args.out, args.quality, masters,
                                       args.portrait, args.portrait_quality))
            # keep memory bounded: don't let encodes pile up
            if len(pending) > args.workers * 2:
                pending.pop(0).result()
            if (i + 1) % 25 == 0:
                print(f"    {i + 1}/{n_out}")
        for f in pending:
            f.result()
    stream.close()

    sample = Image.open(args.out / str(tiers[0]) / "0001.webp")
    manifest = {
        "count": n_out,
        "tiers": tiers,
        "width": sample.width,
        "height": sample.height,
        "pattern": "/frames/hero/{tier}/{index}.webp",
        "pad": 4,
        "source": {"file": args.src.name, "frames": n_src, "fps": fps,
                   "width": src_w, "height": src_h, "cuts": sorted(cuts)},
        "portrait": None,
        "interp": args.interp,
        "quality": args.quality,
    }
    if args.portrait:
        ps = Image.open(args.out / f"p{args.portrait}" / "0001.webp")
        manifest["portrait"] = {"dir": f"p{args.portrait}", "width": ps.width, "height": ps.height}
    (args.out / "manifest.json").write_text(json.dumps(manifest, indent=2))

    print(f"[✓] {n_out} frames → {args.out.relative_to(ROOT)}  "
          f"(native {stats['native']}, interpolated {stats['interpolated']}, "
          f"cut-snapped {stats['cut_snapped']})")
    dirs = [str(w) for w in tiers] + ([f"p{args.portrait}"] if args.portrait else [])
    for d in dirs:
        size = sum(p.stat().st_size for p in (args.out / d).glob("*.webp"))
        print(f"    {d}: {size / 1e6:.1f} MB total, avg {size / n_out / 1e3:.0f} KB/frame")
    print(f"[✓] Done in {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
