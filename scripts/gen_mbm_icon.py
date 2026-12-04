"""Generate the EmBeeMap icon source (1024px) — v7.
"EBM" in Arial Bold with wide tracking, larger + shifted down, single wide gold
outline, five huge 8-ray hero stars, thick shining frame."""
import math
import random
from PIL import Image, ImageDraw, ImageFont, ImageFilter

TEXT = "EBM"
TRACKING = 52  # extra px between letters so the thick outline breathes

S = 1024
GOLD = (255, 200, 0)  # hot saturated gold (frame + letters share it)
GOLD_DARK = (121, 68, 0)  # deep bronze, keeps the gradient rich at the dark end
GOLD_HI = (255, 214, 40)  # peak: hot gold, never near-white (no washout)
INK = (6, 6, 7)
BG_TOP = (10, 16, 30)
BG_BOT = (3, 5, 9)

rng = random.Random(7)

img = Image.new("RGBA", (S, S), (0, 0, 0, 255))
d = ImageDraw.Draw(img)
for y in range(S):
    t = y / (S - 1)
    d.line([(0, y), (S, y)], fill=tuple(int(BG_TOP[i] + (BG_BOT[i] - BG_TOP[i]) * t) for i in range(3)) + (255,))

# ---- shining gold frame, THICKER ----
frame_mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(frame_mask).rounded_rectangle([40, 40, S - 40, S - 40], radius=110, outline=255, width=36)

# diagonal gradient on a small grid, then upscaled (bright band = "shine" sweeping TL->BR)
N = 256
small = Image.new("RGBA", (N, N))
px = small.load()
for gy in range(N):
    for gx in range(N):
        # distance from the anti-diagonal bright band
        band = abs((gx + gy) / (2 * N) - 0.42) / 0.42  # 0 at band center -> 1 at corners
        hi = max(0.0, 1.0 - band * 2.2) ** 1.5
        base = 0.35 + 0.4 * (gx + gy) / (2 * N)
        r = int(GOLD_DARK[0] + (GOLD[0] - GOLD_DARK[0]) * base + (GOLD_HI[0] - GOLD[0]) * hi)
        g = int(GOLD_DARK[1] + (GOLD[1] - GOLD_DARK[1]) * base + (GOLD_HI[1] - GOLD[1]) * hi)
        b = int(GOLD_DARK[2] + (GOLD[2] - GOLD_DARK[2]) * base + (GOLD_HI[2] - GOLD[2]) * hi)
        px[gx, gy] = (min(r, 255), min(g, 255), min(b, 255), 255)
grad = small.resize((S, S), Image.BILINEAR)
frame = Image.new("RGBA", (S, S), (0, 0, 0, 0))
frame.paste(grad, (0, 0), frame_mask)
# top shine: soft white glow hugging the upper arc, faded out below the top third
shine = Image.new("RGBA", (S, S), (0, 0, 0, 0))
ImageDraw.Draw(shine).rounded_rectangle([40, 40, S - 40, S - 40], radius=110, outline=(255, 236, 170, 64), width=58)
shine = shine.filter(ImageFilter.GaussianBlur(20))
fade = Image.new("L", (S, S), 0)
fd = ImageDraw.Draw(fade)
for y in range(S):
    a = 255 if y < 300 else max(0, int(255 * (1 - (y - 300) / 260)))
    fd.line([(0, y), (S, y)], fill=a)
shine.putalpha(Image.composite(shine.split()[3], Image.new("L", (S, S), 0), fade))
img = Image.alpha_composite(img.convert("RGBA"), frame)
img = Image.alpha_composite(img, shine)

# ---- EBM in Arial Bold: fit with room for the WIDE gold outline + tracking ----
font_path = r"C:\Windows\Fonts\arialbd.ttf"
GOLD_W = 42
size = 520
probe = ImageDraw.Draw(Image.new("RGBA", (8, 8)))
while size > 40:
    f = ImageFont.truetype(font_path, size)
    adv = sum(probe.textlength(ch, font=f) for ch in TEXT) + TRACKING * (len(TEXT) - 1)
    bb0 = probe.textbbox((0, 0), TEXT, font=f, stroke_width=0)
    if adv + GOLD_W * 2 <= 800 and (bb0[3] - bb0[1]) + GOLD_W * 2 <= 620:
        break
    size -= 10
