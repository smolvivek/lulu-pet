#!/usr/bin/env python3
"""Cut the two v3 character sheets (4x3 grids on a white background) into trimmed transparent sprites.

usage: python3 scripts/cut_sheets.py IDLE_SHEET MOTION_SHEET [--out public/sprites/v3] [--debug DIR]
Writes q1..q12 (idle sheet) and m1..m12 (motion sheet) plus pieces.json with w, h and ax (feet x) for each.
Background is removed by flood-filling the near-white area connected to the cell border, so white fur inside the
dark outline stays. Edge pixels are then run through the same halo peel as defringe.py.
"""
import argparse, json, os, sys
from collections import deque
from PIL import Image
sys.path.insert(0, os.path.dirname(__file__))

COLS, ROWS = 4, 3
BG = 236          # a pixel with every channel above this is background candidate

def process(im, ref=150, radius=2):
    """Colour-to-alpha on the edge band only (pixels within `radius` of the cut-out). The sheets sit on white, so a
    light edge pixel is really a dark line blended with white: give it alpha from how dark it is and un-mix the
    white from its colour. That keeps the thin outline and whiskers soft instead of dotted, and leaves no white halo
    on a dark desktop. Interior pixels are untouched, so white fur stays opaque."""
    im = im.convert('RGBA'); W, H = im.size; px = im.load()
    near = [[False] * W for _ in range(H)]
    for y in range(H):
        for x in range(W):
            if px[x, y][3] == 0:
                for dy in range(-radius, radius + 1):
                    for dx in range(-radius, radius + 1):
                        if 0 <= x + dx < W and 0 <= y + dy < H: near[y + dy][x + dx] = True
    for y in range(H):
        for x in range(W):
            r, g, b, a = px[x, y]
            if a and near[y][x]:
                al = max(0.0, min(1.0, (255 - min(r, g, b)) / (255 - ref)))
                if al < 0.12: px[x, y] = (0, 0, 0, 0); continue
                un = lambda c: int(max(0, min(255, 255 - (255 - c) / al)))
                px[x, y] = (un(r), un(g), un(b), int(al * 255))
    return im, 0, 0

def cut(sheet, prefix, out, debug, lift=False, grid=(4, 3)):
    COLS, ROWS = grid
    im = Image.open(sheet).convert('RGB'); W, H = im.size; px = im.load()
    bg = [[False] * W for _ in range(H)]
    q = deque()
    for x in range(W):
        q.append((x, 0)); q.append((x, H - 1))
    for y in range(H):
        q.append((0, y)); q.append((W - 1, y))
    seen = [[False] * W for _ in range(H)]
    while q:
        x, y = q.popleft()
        if not (0 <= x < W and 0 <= y < H) or seen[y][x]: continue
        seen[y][x] = True
        r, g, b = px[x, y]
        if min(r, g, b) < BG: continue
        bg[y][x] = True
        q.extend(((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)))
    rgba = Image.new('RGBA', (W, H)); rp = rgba.load()
    for y in range(H):
        for x in range(W):
            rp[x, y] = (0, 0, 0, 0) if bg[y][x] else px[x, y] + (255,)
    # connected blobs (8-neighbour, bridged by a 6 px gap) -> assign by centroid to grid cells
    blobs = {}
    lab = [[0] * W for _ in range(H)]; n = 0
    for sy in range(H):
        for sx in range(W):
            if rp[sx, sy][3] and not lab[sy][sx]:
                n += 1; st = [(sx, sy)]; lab[sy][sx] = n; pts = []
                while st:
                    x, y = st.pop(); pts.append((x, y))
                    for dy in range(-2, 3):
                        for dx in range(-2, 3):
                            nx, ny = x + dx, y + dy
                            if 0 <= nx < W and 0 <= ny < H and rp[nx, ny][3] and not lab[ny][nx]:
                                lab[ny][nx] = n; st.append((nx, ny))
                if len(pts) > 400: blobs[n] = pts
    cells = {}
    for pts in blobs.values():
        cx = sum(p[0] for p in pts) / len(pts); cy = sum(p[1] for p in pts) / len(pts)
        c = min(COLS - 1, int(cx / (W / COLS))); r = min(ROWS - 1, int(cy / (H / ROWS)))
        cells.setdefault((r, c), []).extend(pts)
    meta = {}; bottoms = {}
    for (r, c), pts in sorted(cells.items()):
        k = f'{prefix}{r * COLS + c + 1}'
        x0 = min(p[0] for p in pts); x1 = max(p[0] for p in pts); y0 = min(p[1] for p in pts); y1 = max(p[1] for p in pts)
        sp = Image.new('RGBA', (x1 - x0 + 1, y1 - y0 + 1)); sq = sp.load()
        for x, y in pts: sq[x - x0, y - y0] = rp[x, y]
        sp, _, _ = process(sp)
        bb = sp.getbbox(); sp = sp.crop(bb)
        w, h = sp.size; p2 = sp.load()
        lo = [x for y in range(int(h * 0.9), h) for x in range(w) if p2[x, y][3] > 128]
        ax = round(sum(lo) / len(lo), 1) if lo else w / 2
        sp.save(os.path.join(out, k + '.png'), optimize=True)
        meta[k] = {'w': w, 'h': h, 'ax': ax}
        bottoms[k] = (r, y1)
        if debug:
            d = Image.new('RGBA', sp.size, (24, 26, 36, 255)); d.alpha_composite(sp); d.convert('RGB').save(os.path.join(debug, k + '.png'))
    if lift:   # a locomotion sheet: every row shares one ground line, so airborne frames keep their height
        for k, (r, y1) in bottoms.items():
            base = max(b for rr, b in bottoms.values() if rr == r)
            meta[k]['lift'] = base - y1
    return meta

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('idle', nargs='?'); ap.add_argument('motion', nargs='?')
    ap.add_argument('--out', default='public/sprites/v3'); ap.add_argument('--debug', default=None)
    ap.add_argument('--grid', default='4x3', help='COLSxROWS of the --add sheet')
    ap.add_argument('--add', nargs=2, metavar=('SHEET', 'PREFIX'), help='cut one more locomotion sheet into an existing set (adds a lift per row)')
    a, _ = ap.parse_known_args()
    if a.add:
        meta = json.load(open(os.path.join(a.out, 'pieces.json')))
        if a.debug: os.makedirs(a.debug, exist_ok=True)
        meta.update(cut(a.add[0], a.add[1], a.out, a.debug, lift=True, grid=tuple(int(v) for v in a.grid.split('x'))))
        json.dump(meta, open(os.path.join(a.out, 'pieces.json'), 'w'), indent=1); print('added', a.add[1]); return
    a = ap.parse_args(); os.makedirs(a.out, exist_ok=True)
    if a.debug: os.makedirs(a.debug, exist_ok=True)
    meta = {**cut(a.idle, 'q', a.out, a.debug), **cut(a.motion, 'm', a.out, a.debug)}
    json.dump(meta, open(os.path.join(a.out, 'pieces.json'), 'w'), indent=1)
    print(len(meta), 'sprites', {k: (v['w'], v['h']) for k, v in meta.items()})

if __name__ == '__main__': main()
