#!/usr/bin/env python3
# EmBeeMap "Scen. config" tab icon: beamed eighth-notes (round-end music).
# Flat light-on-dark glyph, 64x64 PNG with transparent background, same palette
# as scripts/gen_tool_icons.py and src/assets/categories/*.png.
# Repro: Pillow 12.0.0 — `python3 scripts/gen_scenario_icon.py`
# Output: src/assets/categories/scenario.png (original CC0 work, no bundling
# concerns). The repo-wide categories-preview.png contact sheet predates this
# icon and is already stale, so it is intentionally left untouched.
from PIL import Image, ImageDraw

SIZE = 64
OUT = "src/assets/categories/scenario.png"
LIGHT = (232, 237, 242, 255)   # glyph body
DIM = (139, 149, 163, 255)      # beam accent


def scenario():
    img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # two filled heads (readable at 15px) + stems + one slanted beam
    d.ellipse([13, 42, 28, 55], fill=LIGHT)      # low head
    d.ellipse([36, 38, 51, 51], fill=LIGHT)      # high head
    d.rectangle([24, 14, 29, 46], fill=LIGHT)    # low stem
    d.rectangle([46, 10, 51, 42], fill=LIGHT)    # high stem
    d.polygon([(24, 12), (51, 8), (51, 17), (24, 21)], fill=DIM)  # beam
    return img


if __name__ == "__main__":
    scenario().save(OUT)
    print("wrote:", OUT)
