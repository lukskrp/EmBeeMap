#!/usr/bin/env python3
"""Reproduce the curated Kenney subset bundled in src/assets/textures/kenney/.

Usage:
    python scripts/fetch_kenney.py <path-to-kenney_prototype-textures.zip>

The upstream pack (Kenney "Prototype Textures" v1.0, CC0 1.0) ships 6 colors x
13 patterns. EmBeeMap bundles all 6 colors (Green/Orange/Light + Dark/Purple/Red)
x 5 patterns, renamed by map role:

    texture_01.png -> <color>_wall.png    (WALL grid)
    texture_05.png -> <color>_floor.png   (diagonal grid)
    texture_10.png -> <color>_ceil.png    (checker)
    texture_12.png -> <color>_door.png    (DOOR frame)
    texture_13.png -> <color>_window.png  (WINDOW frame)

Pixels are vendored unmodified; only filenames change. If Kenney's site blocks
bots, the same zip is mirrored on OpenGameArt (see CREDITS.md).

Engine-safe pack copies: JKA resolves shader -> .tga/.jpg, never .png, so after
vendoring run `python -c` below (Pillow) to emit .jpg siblings packed by the app:

    python -c "from PIL import Image; from pathlib import Path
    [Image.open(p).convert('RGB').save(p.with_suffix('.jpg'),'JPEG',quality=90)
     for p in Path('src/assets/textures/kenney').glob('*.png')]"
"""
import sys
import zipfile
from pathlib import Path

ROLES = {"01": "wall", "05": "floor", "10": "ceil", "12": "door", "13": "window"}
COLORS = ["Green", "Orange", "Light", "Dark", "Purple", "Red"]

def main() -> None:
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(2)
    dest = Path("src/assets/textures/kenney")
    dest.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(sys.argv[1]) as z:
        names = set(z.namelist())
        count = 0
        for color in COLORS:
            for num, role in ROLES.items():
                src = f"PNG/{color}/texture_{num}.png"
                if src not in names:
                    sys.exit(f"missing in archive: {src}")
                (dest / f"{color.lower()}_{role}.png").write_bytes(z.read(src))
                count += 1
    print(f"wrote {count} files to {dest}")

if __name__ == "__main__":
    main()
