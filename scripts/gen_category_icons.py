#!/usr/bin/env python3
# EmBeeMap category icons: dock tabs, drawer tabs, texture-filter buttons.
# Same flat light-on-dark language as scripts/gen_tool_icons.py (64px PNG,
# transparent background) so all chrome memorizes as one family.
# Repro: Pillow 12.0.0 — `python3 scripts/gen_category_icons.py`
# Output: src/assets/categories/*.png (+ categories-preview.png contact sheet).
from PIL import Image, ImageDraw

SIZE = 64
OUT = "src/assets/categories"
LIGHT = (232, 237, 242, 255)   # glyph body
DIM = (139, 149, 163, 255)      # shade / secondary lines

def canvas():
    return Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))

def layers():
    img = canvas(); d = ImageDraw.Draw(img)
    # three stacked plates, top one bright
    for i, c in enumerate((DIM, DIM, LIGHT)):
        y = 14 + i * 13
        d.polygon([(32, y), (52, y + 8), (32, y + 16), (12, y + 8)], outline=c)
    return img

def brick():
    img = canvas(); d = ImageDraw.Draw(img)
    # single brick with mortar seams (the place tab: stackable stuff)
    d.rectangle([10, 22, 54, 44], outline=LIGHT, width=4)
    d.line([(26, 22), (26, 44)], fill=LIGHT, width=3)
    d.line([(42, 22), (42, 44)], fill=LIGHT, width=3)
    return img

def inspector():
    img = canvas(); d = ImageDraw.Draw(img)
    # magnifier
    d.ellipse([14, 14, 42, 42], outline=LIGHT, width=5)
    d.line([(36, 36), (52, 52)], fill=LIGHT, width=7)
    return img

def textures():
    img = canvas(); d = ImageDraw.Draw(img)
    # 2x2 checker swatch
    d.rectangle([12, 12, 32, 32], fill=LIGHT)
    d.rectangle([32, 32, 52, 52], fill=LIGHT)
    d.rectangle([32, 12, 52, 32], outline=DIM, width=4)
    d.rectangle([12, 32, 32, 52], outline=DIM, width=4)
    return img

def pack():
    img = canvas(); d = ImageDraw.Draw(img)
    # sealed parcel: box + tape cross
    d.rectangle([12, 18, 52, 50], outline=LIGHT, width=4)
    d.line([(32, 18), (32, 50)], fill=DIM, width=4)
    d.line([(12, 30), (52, 30)], fill=DIM, width=4)
    return img

def graph():
    img = canvas(); d = ImageDraw.Draw(img)
    # three nodes, linked
    d.line([(14, 46), (32, 24), (50, 40)], fill=DIM, width=4)
    d.line([(32, 24), (32, 52)], fill=DIM, width=4)
    for x, y in ((14, 46), (32, 24), (50, 40), (32, 52)):
        d.ellipse([x - 7, y - 7, x + 7, y + 7], fill=LIGHT)
    return img

def console():
    img = canvas(); d = ImageDraw.Draw(img)
    # terminal screen + prompt
    d.rectangle([10, 14, 54, 50], outline=LIGHT, width=4)
    d.line([(18, 30), (28, 38), (18, 46)], fill=LIGHT, width=4, joint="curve")
    d.line([(32, 42), (46, 42)], fill=DIM, width=4)
    return img

def checklist():
    img = canvas(); d = ImageDraw.Draw(img)
    # board + two ticks
    d.rectangle([18, 8, 54, 56], outline=LIGHT, width=4)
    d.line([(8, 22), (16, 30), (26, 14)], fill=LIGHT, width=5, joint="curve")
    d.line([(8, 42), (16, 50), (26, 34)], fill=DIM, width=5, joint="curve")
    return img

def allgrid():
    img = canvas(); d = ImageDraw.Draw(img)
    # 3x3 dot grid (no filter)
    for x in (16, 32, 48):
        for y in (16, 32, 48):
            d.ellipse([x - 4, y - 4, x + 4, y + 4], fill=LIGHT if (x, y) != (32, 32) else DIM)
    return img

def starter():
    img = canvas(); d = ImageDraw.Draw(img)
    # sprout: stem + two leaves
    d.line([(32, 54), (32, 28)], fill=LIGHT, width=5)
    d.polygon([(32, 36), (16, 30), (18, 44)], fill=LIGHT)
    d.polygon([(32, 28), (48, 22), (46, 36)], fill=DIM)
    return img

def used():
    img = canvas(); d = ImageDraw.Draw(img)
    # paintbrush, diagonal
    d.line([(16, 48), (38, 26)], fill=LIGHT, width=6)
    d.polygon([(38, 26), (52, 12), (52, 28), (44, 34)], fill=DIM)
    return img

def missing():
    img = canvas(); d = ImageDraw.Draw(img)
    # warning triangle + bang
    d.polygon([(32, 10), (56, 50), (8, 50)], outline=LIGHT)
    d.line([(32, 24), (32, 36)], fill=LIGHT, width=5)
    d.point((32, 44), fill=LIGHT)
    return img

def tool():
    img = canvas(); d = ImageDraw.Draw(img)
    # wrench: jaw + diagonal handle
    d.arc([30, 8, 58, 36], start=300, end=240, fill=LIGHT, width=6)
    d.line([(34, 30), (14, 50)], fill=LIGHT, width=7)
    return img

ICONS = {
    "layers": layers, "place": brick, "inspector": inspector, "textures": textures,
    "pack": pack, "graph": graph, "console": console, "checklist": checklist,
    "all": allgrid, "starter": starter, "used": used, "missing": missing, "tool": tool,
}

if __name__ == "__main__":
    import os
    os.makedirs(OUT, exist_ok=True)
    made = []
    for name, fn in ICONS.items():
        path = os.path.join(OUT, name + ".png")
        fn().save(path)
        made.append(path)
    sheet = Image.new("RGBA", (SIZE * len(made), SIZE), (20, 24, 30, 255))
    for i, name in enumerate(ICONS):
        sheet.paste(ICONS[name](), (i * SIZE, 0), ICONS[name]())
    sheet.save(os.path.join(OUT, "categories-preview.png"))
    print("wrote:", " ".join(made))
