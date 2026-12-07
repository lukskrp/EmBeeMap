#!/usr/bin/env python3
"""Vendor a small curated set of ambientCG CC0 textures for EmBeeMap.

License basis (verified 2026-12-07, see CREDITS.md):
  https://ambientcg.com/license/ — "All ambientCG assets are provided under
  the Creative Commons CC0 1.0 Universal License ... You can copy, modify,
  distribute and perform the assets, even for commercial purposes ...
  You can include the raw files in your project, for example a video game."

Usage:
    python scripts/fetch_ambientcg.py [--force]

Downloads each manifest asset's 1K-JPG zip to the system temp dir (never
committed), extracts the diffuse/color map, checks power-of-two dimensions
and edge continuity (warns, never fails, on seams), downsamples to 512px
(LANCZOS), and writes:
    src/assets/textures/ambient/<name>.png   (editor preview)
    src/assets/textures/ambient/<name>.jpg   (engine pack bytes, quality 90)

Vendored files are the transform output; the transform log below (plus the
--force re-run) is the reproduce path. Record new-file SHA-256 sums in
CREDITS.md after vendoring.

Manifest: (assetId, display name, shortLink, out name)
"""
import hashlib
import os
import sys
import tempfile
import urllib.request
import zipfile

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) EmBeeMap/0.1 fetch"}

MANIFEST = [
    ("Rock030", "Rock 030 (grey cliff)", "https://ambientcg.com/a/Rock030", "rock_cliff"),
    ("Ground037", "Ground 037 (damp forest earth)", "https://ambientcg.com/a/Ground037", "forest_ground"),
    ("Metal032", "Metal 032 (smooth grey metal)", "https://ambientcg.com/a/Metal032", "metal_plate"),
    ("Concrete034", "Concrete 034 (smooth light plaster)", "https://ambientcg.com/a/Concrete034", "concrete_wall"),
    ("PavingStones128", "Paving Stones 128 (varied blocks)", "https://ambientcg.com/a/PavingStones128", "paving_plaza"),
    ("WoodFloor051", "Wood Floor 051 (clean parquet)", "https://ambientcg.com/a/WoodFloor051", "wood_parquet"),
]

OUT = os.path.join("src", "assets", "textures", "ambient")
SIZE = 512


def is_pow2(n):
    return n > 0 and (n & (n - 1)) == 0


def main():
    from PIL import Image

    force = "--force" in sys.argv
    os.makedirs(OUT, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix="embee-ambient-")
    print("temp dir:", tmp)
    for asset_id, display, link, out_name in MANIFEST:
        png = os.path.join(OUT, out_name + ".png")
        jpg = os.path.join(OUT, out_name + ".jpg")
        if os.path.exists(png) and os.path.exists(jpg) and not force:
            print("exists, skipping:", out_name)
            continue
        url = "https://ambientcg.com/get?file=%s_1K-JPG.zip" % asset_id
        zp = os.path.join(tmp, asset_id + ".zip")
        print("GET", url)
        req = urllib.request.Request(url, headers=UA)
        with urllib.request.urlopen(req, timeout=120) as r, open(zp, "wb") as f:
            data = r.read()
            f.write(data)
        print("  %d bytes sha256=%s" % (len(data), hashlib.sha256(data).hexdigest()))
        z = zipfile.ZipFile(zp)
        names = z.namelist()
        color = [n for n in names if n.lower().endswith((".jpg", ".jpeg")) and ("color" in n.lower() or "diffuse" in n.lower() or "albedo" in n.lower())]
        if not color:
            sys.exit("no diffuse/color map in %s: %s" % (asset_id, names[:8]))
        # Prefer the plain color map at 1K; fall back to any color/diffuse.
        color.sort(key=lambda n: (0 if "_1K_" in n else 1, len(n)))
        raw = z.read(color[0])
        print("  using", color[0], "(%d bytes)" % len(raw))
        with open(os.path.join(tmp, "src.jpg"), "wb") as f:
            f.write(raw)
        img = Image.open(os.path.join(tmp, "src.jpg")).convert("RGB")
        w, h = img.size
        print("  source size: %dx%d" % (w, h))
        if not (is_pow2(w) and is_pow2(h)):
            print("  WARNING: non-power-of-two source (resized to %d anyway)" % SIZE)
        if w != h:
            # Center-crop to square so texel aspect is preserved, then downsample.
            side = min(w, h)
            left, upper = (w - side) // 2, (h - side) // 2
            img = img.crop((left, upper, left + side, upper + side))
            w, h = img.size
            print("  center-cropped to %dx%d to preserve aspect" % (w, h))
        # Edge-continuity score: mean abs diff of opposite borders (0 = seamless).
        px = img.load()
        step = max(1, w // 256)
        diff = 0
        n = 0
        for i in range(0, w, step):
            for ch in range(3):
                diff += abs(px[i, 0][ch] - px[i, h - 1][ch])
                diff += abs(px[0, i % h][ch] - px[w - 1, i % h][ch])
                n += 2
        score = diff / max(n, 1) / 3
        print("  edge-continuity score: %.2f %s" % (score, "(OK: tiles cleanly)" if score < 8 else "(WARN: visible seam risk)"))
        out = img.resize((SIZE, SIZE), Image.LANCZOS)
        out.save(png, optimize=True)
        out.save(jpg, "JPEG", quality=90)
        print("  wrote", png, jpg)


if __name__ == "__main__":
    main()
