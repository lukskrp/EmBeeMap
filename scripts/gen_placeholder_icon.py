"""Generate a placeholder EmBeeMap icon.ico (scaffold only; replace via `npx tauri icon`)."""
import struct
import zlib

W = H = 256
BG = (20, 22, 26)
AMBER = (245, 158, 11)
GREEN = (34, 197, 94)


def px_at(x: int, y: int):
    # amber border
    if x < 12 or y < 12 or x >= W - 12 or y >= H - 12:
        return AMBER
    # crosshair
    if abs(x - W // 2) <= 2 or abs(y - H // 2) <= 2:
        return AMBER
    # center node
    if abs(x - W // 2) <= 14 and abs(y - H // 2) <= 14:
        return GREEN
    return BG


rows = []
for y in range(H):
    row = bytearray(b"\x00")
    for x in range(W):
        r, g, b = px_at(x, y)
        row += bytes((r, g, b, 255))
    rows.append(bytes(row))
raw = b"".join(rows)


def chunk(typ: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + typ + data + struct.pack(">I", zlib.crc32(typ + data) & 0xFFFFFFFF)


ihdr = struct.pack(">IIBBBBB", W, H, 8, 6, 0, 0, 0)
png = (
    b"\x89PNG\r\n\x1a\n"
    + chunk(b"IHDR", ihdr)
    + chunk(b"IDAT", zlib.compress(raw, 9))
    + chunk(b"IEND", b"")
)

# ICO wrapping PNG (256 => size byte 0)
ico = struct.pack("<HHH", 0, 1, 1) + struct.pack("<BBBBHHII", 0, 0, 0, 0, 1, 32, len(png), 6 + 16) + png
with open(r"D:\EmBeeMap\EmBeeMap\src-tauri\icons\icon.ico", "wb") as f:
    f.write(ico)
print(f"wrote icon.ico ({len(ico)} bytes, inner png {len(png)} bytes)")
