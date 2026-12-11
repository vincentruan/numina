import struct
import zlib
from pathlib import Path

SPRITE_DIR = Path(__file__).resolve().parents[2] / 'public/models/knowledge-universe/sprites'
MANIFEST = SPRITE_DIR / 'manifest.json'
MIN_OPAQUE_RATIO = 0.1
MIN_TRANSPARENT_RATIO = 0.1


def read_rgba(path: Path) -> tuple[int, int, list[bytearray]]:
    data = path.read_bytes()
    if data[:8] != b'\x89PNG\r\n\x1a\n':
        raise ValueError(f'{path.name}: not a PNG')
    offset = 8
    idat = bytearray()
    width = height = None
    color_type = bit_depth = interlace = None
    while offset < len(data):
        size = struct.unpack('>I', data[offset:offset + 4])[0]
        kind = data[offset + 4:offset + 8]
        chunk = data[offset + 8:offset + 8 + size]
        offset += 12 + size
        if kind == b'IHDR':
            width, height, bit_depth, color_type, _, _, interlace = struct.unpack('>IIBBBBB', chunk)
        elif kind == b'IDAT':
            idat.extend(chunk)
        elif kind == b'IEND':
            break
    if width is None or height is None:
        raise ValueError(f'{path.name}: missing IHDR')
    if bit_depth != 8 or color_type != 6 or interlace != 0:
        raise ValueError(f'{path.name}: expected 8-bit RGBA non-interlaced PNG')

    raw = zlib.decompress(bytes(idat))
    bpp = 4
    stride = width * bpp
    rows: list[bytearray] = []
    previous = bytearray(stride)
    position = 0
    for _ in range(height):
        filter_type = raw[position]
        position += 1
        row = bytearray(raw[position:position + stride])
        position += stride
        if filter_type == 1:
            for x in range(bpp, stride):
                row[x] = (row[x] + row[x - bpp]) & 255
        elif filter_type == 2:
            for x in range(stride):
                row[x] = (row[x] + previous[x]) & 255
        elif filter_type == 3:
            for x in range(stride):
                left = row[x - bpp] if x >= bpp else 0
                row[x] = (row[x] + ((left + previous[x]) // 2)) & 255
        elif filter_type == 4:
            for x in range(stride):
                left = row[x - bpp] if x >= bpp else 0
                above = previous[x]
                upper_left = previous[x - bpp] if x >= bpp else 0
                estimate = left + above - upper_left
                distances = (abs(estimate - left), abs(estimate - above), abs(estimate - upper_left))
                predictor = (left, above, upper_left)[distances.index(min(distances))]
                row[x] = (row[x] + predictor) & 255
        elif filter_type != 0:
            raise ValueError(f'{path.name}: unsupported PNG filter {filter_type}')
        rows.append(row)
        previous = row
    return width, height, rows


def check_sprite(path: Path) -> None:
    width, height, rows = read_rgba(path)
    total = width * height
    opaque = 0
    transparent = 0
    for row in rows:
        for x in range(3, len(row), 4):
            alpha = row[x]
            if alpha >= 200:
                opaque += 1
            elif alpha == 0:
                transparent += 1
    opaque_ratio = opaque / total
    transparent_ratio = transparent / total
    if opaque_ratio < MIN_OPAQUE_RATIO:
        raise ValueError(f'{path.name}: opaque coverage {opaque_ratio:.2%} < {MIN_OPAQUE_RATIO:.0%}')
    if transparent_ratio < MIN_TRANSPARENT_RATIO:
        raise ValueError(f'{path.name}: transparent coverage {transparent_ratio:.2%} < {MIN_TRANSPARENT_RATIO:.0%}')


def main() -> None:
    import json

    manifest = json.loads(MANIFEST.read_text(encoding='utf-8'))
    for entry in manifest['entries']:
        check_sprite(SPRITE_DIR / Path(entry['image']).name)
    print(f'PNG_CHECK PASS entries={len(manifest["entries"])}')


if __name__ == '__main__':
    main()
