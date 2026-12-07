#!/usr/bin/env python3
# EmBeeMap starter texture pack (friction-batch item 6).
# CC0 procedural placeholders so painting works with zero asset scans.
# Repro: Pillow 12.0.0 — `python3 scripts/gen_starter_textures.py`
# Output: src/assets/textures/starter/*.png (256x256, committed, editor previews)
# plus *.jpg siblings (engine-safe pack format — JKA resolves shader -> .tga/.jpg,
# never .png, so the packer ships the .jpg bytes under .jpg names).
import os
import random

SIZE = 256
OUT = os.path.join("src", "assets", "textures", "starter")

def canvas(base):
    from PIL import Image
    return Image.new("RGB", (SIZE, SIZE), base)

def wrapped_points(rnd, n):
    """Points drawn with ±SIZE offsets so the texture tiles seamlessly."""
    for _ in range(n):
        x, y = rnd.randrange(SIZE), rnd.randrange(SIZE)
        for dx in (-SIZE, 0, SIZE):
            for dy in (-SIZE, 0, SIZE):
                yield x + dx, y + dy

def speckle(img, rnd, colors, n, smin=1, smax=3, alpha=255):
    from PIL import ImageDraw
    d = ImageDraw.Draw(img, "RGBA" if alpha < 255 else "RGB")
    for x, y in wrapped_points(rnd, n):
        c = rnd.choice(colors)
        s = rnd.randint(smin, smax)
        fill = c + (alpha,) if alpha < 255 else c
        d.rectangle([x, y, x + s, y + s], fill=fill)
    return img

def blotches(img, rnd, colors, n, rmin=8, rmax=28):
    from PIL import ImageDraw
    d = ImageDraw.Draw(img)
    for x, y in wrapped_points(rnd, n):
        r = rnd.randint(rmin, rmax)
        d.ellipse([x - r, y - r, x + r, y + r], fill=rnd.choice(colors))
    # re-speckle over the top for grain
    return speckle(img, rnd, colors, n * 40, 1, 2)

def grass(rnd):
    return speckle(canvas("#4d7c3a"), rnd, ["#3c6230", "#5f9147", "#446f35"], 5200)

def leaf(rnd):
    img = speckle(canvas("#2f5b28"), rnd, ["#274d22", "#3d7034"], 2600, 2, 5)
    return speckle(img, rnd, ["#548c46"], 700, 1, 3)

def dirt(rnd):
    img = speckle(canvas("#6b4e2e"), rnd, ["#5a3f24", "#7d5c38"], 4200)
    return speckle(img, rnd, ["#8a8a8a"], 260, 1, 3)

def sand(rnd):
    return speckle(canvas("#cbb37e"), rnd, ["#bfa36e", "#dcc78e"], 6000, 1, 2)

def sand_wet(rnd):
    return speckle(canvas("#a68e5f"), rnd, ["#96804f", "#b89c6a"], 6000, 1, 2)

def rock(rnd):
    img = blotches(canvas("#7a7d82"), rnd, ["#5f6267", "#8f9297"], 26, 10, 30)
    return speckle(img, rnd, ["#4c4f54"], 900, 1, 2)

def bark(rnd):
    from PIL import ImageDraw
    img = canvas("#4a3524")
    d = ImageDraw.Draw(img)
    for i in range(42):
        x = rnd.randrange(SIZE)
        w = rnd.randint(2, 6)
        shade = rnd.choice(["#3a2819", "#5a4230", "#33241a"])
        for dx in (-SIZE, 0, SIZE):
            d.rectangle([x + dx, -4, x + dx + w, SIZE + 4], fill=shade)
    return speckle(img, rnd, ["#2c1f15", "#6b4f36"], 1200, 1, 2)