f = ImageFont.truetype(font_path, size)
adv = sum(probe.textlength(ch, font=f) for ch in TEXT) + TRACKING * (len(TEXT) - 1)
bb = probe.textbbox((0, 0), TEXT, font=f, stroke_width=0)
tw, th = adv, bb[3] - bb[1]
ox = (S - (tw + GOLD_W * 2)) // 2
oy = (S - (th + GOLD_W * 2)) // 2 - bb[1] + 46  # larger + expanded downwards
# True optical centering: measure the tracked ink and recenter on S/2
_ink = Image.new("L", (S, S), 0)
_di = ImageDraw.Draw(_ink)
_cx = ox
for _ch in TEXT:
    _di.text((_cx, oy), _ch, font=f, fill=255)
    _cx += _di.textlength(_ch, font=f) + TRACKING
_ib = _ink.getbbox()
if _ib:
    ox += S // 2 - (_ib[0] + _ib[2]) // 2
top, bottom = oy - GOLD_W, oy + th + GOLD_W


def draw_tracked(drw, x, y, fill, stroke_width=0, stroke_fill=None):
    """Draw TEXT letter by letter with TRACKING between advances."""
    cx = x
    for ch in TEXT:
        drw.text((cx, y), ch, font=f, fill=fill, stroke_width=stroke_width, stroke_fill=stroke_fill)
        cx += drw.textlength(ch, font=f) + TRACKING

canvas = img.convert("RGBA")

# ---- five HUGE 8-ray hero stars: 3 above, 2 below ----
def hero_star(x, y, r, col):
    glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    dg = ImageDraw.Draw(glow)
    hr = r * 3.0
    dg.ellipse([x - hr, y - hr, x + hr, y + hr], fill=col + (120,))
    glow = glow.filter(ImageFilter.GaussianBlur(14))
    core = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    dc = ImageDraw.Draw(core)
    dc.ellipse([x - r, y - r, x + r, y + r], fill=col + (255,))
    dc.ellipse([x - r * 0.55, y - r * 0.55, x + r * 0.55, y + r * 0.55], fill=(255, 255, 255, 255))
    # 8 rays: cardinal long, diagonal shorter
    for k in range(4):
        ang = math.pi / 4 * k
        long = k % 2 == 0
        fl = r * (4.0 if long else 2.6)
        w = max(5, int(r * (0.30 if long else 0.22)))
        dx, dy = math.cos(ang), math.sin(ang)
        dc.line([(x - dx * fl, y - dy * fl), (x + dx * fl, y + dy * fl)], fill=(255, 255, 255, 245), width=w)
    core = core.filter(ImageFilter.GaussianBlur(1))
    return Image.alpha_composite(glow, core)

stars = Image.new("RGBA", (S, S), (0, 0, 0, 0))
cx = S // 2  # letters are optically centered above
top_y = max(150, top - 70)  # star rows sit slightly lower overall
bot_y = min(S - 150, bottom + 140)
spots = [
    (cx - tw * 0.28, top_y, 28, (235, 242, 255)),
    (cx, top_y - 20, 34, (255, 240, 200)),
    (cx + tw * 0.28, top_y, 28, (235, 242, 255)),
    (cx - tw * 0.17, bot_y, 30, (235, 242, 255)),
    (cx + tw * 0.17, bot_y, 30, (235, 242, 255)),
]
for x, y, r, col in spots:
    jx, jy = x + rng.uniform(-6, 6), y + rng.uniform(-6, 6)
    stars = Image.alpha_composite(stars, hero_star(jx, jy, r, col))
canvas = Image.alpha_composite(canvas, stars)

# 1. soft shadow for lift
shadow = Image.new("L", (S, S), 0)
draw_tracked(ImageDraw.Draw(shadow), ox, oy, 255, stroke_width=GOLD_W, stroke_fill=255)
shadow = shadow.filter(ImageFilter.GaussianBlur(24))
canvas.paste((0, 0, 0, 255), (0, 0), shadow.point(lambda v: int(v * 0.7)))
# 2. WIDE gold outline (single ring)
gold = Image.new("RGBA", (S, S), (0, 0, 0, 0))
draw_tracked(ImageDraw.Draw(gold), ox, oy, GOLD + (255,), stroke_width=GOLD_W, stroke_fill=GOLD + (255,))
canvas = Image.alpha_composite(canvas, gold)
# 3. black glyph inline
ink = Image.new("RGBA", (S, S), (0, 0, 0, 0))
draw_tracked(ImageDraw.Draw(ink), ox, oy, INK + (255,))
canvas = Image.alpha_composite(canvas, ink)

canvas.save(r"D:\EmBeeMap\EmBeeMap\src-tauri\icons\mbm-source.png")
print("wrote mbm-source.png", canvas.size, "font", size)
