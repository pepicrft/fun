"""Builds public/cieza.bin.gz: the footprints and heights of today's Cieza, seen from the castle.

    python cieza.py <crece-cieza/public> <terrain.tif> <public dir>

The buildings come from ../crece-cieza (Catastro and LiDAR); this only moves them to our origin
and stands them on our terrain.
"""
import gzip
import json
import shutil
import sys

import mapbox_earcut as earcut
import numpy as np
import tifffile
from scipy import ndimage

SRC, DEM, OUT = sys.argv[1:4]
E0, N0 = 638089.5, 4232023.6
dem = ndimage.gaussian_filter(tifffile.imread(DEM).astype(float), 1.2)


def mdt(x, z):
    q = [(4234500 - (N0 - z)) / 5 - 0.5, (E0 + x - 636200) / 5 - 0.5]
    return ndimage.map_coordinates(dem, q, order=1, mode="nearest")


datum = float(mdt(np.array([-15.0]), np.array([-5.0]))[0])
b = gzip.decompress(open(f"{SRC}/mapa.bin.gz", "rb").read())
n = int.from_bytes(b[:4], "little")
at, M = 4 + n, {}
for k, (kind, size) in json.loads(b[4:4 + n]).items():
    M[k] = np.frombuffer(b, kind, size, at)
    at = (at + M[k].nbytes + 3) & ~3
heads, courts, corners = M["heads"].reshape(-1, 5).astype(int), M["courts"].astype(int), M["corners"].reshape(-1, 2) / 10
corners = corners + [636200 - E0, -(4235500 - N0)]
P, F, i, c = [], [], 0, 0
total = 0
for floors, _, k, holes, tall in heads:
    rings = [corners[i:i + k]]; i += k
    for _ in range(holes):
        rings.append(corners[i:i + courts[c]]); i += courts[c]; c += 1
    v = np.concatenate(rings); m = len(v)
    y = mdt(v[:, 0], v[:, 1]) - datum
    if np.abs(v).max() > 3400:
        continue
    lo, hi = y.min() - 3, y.mean() + tall / 4
    P.append(np.concatenate([np.column_stack([v[:, 0], np.full(m, lo), v[:, 1]]), np.column_stack([v[:, 0], np.full(m, hi), v[:, 1]])]))
    top = earcut.triangulate_float64(v, np.cumsum([len(r) for r in rings]).astype(np.uint32)).astype(int).reshape(-1, 3)
    f, s = [top + m], 0
    for r in rings:
        a = np.arange(len(r)) + s; d = np.roll(a, -1); s += len(r)
        f += [np.stack([a, d, d + m], 1), np.stack([a, d + m, a + m], 1)]
    F.append(np.concatenate(f) + total); total += 2 * m
P, F = np.concatenate(P), np.concatenate(F).astype(np.uint32)
lo = P.min(0); s = P.max(0) - lo
pos = ((P - lo) / s * 65535).round().astype(np.uint16)
head = json.dumps(dict(n=len(P), i=int(F.size), lo=lo.round(3).tolist(), s=s.round(3).tolist(), pos=0, idx=(pos.nbytes + 3) & ~3)).encode()
head += b" " * (-len(head) % 4)
raw = np.array([len(head)], np.uint32).tobytes() + head + pos.tobytes() + b"\0" * (-pos.nbytes % 4) + F.tobytes()
open(f"{OUT}/cieza.bin.gz", "wb").write(gzip.compress(raw, 9, mtime=0))
shutil.copy(f"{SRC}/foto-m.webp", f"{OUT}/cieza-hoy.webp")
print(len(heads), "buildings", len(P), "corners", len(F) // 3, "triangles")