def water(rnd):
    from PIL import ImageDraw
    img = canvas("#1e4d7a")
    d = ImageDraw.Draw(img)
    for _ in range(60):
        y = rnd.randrange(SIZE)
        h = rnd.randint(1, 3)
        shade = rnd.choice(["#2a5f8f", "#173d61", "#35709f"])
        for dy in (-SIZE, 0, SIZE):
            d.rectangle([-4, y + dy, SIZE + 4, y + dy + h], fill=shade)
    return speckle(img, rnd, ["#4a86b5"], 500, 1, 2)

def metal(rnd):
    from PIL import ImageDraw
    img = canvas("#6e7278")
    d = ImageDraw.Draw(img)
    step = SIZE // 2
    for x in (0, step, SIZE - 1):
        for dx in (-SIZE, 0, SIZE):
            d.line([x + dx, 0, x + dx, SIZE], fill="#4c5054", width=2)
    for y in (0, step, SIZE - 1):
        for dy in (-SIZE, 0, SIZE):
            d.line([0, y + dy, SIZE, y + dy], fill="#4c5054", width=2)
    for x in (16, 16 + step):
        for y in (16, 16 + step):
            d.ellipse([x - 3, y - 3, x + 3, y + 3], fill="#3c4044")
    return speckle(img, rnd, ["#7d8187", "#5f6369"], 1500, 1, 2)

def console(rnd):
    from PIL import ImageDraw
    img = canvas("#10151c")
    d = ImageDraw.Draw(img)
    screens = [((18, 20, 110, 90), "#1d5c38"), ((122, 20, 214, 90), "#8a6a1d"),
               ((18, 102, 110, 172), "#1d4d5c"), ((122, 102, 214, 172), "#3d1d5c")]
    for (x0, y0, x1, y1), col in screens:
        d.rectangle([x0, y0, x1, y1], fill="#05080c", outline="#3a3f47", width=2)
        for _ in range(14):
            bx = rnd.randint(x0 + 4, x1 - 14)
            by = rnd.randint(y0 + 4, y1 - 6)
            d.rectangle([bx, by, bx + rnd.randint(4, 12), by + 2], fill=col)
    for y in range(0, SIZE, 4):
        d.line([0, y, SIZE, y], fill="#000000")
    return img

def gold(rnd):
    from PIL import ImageDraw
    img = canvas("#c9973f")
    d = ImageDraw.Draw(img)
    step = SIZE // 2
    for x in (0, step, SIZE - 1):
        for dx in (-SIZE, 0, SIZE):
            d.line([x + dx, 0, x + dx, SIZE], fill="#8a6526", width=2)
    for y in (0, step, SIZE - 1):
        for dy in (-SIZE, 0, SIZE):
            d.line([0, y + dy, SIZE, y + dy], fill="#8a6526", width=2)
    for x in (16, 16 + step):
        for y in (16, 16 + step):
            d.ellipse([x - 3, y - 3, x + 3, y + 3], fill="#7a5620")
    return speckle(img, rnd, ["#e0b45c", "#a87c2e"], 1500, 1, 2)

