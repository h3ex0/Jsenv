#!/usr/bin/env python3
"""Cut single-character sprites supplied on a flat background (with a caption strip
along the bottom) into transparent unit sprites.

usage: process-sprites.py <game_id> <src1> ... <src6>   (sources in unit order u0..u5)
Writes assets/sprites/<game_id>/u0.webp .. u5.webp, max height 480 px (sharp when drawn large on high-DPI screens).
"""
import sys
from collections import deque
from PIL import Image, ImageFilter

import os
CAPTION = int(os.environ.get('CAPTION', 52))  # px of caption strip removed from the bottom (CAPTION=0 for none)
TOL = int(os.environ.get('TOL', 22))          # colour distance from the background that still counts as background
MAX_H = 480
POCKET_TOL = int(os.environ.get('POCKET_TOL', 6))  # how close to the background an enclosed region must be
DEMATTE = int(os.environ.get('DEMATTE', 0))  # e.g. DEMATTE=70 for flame/glow/smoke art painted over the grey
POCKETS = os.environ.get('POCKETS', '1') != '0'  # POCKETS=0 keeps grey areas inside the art (grey fish, dolphins)


def cut(path):
    im = Image.open(path).convert('RGBA')
    w, h = im.size
    im = im.crop((0, 0, w, h - CAPTION))
    w, h = im.size
    px = im.load()
    bg = px[2, 2][:3]
    near = lambda c, t: abs(c[0] - bg[0]) + abs(c[1] - bg[1]) + abs(c[2] - bg[2]) <= t * 3
    seen = bytearray(w * h)
    q = deque([(x, y) for x in range(w) for y in (0, h - 1)] + [(x, y) for y in range(h) for x in (0, w - 1)])
    while q:
        x, y = q.popleft()
        i = y * w + x
        if seen[i]:
            continue
        seen[i] = 1
        if not near(px[x, y], TOL):
            continue
        px[x, y] = (0, 0, 0, 0)
        if x > 0: q.append((x - 1, y))
        if x < w - 1: q.append((x + 1, y))
        if y > 0: q.append((x, y - 1))
        if y < h - 1: q.append((x, y + 1))
    # enclosed pockets of background (inside a bow, between arm and body): flat regions
    # of exactly the background colour that the border fill could not reach
    seen = bytearray(w * h)
    for sy in range(h):
        for sx in range(w):
            if seen[sy * w + sx] or px[sx, sy][3] == 0 or not near(px[sx, sy], POCKET_TOL):
                continue
            comp, q = [], deque([(sx, sy)]); seen[sy * w + sx] = 1
            while q:
                x, y = q.popleft(); comp.append((x, y))
                for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                    if 0 <= nx < w and 0 <= ny < h and not seen[ny * w + nx] and px[nx, ny][3] and near(px[nx, ny], POCKET_TOL):
                        seen[ny * w + nx] = 1; q.append((nx, ny))
            if len(comp) > 150 and POCKETS:
                for x, y in comp:
                    px[x, y] = (0, 0, 0, 0)
    if DEMATTE:
        # glow, flame and smoke were painted semi-transparent over the flat grey: recover
        # each pixel's opacity from how far it sits from the background colour, then
        # remove the grey that was mixed into it
        for y in range(h):
            for x in range(w):
                r, g, b, al = px[x, y]
                if not al:
                    continue
                d = max(abs(r - bg[0]), abs(g - bg[1]), abs(b - bg[2]))
                if d >= DEMATTE:
                    continue
                k = d / DEMATTE
                if k < 0.04:
                    px[x, y] = (0, 0, 0, 0); continue
                un = lambda c, c0: max(0, min(255, round(c0 + (c - c0) / k)))
                px[x, y] = (un(r, bg[0]), un(g, bg[1]), un(b, bg[2]), round(255 * k))
    # soften the cut edge by one pixel
    a = im.getchannel('A')
    if not DEMATTE:
        a = a.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.7))
        im.putalpha(a)
    bbox = a.point(lambda v: 255 if v > 20 else 0).getbbox()
    im = im.crop(bbox)
    if im.height > MAX_H:
        im = im.resize((round(im.width * MAX_H / im.height), MAX_H), Image.LANCZOS)
    return im


def main():
    gid, srcs = sys.argv[1], sys.argv[2:]
    for i, s in enumerate(srcs):
        out = f'assets/sprites/{gid}/u{i}.webp'
        cut(s).save(out, quality=90)
        print('wrote', out)


if __name__ == '__main__':
    main()
