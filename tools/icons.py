"""Generate the app's ledger mark using only the standard library."""
from pathlib import Path
import struct
import zlib

def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

for size in (192, 512):
    pixels = bytearray()
    for y in range(size):
        pixels.append(0)
        for x in range(size):
            a, b = x / size, y / size
            page = .23 < a < .77 and .2 < b < .8
            stripe = .33 < a < .67 and any(t < b < t + .035 for t in (.36, .48, .60))
            pixels.extend((246,246,239) if page and not stripe else (12,83,70))
    header = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)
    Path(f"site/icon-{size}.png").write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(pixels)) + chunk(b"IEND", b""))