def teal(rnd):
    from PIL import ImageDraw
    img = canvas("#0f6f6e")
    d = ImageDraw.Draw(img)
    # mirror sheen: bright horizontal bands with soft falloff
    for y in range(SIZE):
        for dy in (-SIZE, 0, SIZE):
            yy = y + dy
            if 0 <= yy < SIZE:
                glow = max(0, 40 - abs(yy - 70) // 2) + max(0, 26 - abs(yy - 180) // 3)
                if glow:
                    d.line([0, yy, SIZE, yy], fill=(min(255, 15 + glow * 4), min(255, 111 + glow * 3), min(255, 110 + glow * 3)))
    for x in range(0, SIZE, 4):
        d.line([x, 0, x, SIZE], fill="#0a4a49")
    return speckle(img, rnd, ["#12a09e", "#0a5554"], 500, 1, 2)

def snow(rnd):
    img = blotches(canvas("#dfe8f2"), rnd, ["#cfdcea", "#eef4fb"], 22, 12, 34)
    return speckle(img, rnd, ["#ffffff", "#b9c9dc"], 2200, 1, 2)

def mud(rnd):
    img = blotches(canvas("#4a3626"), rnd, ["#3a2a1e", "#5a4530"], 24, 10, 30)
    img = speckle(img, rnd, ["#2e2117", "#6b543a"], 2600, 1, 3)
    # shallow puddle sheen: sparse darker blue-grey flecks
    return speckle(img, rnd, ["#3d4448"], 180, 1, 3)

def stone(rnd):
    from PIL import ImageDraw
    img = canvas("#5f6266")
    d = ImageDraw.Draw(img)
    # staggered flagstone courses; wrapped in both axes so the pattern tiles
    rows, rh = 4, SIZE // 4
    for r in range(rows):
        y0 = r * rh
        off = (r % 2) * (SIZE // 4)
        for cx in range(-1, 3):
            x0 = cx * (SIZE // 2) + off
            for dx in (-SIZE, 0, SIZE):
                for dy in (-SIZE, 0, SIZE):
                    d.rectangle([x0 + dx + 2, y0 + dy + 2, x0 + dx + SIZE // 2 - 2, y0 + dy + rh - 2],
                                fill=rnd.choice(["#75787d", "#6b6e73", "#7f8287"]))
    img = speckle(img, rnd, ["#54575c", "#8b8e93"], 3200, 1, 2)
    return speckle(img, rnd, ["#43464a"], 500, 1, 3)

def planks(rnd):
    from PIL import ImageDraw
    img = canvas("#6e4f2e")
    d = ImageDraw.Draw(img)
    # horizontal boards with staggered butt joints; wrapped vertically
    boards, bh = 4, SIZE // 4
    for b in range(boards):
        y0 = b * bh
        shade = rnd.choice(["#6b4c2c", "#75552f", "#654828"])
        for dy in (-SIZE, 0, SIZE):
            d.rectangle([-4, y0 + dy + 1, SIZE + 4, y0 + dy + bh - 1], fill=shade)
            # grain streaks (wrapped in x so the pattern tiles)
            for _ in range(26):
                gx = rnd.randrange(SIZE)
                gy = y0 + dy + rnd.randint(3, bh - 3)
                gl = rnd.randint(8, 42)
                for dx in (-SIZE, 0, SIZE):
                    d.line([gx + dx, gy, gx + dx + gl, gy], fill=rnd.choice(["#5d4226", "#7d5c35"]))
            # butt joint, kept clear of the tile edges
            jx = rnd.randrange(8, SIZE - 8)
            d.line([jx + 0, y0 + dy + 1, jx + 0, y0 + dy + bh - 1], fill="#3c2a18", width=2)
    for y in range(0, SIZE + bh, bh):
        for dy in (-SIZE, 0, SIZE):
            d.line([-4, y + dy, SIZE + 4, y + dy], fill="#3c2a18", width=2)
    return speckle(img, rnd, ["#54381f", "#84643c"], 1400, 1, 2)

GEN = {"grass": grass, "leaf": leaf, "dirt": dirt, "sand": sand, "sand_wet": sand_wet,
       "rock": rock, "bark": bark, "water": water, "metal": metal, "console": console,
       "gold": gold, "teal": teal,
       "snow": snow, "mud": mud, "stone": stone, "planks": planks}

if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    total = 0
    for i, (name, fn) in enumerate(GEN.items()):
        img = fn(random.Random(1234 + i))
        path = os.path.join(OUT, name + ".png")
        img.save(path, optimize=True)
        total += os.path.getsize(path)
        print("wrote", path)
        jpg = os.path.join(OUT, name + ".jpg")
        img.convert("RGB").save(jpg, "JPEG", quality=90)
        total += os.path.getsize(jpg)
        print("wrote", jpg)
    print("total bytes:", total)
