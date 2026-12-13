#!/usr/bin/env python3
"""Remove the pale halo (and stray specks) from the cut-out sprites.

The sprites were cut from a light background, so each has a ring of near-white, semi-transparent pixels outside the
dark outline. This peels that ring off: any pixel touching transparency that is light is erased, repeatedly, until the
edge is the dark outline itself. Colours of the remaining edge pixels are pulled onto the outline colour so nothing
light bleeds in when she is drawn over a dark or coloured desktop. Tiny floating specks are dropped.

usage: python3 scripts/defringe.py [--src public/sprites/v2] [--out public/sprites/v2] [--dry-run] [--debug DIR]
Originals are copied to art/archive/sprites-v2-original the first time (and always read from there, so re-running is safe).
"""
import argparse, os, shutil, sys
from PIL import Image

LIGHT = 150        # a pixel lighter than this at the edge is fringe, not outline (outline is dark brown/grey)
MAX_PASSES = 8
MIN_SPECK = 40     # connected blobs smaller than this many pixels are specks
N4 = ((1, 0), (-1, 0), (0, 1), (0, -1))
N8 = N4 + ((1, 1), (1, -1), (-1, 1), (-1, -1))

def lum(p): return 0.3 * p[0] + 0.59 * p[1] + 0.11 * p[2]

def process(im):
    im = im.convert('RGBA'); W, H = im.size; px = im.load()
    inside = lambda x, y: 0 <= x < W and 0 <= y < H
    def touches_clear(x, y):
        return any(not inside(x + dx, y + dy) or px[x + dx, y + dy][3] == 0 for dx, dy in N4)
    removed = 0
    for _ in range(MAX_PASSES):
        kill = [(x, y) for y in range(H) for x in range(W)
                if px[x, y][3] and touches_clear(x, y) and lum(px[x, y]) > LIGHT]
        if not kill: break
        for x, y in kill: px[x, y] = (0, 0, 0, 0)
        removed += len(kill)
    # edge colour: partially transparent edge pixels take the colour of the nearest dark, solid neighbour
    for y in range(H):
        for x in range(W):
            r, g, b, a = px[x, y]
            if 0 < a < 255 and touches_clear(x, y):
                best = None
                for rad in (1, 2, 3):
                    for dy in range(-rad, rad + 1):
                        for dx in range(-rad, rad + 1):
                            if inside(x + dx, y + dy):
                                q = px[x + dx, y + dy]
                                if q[3] > 200 and lum(q) <= LIGHT and (best is None or lum(q) < lum(best)): best = q
                    if best: break
                if best: px[x, y] = (best[0], best[1], best[2], a)
    # specks: drop tiny connected blobs
    seen = [[False] * W for _ in range(H)]; specks = 0
    for y in range(H):
        for x in range(W):
            if px[x, y][3] and not seen[y][x]:
                stack, blob = [(x, y)], []; seen[y][x] = True
                while stack:
                    cx, cy = stack.pop(); blob.append((cx, cy))
                    for dx, dy in N8:
                        nx, ny = cx + dx, cy + dy
                        if inside(nx, ny) and not seen[ny][nx] and px[nx, ny][3]: seen[ny][nx] = True; stack.append((nx, ny))
                if len(blob) < MIN_SPECK:
                    for bx, by in blob: px[bx, by] = (0, 0, 0, 0)
                    specks += 1
    return im, removed, specks

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', default='public/sprites/v2'); ap.add_argument('--out', default=None)
    ap.add_argument('--dry-run', action='store_true'); ap.add_argument('--debug', default=None)
    a = ap.parse_args(); out = a.out or a.src
    files = sorted(f for f in os.listdir(a.src) if f.endswith('.png'))
    if out == a.src and not a.dry_run:
        bak = 'art/archive/sprites-' + os.path.basename(a.src.rstrip('/')) + '-original'
        if not os.path.exists(bak): shutil.copytree(a.src, bak); print('originals kept in', bak)
        # always read from the originals so running it twice gives the same result
        src_dir = bak
    else: src_dir = a.src
    if not a.dry_run: os.makedirs(out, exist_ok=True)
    if a.debug: os.makedirs(a.debug, exist_ok=True)
    for f in files:
        im, removed, specks = process(Image.open(os.path.join(src_dir, f)))
        print(f'{f}: {removed} fringe px, {specks} specks')
        if not a.dry_run: im.save(os.path.join(out, f), optimize=True)
        if a.debug:
            for name, col in (('dark', (24, 26, 36, 255)), ('light', (245, 247, 252, 255))):
                bg = Image.new('RGBA', im.size, col); bg.alpha_composite(im); bg.convert('RGB').save(os.path.join(a.debug, f'{f[:-4]}_{name}.png'))
if __name__ == '__main__': main()
