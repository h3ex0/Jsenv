#!/usr/bin/env python3
"""Split a 3x2 sprite sheet on a flat background into six cells, cutting along the
widest clear gap near each third (columns) and near the middle (rows), so art that
crosses the even grid lines is not chopped.

usage: split-sheet.py <sheet> <out_dir>   -> out_dir/c0.png .. c5.png (row-major)
Then: CAPTION=0 TOL=8 python3 tools/process-sprites.py <game_id> out_dir/c0.png ... c5.png
"""
import sys
from PIL import Image


def main():
    src, out = sys.argv[1], sys.argv[2]
    im = Image.open(src).convert('RGB'); W, H = im.size; px = im.load()
    bg = px[2, 2]
    near = lambda c: sum(abs(a - b) for a, b in zip(c, bg)) <= 24

    def widest(clear, lo, hi):
        best, x = None, lo
        while x < hi:
            if clear[x]:
                a = x
                while x < len(clear) - 1 and clear[x + 1]: x += 1
                if best is None or x - a > best[1] - best[0]: best = (a, x)
            x += 1
        return (best[0] + best[1]) // 2

    for r in range(2):
        y0, y1 = r * H // 2 + 4, (r + 1) * H // 2 - 4
        busy = [sum(not near(px[x, y]) for y in range(y0, y1, 2)) for x in range(W)]
        cols = [b == 0 for b in busy]

        def cut(t):
            # widest clear gap; if the art touches, the column crossing the least art
            try: return widest(cols, t - 200, t + 200)
            except TypeError: return min(range(t - 200, t + 200), key=lambda x: busy[x])
        xs = [0, cut(W // 3), cut(2 * W // 3), W]
        for c in range(3):
            x0, x1 = xs[c] + 2, xs[c + 1] - 2
            rows = [all(near(px[x, y]) for x in range(x0, x1, 2)) for y in range(H)]
            mid = widest(rows, H // 2 - 150, H // 2 + 150)
            box = (x0, 4, x1, mid) if r == 0 else (x0, mid, x1, H - 4)
            im.crop(box).save(f'{out}/c{r * 3 + c}.png')
            print(f'c{r * 3 + c}', box)


if __name__ == '__main__':
    main()
