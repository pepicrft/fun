"""Packs CC0 photographs from Poly Haven for the page.

    python textures.py <textures dir> <hdris dir> <public dir>

mat-c.webp and mat-n.webp are strips of 1024 px layers: colour, and normal.xy + roughness, with the relief in alpha
(from half to full, because a browser loses colour under a low alpha).
cielo-*.webp is the upper half of a sky for display, and luz.json holds a tiny HDR copy to light with.
"""
import base64
import json
import sys

import cv2
import numpy as np
from PIL import Image

TEX, HDR, OUT = sys.argv[1:4]
LAYERS = ["clay_plaster", "white_rough_plaster", "old_stone_wall", "rock_face_03", "rocky_trail", "dirt_floor", "clay_floor_001", "clay_roof_tiles_02", "rough_wood", "rough_linen"]
N = 1024
load = lambda n, m: np.asarray(Image.open(f"{TEX}/{n}_{m}.jpg").convert("RGB").resize((N, N), Image.LANCZOS)).astype(np.float32)
means = []
for i, n in enumerate(LAYERS):
    c = load(n, "Diffuse")
    means.append((np.power(c / 255, 2.2).mean((0, 1))).round(4).tolist())
    Image.fromarray(c.astype(np.uint8)).save(f"{OUT}/tex/c{i}.webp", quality=80, method=6)
    nor, arm = load(n, "nor_gl"), load(n, "arm")
    high = load(n, "disp")[..., 0]; a, b = np.percentile(high, [1, 99]); high = np.clip((high - a) / (b - a), 0, 1)
    Image.fromarray(np.stack([nor[..., 0], nor[..., 1], arm[..., 1], 128 + 127 * high], -1).astype(np.uint8), "RGBA").save(f"{OUT}/tex/n{i}.webp", quality=86, alpha_quality=70, method=6, exact=True)

SKIES = dict(alba="qwantani_sunrise_puresky", dia="kloofendal_48d_partly_cloudy_puresky", tarde="qwantani_late_afternoon_puresky", noche="qwantani_night_puresky")
out = {}
for k, f in SKIES.items():
    im = cv2.imread(f"{HDR}/{f}.hdr", cv2.IMREAD_UNCHANGED)[..., ::-1].astype(np.float32)
    H, W = im.shape[:2]
    lum = im.mean(2)
    up = lum[: H // 2]
    y, x = np.unravel_index(cv2.GaussianBlur(up, (0, 0), 3).argmax(), up.shape)
    if k == "noche":
        # The photograph has city glow on the horizon. Keep the stars, and fade into a clean night.
        el = np.linspace(90, -90, H)[:, None, None]
        keep = np.clip((el - 22) / 26, 0, 1)
        stars = im.mean(2, keepdims=True) * np.array([.86, .95, 1.15]) * 1.0
        clean = np.array([.020, .030, .052]) * (0.55 + 0.75 * np.exp(-np.clip(el, 0, 90) / 14))
        ref = np.median(stars[: H // 5])
        im = np.clip(stars / ref - 1.0, 0, 30) * 0.02 * keep + clean
        im = im.astype(np.float32); x, y = W // 2, H // 5
    sky = im[: H // 2 + 8]
    gain = 1.0 / np.percentile(sky.mean(2), 60) * (0.55 if k != "noche" else 0.35)
    show = np.clip(1 - np.exp(-sky * gain), 0, 1) ** (1 / 2.2)
    Image.fromarray((show * 255).astype(np.uint8)).save(f"{OUT}/cielo-{k}.webp", quality=88, method=6)
    # For lighting, take the sun out: the page adds it as a light with shadows.
    yy, xx = np.mgrid[0:H, 0:W]
    dx = np.minimum(np.abs(xx - x), W - np.abs(xx - x))
    near = np.hypot(dx * np.cos(np.pi * (0.5 - y / H)), yy - y) < W * 0.022
    soft = im.copy()
    if k != "noche":
        cap = np.percentile(im[: H // 2][~near[: H // 2]], 99.5)
        soft = np.minimum(soft, cap)
    small = cv2.resize(soft, (64, 32), interpolation=cv2.INTER_AREA)
    small[17:] = small[15:16] * 0.35  # ground bounce is baked separately
    mean = float(small[:16].mean())
    e = np.maximum(small.max(2, keepdims=True), 1e-6)
    ex = np.ceil(np.log2(e))
    rgbe = np.concatenate([np.clip(small / 2 ** ex * 255, 0, 255), ex + 128], 2).astype(np.uint8)
    out[k] = dict(sun=[round(x / W, 4), round(0.5 - y / H, 4)], mean=round(mean, 4), gain=round(float(gain), 4), rgbe=base64.b64encode(rgbe.tobytes()).decode())
    print(k, out[k]["sun"], out[k]["mean"], out[k]["gain"])
json.dump(dict(skies=out, means=means), open(f"{OUT}/luz.json", "w"), separators=(",", ":"))
