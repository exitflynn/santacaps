#!/usr/bin/env python3
"""Download the cap PNGs listed in scripts/hats.sources.json and prepare them for the app.

For each image: trim transparent margins, downscale to 800 px, find the white fur brim
(centre, width, angle), apply the manual overrides from the sources file, rotate the image so
the brim is level, and write public/hats/web/<id>.png plus public/hats/web/hats.json.

Needs Python 3 with Pillow and numpy.  Usage: python3 scripts/fetch_hats.py
"""
import json, math, os, sys, urllib.request
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, '.cache', 'hats')
OUT = os.path.join(ROOT, 'public', 'hats', 'web')
MAX = 800


def download(url, path):
    if os.path.exists(path):
        return
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
    with urllib.request.urlopen(req, timeout=60) as r, open(path, 'wb') as f:
        f.write(r.read())


def trim(im):
    a = np.asarray(im)[..., 3]
    ys, xs = np.where(a > 16)
    box = (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)
    return im.crop(box), box


def find_brim(im):
    """Brim = the dominant white band in the lower part of the image (principal axis of its pixels)."""
    arr = np.asarray(im).astype(np.int32)
    H, W = arr.shape[:2]
    r, g, b, al = arr[..., 0], arr[..., 1], arr[..., 2], arr[..., 3]
    mx, mn = np.maximum(np.maximum(r, g), b), np.minimum(np.minimum(r, g), b)
    white = (al > 128) & (mn > 165) & (mx - mn < 70)
    white[: int(H * 0.35)] = False
    rows = white.sum(1)
    yy, xx = np.where(white & (rows >= 0.45 * rows.max())[:, None])
    px, py = xx.astype(float), yy.astype(float)
    cx, cy = px.mean(), py.mean()
    evals, evecs = np.linalg.eigh(np.cov(np.stack([px - cx, py - cy])))
    v = evecs[:, 1] if evecs[0, 1] >= 0 else -evecs[:, 1]
    proj = (px - cx) * v[0] + (py - cy) * v[1]
    lo, hi = np.percentile(proj, 1.5), np.percentile(proj, 98.5)
    mid = (lo + hi) / 2
    return (cx + v[0] * mid) / W, (cy + v[1] * mid) / H, (hi - lo) / W, math.degrees(math.atan2(v[1], v[0]))


def main():
    os.makedirs(CACHE, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    sources = json.load(open(os.path.join(ROOT, 'scripts', 'hats.sources.json')))
    manifest = []
    for s in sources:
        raw = os.path.join(CACHE, s['id'] + '.png')
        try:
            download(s['url'], raw)
        except Exception as e:  # keep going: one dead link shouldn't lose every cap
            print(f"skip {s['id']}: {e}", file=sys.stderr)
            continue
        im, _ = trim(Image.open(raw).convert('RGBA'))
        im.thumbnail((MAX, MAX), Image.LANCZOS)
        W, H = im.size
        ax, ay, bw, angle = find_brim(im)
        o = s.get('override', {})
        ax, ay = o.get('anchorX', ax), o.get('anchorY', ay)
        bw, angle = o.get('brimWidth', bw), o.get('brimAngleDeg', angle)

        # Level the brim: pad, rotate about the anchor, trim again.
        pad = max(W, H)
        canvas = Image.new('RGBA', (W + 2 * pad, H + 2 * pad))
        canvas.paste(im, (pad, pad))
        pax, pay = ax * W + pad, ay * H + pad
        canvas = canvas.rotate(angle, resample=Image.BICUBIC, center=(pax, pay))
        im, box = trim(canvas)
        W2, H2 = im.size
        anchor = [(pax - box[0]) / W2, (pay - box[1]) / H2]
        brim_px = bw * W
        # Overrides measured on the levelled image win over everything above.
        if 'levelledAnchorX' in o:
            anchor[0] = o['levelledAnchorX']
        if 'levelledBrimWidth' in o:
            brim_px = o['levelledBrimWidth'] * W2

        name = s['id'] + '.png'
        im.save(os.path.join(OUT, name), optimize=True)
        manifest.append({'id': s['id'], 'name': s['name'], 'file': name,
                         'anchor': [round(anchor[0], 4), round(anchor[1], 4)],
                         'brimWidth': round(brim_px / W2, 4), 'flop': s['flop']})
        print(f"{s['id']:8} {s['name']:12} levelled {angle:+.1f}°  {W2}x{H2}")
    json.dump(manifest, open(os.path.join(OUT, 'hats.json'), 'w'), indent=1)
    print(f'wrote {len(manifest)} caps to public/hats/web/')


if __name__ == '__main__':
    main()
