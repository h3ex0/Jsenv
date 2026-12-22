#!/usr/bin/env python3
"""Measure the camera a piece of art is drawn from, from its own pixels.

The field has one camera (js/runs/grid.js): straight on, 0 degrees of yaw and 0 of pitch, which is how
the map plate, the lane and every actor are drawn. This script measures a sprite against that camera so
a mismatch is a number instead of an opinion.

How it measures a keep:
  * yaw  - the gate block of a 3/4 view shows two faces. Their projected widths are w*cos(yaw) and
           w*sin(yaw), so the ratio of the two faces gives the yaw directly: equal faces = 45 degrees.
  * pitch - on the ground plane, an edge of the block projects at sin(pitch) rise per pixel when the
           yaw is 45 degrees. The script fits the two bottom edges of the silhouette and takes the
           average slope, so pitch = asin(slope).

Usage:  python3 tools/grid-audit.py [assets/sprites/_pack/keep1.webp ...]
Exit code is 0 always; the numbers are the output.
"""
import math
import sys

try:
    from PIL import Image
except ImportError:  # the tools box has no PIL; run this in the workspace box
    sys.exit('PIL is needed: run this in the workspace box')


def silhouette_bottom(im, threshold=40):
    """Lowest opaque row per column: the sprite's contact contour."""
    a = im.split()[-1].load()
    w, h = im.size
    cols = {}
    for x in range(w):
        for y in range(h - 1, -1, -1):
            if a[x, y] > threshold:
                cols[x] = y
                break
    return cols


def fit_slope(points):
    n = len(points)
    if n < 8:
        return None
    sx = sum(x for x, y in points)
    sy = sum(y for x, y in points)
    sxx = sum(x * x for x, y in points)
    sxy = sum(x * y for x, y in points)
    d = n * sxx - sx * sx
    return None if d == 0 else (n * sxy - sx * sy) / d


def audit(path):
    im = Image.open(path).convert('RGBA')
    w, h = im.size
    cols = silhouette_bottom(im)
    xs = sorted(cols)
    if not xs:
        print(f'{path}: empty sprite')
        return
    lo, hi = xs[0], xs[-1]
    # the front corner is the lowest point of the silhouette; the two faces meet there
    ymax = max(cols.values())
    front = [x for x in xs if cols[x] >= ymax - 1]
    corner = sum(front) / len(front)
    span = hi - lo
    # face widths either side of the front corner -> yaw
    left_w, right_w = corner - lo, hi - corner
    yaw = math.degrees(math.atan2(right_w, left_w))
    # the two bottom edges, fitted away from the corner and away from the cropped ends
    left = [(x, cols[x]) for x in range(lo + int(span * 0.12), int(corner) - int(span * 0.05))]
    right = [(x, cols[x]) for x in range(int(corner) + int(span * 0.05), hi - int(span * 0.12))]
    ml, mr = fit_slope(left), fit_slope(right)
    if ml is None or mr is None:
        print(f'{path}: contour too short to fit')
        return
    slope = (abs(ml) + abs(mr)) / 2
    pitch = math.degrees(math.asin(min(1.0, slope)))
    print(f'{path}')
    print(f'  size {w}x{h}  silhouette {span}px wide, front corner at x={corner:.0f}, base y={ymax}')
    print(f'  faces  left {left_w:.0f}px / right {right_w:.0f}px  ->  yaw {yaw:.0f}deg')
    print(f'  base edges  {ml:+.3f} / {mr:+.3f} rise per px  ->  pitch {pitch:.0f}deg')
    print(f'  map camera  0deg yaw / 0deg pitch  ->  off by {yaw:.0f}deg of yaw, {pitch:.0f}deg of pitch')
    return yaw, pitch


if __name__ == '__main__':
    args = sys.argv[1:] or [f'assets/sprites/_pack/keep{i}.webp' for i in range(1, 5)] + \
                          [f'assets/sprites/_pack/fort{i}.webp' for i in range(1, 5)]
    for p in args:
        audit(p)
