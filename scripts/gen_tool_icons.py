#!/usr/bin/env python3
# EmBeeMap tool-rail icons (Phase C of the RTS-view plan).
# Flat light-on-dark glyphs, 64x64 PNG with transparent background.
# Repro: Pillow 12.0.0 — `python3 scripts/gen_tool_icons.py`
# Output: src/assets/tools/*.png (+ tools-preview.png contact sheet, not imported).
from PIL import Image, ImageDraw

SIZE = 64
OUT = "src/assets/tools"
LIGHT = (232, 237, 242, 255)   # glyph body
DIM = (139, 149, 163, 255)      # shade / secondary lines

def canvas():
    return Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))

def select():
    img = canvas()
    d = ImageDraw.Draw(img)
    # classic arrow cursor
    d.polygon([(20, 8), (20, 48), (28, 40), (33, 50), (38, 47), (33, 37), (42, 37)], fill=LIGHT)
    return img

def box():
    img = canvas()
    d = ImageDraw.Draw(img)
    f = [(14, 26), (38, 26), (38, 50), (14, 50)]          # front square
    b = [(26, 14), (50, 14), (50, 38), (26, 38)]          # back square
    d.line(f + [f[0]], fill=LIGHT, width=4, joint="curve")
    d.line(b + [b[0]], fill=DIM, width=3, joint="curve")
    for p, q in zip(f, b):
        d.line([p, q], fill=LIGHT, width=3)
    return img

def face():
    img = canvas()
    d = ImageDraw.Draw(img)
    d.polygon([(14, 14), (50, 14), (50, 50), (14, 50)], fill=LIGHT)   # filled quad
    d.polygon([(50, 14), (50, 50), (14, 50)], fill=DIM)               # shaded corner
    d.line([(14, 14), (50, 14), (50, 50), (14, 50), (14, 14)], fill=LIGHT, width=3, joint="curve")
    return img

def move():
    img = canvas()
    d = ImageDraw.Draw(img)
    # four-headed arrow: cross shafts + arrowheads
    d.line([(32, 12), (32, 52)], fill=LIGHT, width=5)
    d.line([(12, 32), (52, 32)], fill=LIGHT, width=5)
    d.polygon([(32, 6), (24, 18), (40, 18)], fill=LIGHT)    # up
    d.polygon([(32, 58), (24, 46), (40, 46)], fill=LIGHT)   # down
    d.polygon([(6, 32), (18, 24), (18, 40)], fill=LIGHT)    # left
    d.polygon([(58, 32), (46, 24), (46, 40)], fill=LIGHT)   # right
    return img

def undo():
    img = canvas()
    d = ImageDraw.Draw(img)
    d.line([(22, 32), (46, 32)], fill=LIGHT, width=6)
    d.polygon([(20, 32), (34, 20), (34, 44)], fill=LIGHT)   # head, pointing left
    return img

def redo():
    img = canvas()
    d = ImageDraw.Draw(img)
    d.line([(18, 32), (42, 32)], fill=LIGHT, width=6)
    d.polygon([(44, 32), (30, 20), (30, 44)], fill=LIGHT)   # head, pointing right
    return img

def play():
    img = canvas()
    d = ImageDraw.Draw(img)
    d.polygon([(24, 12), (24, 52), (48, 32)], fill=LIGHT)
    return img

def stop():
    img = canvas()
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([18, 18, 46, 46], radius=4, fill=LIGHT)
    return img

def environment():
    img = canvas()
    d = ImageDraw.Draw(img)
    # sun + rays over two hills
    d.ellipse([34, 8, 52, 26], fill=LIGHT)
    for a, b in [((43, 2), (43, 6)), ((43, 28), (43, 32)), ((28, 17), (32, 17)), ((54, 17), (58, 17))]:
        d.line([a, b], fill=LIGHT, width=3)
    d.pieslice([6, 34, 38, 58], 180, 360, fill=DIM)
    d.pieslice([26, 30, 58, 58], 180, 360, fill=LIGHT)
    d.rectangle([6, 48, 58, 58], fill=DIM)
    return img

def place():
    img = canvas()
    d = ImageDraw.Draw(img)
    # downward arrow into a tray: drop the armed entry
    d.polygon([(32, 8), (22, 26), (28, 26), (28, 40), (36, 40), (36, 26), (42, 26)], fill=LIGHT)
    d.line([(14, 46), (50, 46)], fill=LIGHT, width=5)
    d.line([(14, 46), (14, 54), (50, 54), (50, 46)], fill=DIM, width=3, joint="curve")
    return img

def copy():
    img = canvas()
    d = ImageDraw.Draw(img)
    # two overlapping squares: stamp a clone
    d.line([(12, 22), (12, 52), (42, 52), (42, 22)], fill=DIM, width=4, joint="curve")
    d.line([(22, 12), (52, 12), (52, 42), (22, 42), (22, 12)], fill=LIGHT, width=4, joint="curve")
    return img

ICONS = {"select": select, "move": move, "copy": copy, "place": place, "box": box, "face": face, "play": play, "stop": stop, "environment": environment, "undo": undo, "redo": redo}

if __name__ == "__main__":
    import os
    os.makedirs(OUT, exist_ok=True)
    made = []
    for name, fn in ICONS.items():
        path = os.path.join(OUT, name + ".png")
        fn().save(path)
        made.append(path)
    # contact sheet for review (not imported by the app)
    sheet = Image.new("RGBA", (SIZE * len(made), SIZE), (20, 24, 30, 255))
    for i, name in enumerate(ICONS):
        sheet.paste(ICONS[name](), (i * SIZE, 0), ICONS[name]())
    sheet.save(os.path.join(OUT, "tools-preview.png"))
    print("wrote:", " ".join(made))
