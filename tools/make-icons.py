"""編成ナビのアイコン(B5:藍〜紫の地・睡眠タイプ予報と同じ3色のリング・白い稲妻)を作る。
Pillow なしで動く(zlib で PNG を直接書く)。SVG と PNG を同じ値から書き出す。
    python tools/make-icons.py
      → icons/icon.svg、icon-32.png、apple-touch-icon.png(180)、icon-192.png、icon-512.png、icon-maskable-512.png
PNG は角丸なし・透過なし(RGB)。角は iPhone が丸める。maskable は中身を 80% に縮めて安全領域に収める。
図柄は 2026-12-04 にアイコンの比較で決めたもの(睡眠タイプ予報のアイコンを元に、月を稲妻にした兄弟アプリの形)。
"""
import math
import os
import struct
import zlib

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT = os.path.join(ROOT, "icons")

# 地:上から下への縦のグラデーション(100 を1辺とした座標)
STOPS = [(0.0, "#141d62"), (0.55, "#352b7f"), (1.0, "#6a4091")]
# リング:中心(50,50)・半径・太さ。3つの弧(色, 始まりの角度)。弧の長さは円周の 31.22%(すきまは3か所)
RING_R, RING_W, DASH = 33.3, 11.1, 0.3122
ARCS = [("#ffeb6e", -86), ("#85fbff", 34), ("#479eff", 154)]
# 稲妻:今までの編成ナビの形を、中心で 0.53 倍にして置く。縁を少し太らせて角をなめらかにする
BOLT = [(56.3, 12.1), (62.1, 12.1), (53.1, 41.8), (71.9, 41.8), (40.0, 87.9), (46.9, 56.1), (28.1, 56.1)]
BOLT_K, BOLT_STROKE, BOLT_COLOR = 0.53, 2.0, "#ffffff"


def rgb(c):
    return tuple(int(c[i:i + 2], 16) for i in (1, 3, 5))


def svg(content_scale=1.0):
    c = 2 * math.pi * RING_R
    d = c * DASH
    stops = "".join(f'<stop offset="{o}" stop-color="{col}"/>' for o, col in STOPS)
    arcs = "".join(
        f'<circle cx="50" cy="50" r="{RING_R}" fill="none" stroke="{col}" stroke-width="{RING_W}" '
        f'stroke-dasharray="{d:.2f} {c - d:.2f}" transform="rotate({rot} 50 50)"/>' for col, rot in ARCS)
    pts = " ".join(f"{x},{y}" for x, y in BOLT)
    bolt = (f'<polygon points="{pts}" fill="{BOLT_COLOR}" stroke="{BOLT_COLOR}" stroke-width="{BOLT_STROKE}" '
            f'stroke-linejoin="round" transform="translate(50 50) scale({BOLT_K}) translate(-50 -50)"/>')
    body = arcs + bolt
    if content_scale != 1.0:
        body = f'<g transform="translate(50 50) scale({content_scale}) translate(-50 -50)">{body}</g>'
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">'
            f'<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">{stops}</linearGradient></defs>'
            f'<rect width="100" height="100" fill="url(#bg)"/>{body}</svg>\n')


# ---- PNG(1画素を SUB×SUB 点で調べて平均する)----
BG_RGB = [(o, rgb(c)) for o, c in STOPS]
ARC_RGB = [(rgb(c), rot % 360) for c, rot in ARCS]
DASH_DEG = 360 * DASH
POLY = [(50 + (x - 50) * BOLT_K, 50 + (y - 50) * BOLT_K) for x, y in BOLT]
HALF_STROKE = BOLT_STROKE * BOLT_K / 2
BX0 = min(p[0] for p in POLY) - 1; BX1 = max(p[0] for p in POLY) + 1
BY0 = min(p[1] for p in POLY) - 1; BY1 = max(p[1] for p in POLY) + 1
WHITE = rgb(BOLT_COLOR)


def bg_at(v):
    t = v / 100
    for (o0, c0), (o1, c1) in zip(BG_RGB, BG_RGB[1:]):
        if t <= o1:
            f = (t - o0) / (o1 - o0) if o1 > o0 else 0
            return tuple(c0[k] + (c1[k] - c0[k]) * f for k in range(3))
    return BG_RGB[-1][1]


def in_poly(x, y):
    c = False
    j = len(POLY) - 1
    for i in range(len(POLY)):
        xi, yi = POLY[i]; xj, yj = POLY[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


def near_edge(x, y):
    j = len(POLY) - 1
    for i in range(len(POLY)):
        ax, ay = POLY[j]; bx, by = POLY[i]
        vx, vy = bx - ax, by - ay
        t = max(0.0, min(1.0, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)))
        if math.hypot(x - ax - t * vx, y - ay - t * vy) <= HALF_STROKE:
            return True
        j = i
    return False


def color_at(u, v, scale):
    # 中身(リングと稲妻)は scale 倍。地はそのまま
    x = 50 + (u - 50) / scale
    y = 50 + (v - 50) / scale
    if BX0 <= x <= BX1 and BY0 <= y <= BY1 and (in_poly(x, y) or near_edge(x, y)):
        return WHITE
    dx, dy = x - 50, y - 50
    if abs(math.hypot(dx, dy) - RING_R) <= RING_W / 2:
        ang = math.degrees(math.atan2(dy, dx)) % 360   # SVG と同じく、3時の向きから時計回り
        for col, rot in ARC_RGB:
            if (ang - rot) % 360 <= DASH_DEG:
                return col
    return bg_at(v)


def render(size, scale=1.0, sub=3):
    rows = []
    n = sub * sub
    for py in range(size):
        row = bytearray([0])
        for px in range(size):
            r = g = b = 0.0
            for sy in range(sub):
                v = (py + (sy + 0.5) / sub) * 100 / size
                for sx in range(sub):
                    u = (px + (sx + 0.5) / sub) * 100 / size
                    c = color_at(u, v, scale)
                    r += c[0]; g += c[1]; b += c[2]
            row += bytes((round(r / n), round(g / n), round(b / n)))
        rows.append(bytes(row))
    return b"".join(rows)


def png(path, size, raw):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    data = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))   # 2 = RGB(透過なし)
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))
    with open(path, "wb") as f:
        f.write(data)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, "icon.svg"), "w", encoding="utf-8", newline="\n") as f:
        f.write(svg())
    for name, size, scale in [("icon-32.png", 32, 1.0), ("apple-touch-icon.png", 180, 1.0), ("icon-192.png", 192, 1.0),
                              ("icon-512.png", 512, 1.0), ("icon-maskable-512.png", 512, 0.8)]:
        png(os.path.join(OUT, name), size, render(size, scale, 4 if size <= 192 else 3))
        print("作りました:", name)
