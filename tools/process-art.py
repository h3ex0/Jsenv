"""Compress generated key art and slice sprite sheets into transparent sprites.
Usage: python3 tools/process-art.py [--force]
"""
import os, sys
from collections import deque
from PIL import Image, ImageChops

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'assets/art/raw')
OUT = os.path.join(ROOT, 'assets/art')
SPR = os.path.join(ROOT, 'assets/sprites')
FORCE = '--force' in sys.argv


def remove_bg(im, tol=38):
    """Flood-fill near-white background from the borders to transparency."""
    im = im.convert('RGBA')
    w, h = im.size
    px = im.load()
    seen = bytearray(w * h)
    q = deque()
    for x in range(w):
        q.append((x, 0)); q.append((x, h - 1))
    for y in range(h):
        q.append((0, y)); q.append((w - 1, y))
    lim = 255 - tol
    while q:
        x, y = q.popleft()
        i = y * w + x
        if seen[i]:
            continue
        seen[i] = 1
        r, g, b, a = px[x, y]
        if r < lim or g < lim or b < lim:
            continue
        px[x, y] = (r, g, b, 0)
        if x > 0: q.append((x - 1, y))
        if x < w - 1: q.append((x + 1, y))
        if y > 0: q.append((x, y - 1))
        if y < h - 1: q.append((x, y + 1))
    # soften the fringe: semi-transparent for light pixels next to removed ones
    alpha = im.getchannel('A')
    return im, alpha


def keep_main(im, scale=4, frac=0.12):
    """Drop small stray fragments (bits of neighbouring cells): keep blobs >= frac of the largest."""
    a = im.getchannel('A')
    w, h = a.size
    sw, sh = max(1, w // scale), max(1, h // scale)
    small = a.resize((sw, sh), Image.BILINEAR).load()
    lab = [[0] * sw for _ in range(sh)]
    sizes = {0: 0}
    n = 0
    for y in range(sh):
        for x in range(sw):
            if lab[y][x] or small[x, y] <= 30:
                continue
            n += 1
            q = deque([(x, y)]); lab[y][x] = n; cnt = 0
            while q:
                cx, cy = q.popleft(); cnt += 1
                for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                    if 0 <= nx < sw and 0 <= ny < sh and not lab[ny][nx] and small[nx, ny] > 30:
                        lab[ny][nx] = n; q.append((nx, ny))
            sizes[n] = cnt
    if n <= 1:
        return im
    big = max(sizes.values())
    keep = {k for k, v in sizes.items() if k and v >= big * frac}
    mask = Image.new('L', (sw, sh), 0)
    mp = mask.load()
    for y in range(sh):
        for x in range(sw):
            if lab[y][x] in keep:
                mp[x, y] = 255
    # grow a little so edges are not clipped, then apply
    from PIL import ImageFilter
    mask = mask.filter(ImageFilter.MaxFilter(3)).resize((w, h), Image.NEAREST)
    out = im.copy()
    out.putalpha(ImageChops.multiply(a, mask))
    return out


def trim(im):
    bbox = im.getchannel('A').point(lambda a: 255 if a > 20 else 0).getbbox()
    return im.crop(bbox) if bbox else None


def slice_sheet(path, cols, rows, names, outdir, max_h):
    im = Image.open(path).convert('RGB')
    w, h = im.size
    cw, ch = w / cols, h / rows
    os.makedirs(outdir, exist_ok=True)
    k = 0
    for r in range(rows):
        for c in range(cols):
            cell = im.crop((int(c * cw), int(r * ch), int((c + 1) * cw), int((r + 1) * ch)))
            spr, _ = remove_bg(cell)
            spr = trim(keep_main(spr))
            if spr is None:
                print('  empty cell', path, k); k += 1; continue
            if spr.height > max_h:
                spr = spr.resize((max(1, round(spr.width * max_h / spr.height)), max_h), Image.LANCZOS)
            spr.save(os.path.join(outdir, names[k] + '.webp'), 'WEBP', quality=82, method=6)
            k += 1


def main():
    os.makedirs(OUT, exist_ok=True)
    art = os.path.join(RAW, 'art')
    for f in sorted(os.listdir(art)) if os.path.isdir(art) else []:
        gid = f.split('.')[0]
        if not FORCE and os.path.exists(os.path.join(OUT, gid + '-sm.webp')):
            continue
        im = Image.open(os.path.join(art, f)).convert('RGB')
        im.resize((1280, round(1280 * im.height / im.width)), Image.LANCZOS).save(os.path.join(OUT, gid + '.webp'), 'WEBP', quality=72, method=6)
        im.resize((560, round(560 * im.height / im.width)), Image.LANCZOS).save(os.path.join(OUT, gid + '-sm.webp'), 'WEBP', quality=70, method=6)
    for kind, cols, rows, names, mh in (('units', 3, 2, ['u0', 'u1', 'u2', 'u3', 'u4', 'u5'], 200),
                                        ('foes', 3, 1, ['f0', 'f1', 'boss'], 260),
                                        ('gear', 4, 1, ['hero', 'weapon', 'armor', 'trinket'], 220)):
        d = os.path.join(RAW, kind)
        for f in sorted(os.listdir(d)) if os.path.isdir(d) else []:
            gid = f.split('.')[0]
            if not FORCE and os.path.exists(os.path.join(SPR, gid, names[-1] + '.webp')):
                continue
            slice_sheet(os.path.join(d, f), cols, rows, names, os.path.join(SPR, gid), mh)
    print('done')


if __name__ == '__main__':
    main()
