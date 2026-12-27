"""Turns the data from fetch.sh into the files the page loads.

    python -I build_map.py <data dir> <public dir>

Needs numpy, pillow, scipy, shapely, pyproj and tifffile. Coordinates in map.bin.gz are
decimetres from the north-west corner of a 4 km square in EPSG:25830.
"""
import glob
import gzip
import json
import os
import re
import sys

import numpy as np
import tifffile
from PIL import Image, ImageDraw, ImageFilter
from pyproj import Transformer
from scipy import ndimage
from shapely.geometry import Polygon

SRC, OUT = sys.argv[1], sys.argv[2]
W, S, SIZE = 636200, 4231500, 4000
N = S + SIZE
MASK = 2000  # 2 m per pixel
GRID = 401  # 10 m per cell
rng = np.random.default_rng(7)

# Terrain. The service rounds to whole metres, so smooth away the steps.
dem = ndimage.gaussian_filter(tifffile.imread(f"{SRC}/terrain.tif").astype(np.float32), 1.6)
rows, cols = np.meshgrid(np.arange(GRID) * 2 - 0.5, np.arange(GRID) * 2 - 0.5, indexing="ij")
height = ndimage.map_coordinates(dem, [rows, cols], order=1, mode="nearest")

# Measured heights above the ground, sampled at the pixels of the masks.
lidar = {}
for name in "ev":
    grid = np.clip(tifffile.imread(f"{SRC}/{name}.tif").astype(np.float32), 0, 60)
    lidar[name] = np.asarray(Image.fromarray(grid).resize((MASK, MASK), Image.NEAREST))

# Aerial photo, brightened: PNOA is flat and dark compared with an illustrated scene.
# The whole island at two sizes, and 25 cm tiles that the page loads around the camera.
TILE, TILES = 1024, 16
os.makedirs(f"{OUT}/detalle", exist_ok=True)
graded = Image.new("RGB", (SIZE, SIZE))
for a in range(4):
    for b in range(4):
        photo = Image.open(f"{SRC}/photo/{W + a * 1000}-{N - (b + 1) * 1000}.jpg").convert("RGB")
        rgb = np.asarray(photo).astype(np.float32) / 255
        lum = rgb.mean(2, keepdims=True)
        sheet = Image.fromarray((np.clip(lum + (rgb - lum) * 1.3, 0, 1) ** 0.8 * 255).astype(np.uint8))
        graded.paste(sheet.resize((1000, 1000), Image.LANCZOS), (a * 1000, b * 1000))
        for i in range(4):
            for j in range(4):
                box = (i * TILE, j * TILE, (i + 1) * TILE, (j + 1) * TILE)
                sheet.crop(box).save(f"{OUT}/detalle/{a * 4 + i}-{b * 4 + j}.webp", quality=58, method=6)
graded.resize((3072, 3072), Image.LANCZOS).save(f"{OUT}/foto.webp", quality=74, method=6)
graded.resize((1792, 1792), Image.LANCZOS).save(f"{OUT}/foto-m.webp", quality=70, method=6)
small = np.asarray(graded.resize((MASK, MASK), Image.BOX)).astype(np.float32)

# Buildings, one per Catastro part. Tiles repeat the parts that cross their borders, and the
# service numbers the parts anew on each request, so the footprint is what identifies one.
parts = {}
for path in sorted(glob.glob(f"{SRC}/catastro/*.gml")):
    text = open(path, encoding="latin-1").read()
    for m in re.finditer(r"<bu-ext2d:BuildingPart (.*?)</bu-ext2d:BuildingPart>", text, re.S):
        floors = re.search(r"numberOfFloorsAboveGround>(\d+)<", m[1])
        ring = re.search(r"<gml:exterior>.*?<gml:posList[^>]*>([^<]+)<", m[1], re.S)
        if floors and ring and int(floors[1]) > 0:
            holes = re.findall(r"<gml:interior>.*?<gml:posList[^>]*>([^<]+)<", m[1], re.S)
            key = (ring[1].strip(), *sorted(h.strip() for h in holes))
            parts[key] = max(parts.get(key, 0), int(floors[1]))

# Drawn four times larger and shrunk, so edges stay smooth.
FINE = 4
blank = lambda: Image.new("L", (MASK * FINE, MASK * FINE))
shrink = lambda image: image.resize((MASK, MASK), Image.BOX)
blocks, buildings, measured = [], blank(), 0
draw = ImageDraw.Draw(buildings)
for rings, floors in sorted(parts.items()):
    shell, *holes = (np.array(r.split(), float).reshape(-1, 2) for r in rings)
    poly = Polygon(shell, holes).buffer(0).simplify(0.35)
    if poly.geom_type != "Polygon" or poly.area < 9:
        continue
    pts = np.array(poly.exterior.coords)[:-1]
    pts = np.c_[pts[:, 0] - W, N - pts[:, 1]]
    if pts.min() < 0 or pts.max() > SIZE or len(pts) > 255:
        continue
    if Polygon(pts).exterior.is_ccw:
        pts = pts[::-1]
    draw.polygon([tuple(p / 2 * FINE) for p in pts], fill=255)
    cx, cz = Polygon(pts).representative_point().coords[0]
    r, g, b = small[min(MASK - 1, int(cz / 2)), min(MASK - 1, int(cx / 2))]
    # Courtyards run the other way round, so their walls face inwards.
    courts = []
    for hole in poly.interiors:
        if Polygon(hole).area > 4 and len(hole.coords) < 256:
            q = np.array(hole.coords)[:-1]
            q = np.c_[q[:, 0] - W, N - q[:, 1]]
            courts.append(np.round((q if Polygon(q).exterior.is_ccw else q[::-1]) * 10).astype(np.uint16))
    tiled = len(pts) == 4 and not courts and floors <= 4 and poly.area < 420 and poly.area / poly.convex_hull.area > 0.97 and r > b * 1.25
    # The survey is older than some buildings, and small parts pick up their taller neighbours, so
    # only large ones, such as churches, may stand far above their floors. The rest keep 3.1 m each.
    x0, z0, x1, z1 = (int(v / 2) for v in (*pts.min(0), *(pts.max(0) + 2)))
    inside = Image.new("L", (x1 - x0, z1 - z0))
    ImageDraw.Draw(inside).polygon([(p[0] / 2 - x0, p[1] / 2 - z0) for p in pts], fill=1)
    seen = lidar["e"][z0:z1, x0:x1][np.asarray(inside)[: MASK - z0, : MASK - x0] > 0]
    seen = seen[seen > 1.5]
    tall = floors * 3.1
    if len(seen) >= 4 and floors * 2.2 < np.median(seen) < (floors * 3.1 + 14 if poly.area > 250 else floors * 4.2):
        tall = float(np.mean(np.sort(seen)[len(seen) // 4 : len(seen) - len(seen) // 4]))
        measured += 1
    blocks.append((floors, tiled, round(tall * 4), np.round(pts * 10).astype(np.uint16), courts))

# Water and roads, in the same pixels as the building mask.
to_utm = Transformer.from_crs(4326, 25830, always_xy=True)
water, roads = blank(), blank()
dw, dr = ImageDraw.Draw(water), ImageDraw.Draw(roads)


def pixels(geometry):
    x, y = to_utm.transform([p["lon"] for p in geometry], [p["lat"] for p in geometry])
    return [((a - W) / 2 * FINE, (N - b) / 2 * FINE) for a, b in zip(x, y)]


def stroke(d, pts, width):
    d.line(pts, fill=255, width=round(width / 2 * FINE), joint="curve")


WIDTHS = {"motorway": 13, "trunk": 13, "primary": 11, "secondary": 10, "tertiary": 9, "track": 4, "path": 2, "footway": 3, "steps": 3}
for e in json.load(open(f"{SRC}/osm.json"))["elements"]:
    t = e.get("tags", {})
    for g in [e] if "geometry" in e else [m for m in e.get("members", []) if m.get("role") == "outer" and "geometry" in m]:
        pts = pixels([p for p in g["geometry"] if p])
        if t.get("natural") == "water" and len(pts) > 2:
            dw.polygon(pts, fill=255)
        elif t.get("waterway") == "river":
            stroke(dw, pts, 26)
        elif "railway" in t and t["railway"] == "rail":
            stroke(dr, pts, 9)
        elif "highway" in t and t.get("tunnel") != "yes":
            stroke(dr, pts, WIDTHS.get(t["highway"].replace("_link", ""), 7))
water, roads, buildings = shrink(water), shrink(roads), shrink(buildings)
Image.merge("RGB", (water.filter(ImageFilter.GaussianBlur(0.8)), roads, buildings)).save(f"{OUT}/mapa.png", optimize=True)

# Trees: the peaks of the vegetation survey that are still green in the photo, then the small
# orchard trees it missed, wherever the photo is dark and green.
r, g, b = (ndimage.uniform_filter(small[..., i], 3) for i in range(3))
free = ~ndimage.binary_dilation((np.asarray(water) > 90) | (np.asarray(buildings) > 90), iterations=1)
crowns = lidar["v"] + rng.uniform(0, 0.5, lidar["v"].shape)
peaks = (lidar["v"] >= 2) & (crowns == ndimage.maximum_filter(crowns, 4)) & (g > r * 0.98) & (g < 150) & free
trees = [(round(j * 20 + rng.uniform(0, 20)), round(i * 20 + rng.uniform(0, 20)), round(min(25, lidar["v"][i, j]) * 10)) for i, j in zip(*np.nonzero(peaks))]
green = (g > r * 1.02) & (g > b * 1.12) & (g < 125) & free & (np.asarray(roads) < 90) & (ndimage.maximum_filter(lidar["v"], 5) < 2)
surveyed = len(trees)
for z in range(4, SIZE - 4, 10):
    for x in range(4, SIZE - 4, 10):
        px, pz = x + rng.uniform(0, 9), z + rng.uniform(0, 9)
        if green[min(MASK - 1, int(pz / 2)), min(MASK - 1, int(px / 2))]:
            trees.append((round(px * 10), round(pz * 10), round(rng.uniform(24, 38))))

heads = np.array([[f, int(t), len(p), len(c), min(255, h)] for f, t, h, p, c in blocks], np.uint8)
courts = np.array([len(q) for *_, c in blocks for q in c], np.uint8)
corners = np.concatenate([q for *_, p, c in blocks for q in (p, *c)])
data = [
    ("height", np.round(height * 50).astype(np.uint16)),
    ("corners", corners),
    ("trees", np.array(trees, np.uint16)),
    ("heads", heads),
    ("courts", courts),
]
meta = json.dumps({k: [a.dtype.name, a.size] for k, a in data}).encode()
meta += b" " * (-(len(meta) + 4) % 4)
raw = len(meta).to_bytes(4, "little") + meta
for _, a in data:
    raw += a.tobytes()
    raw += b"\0" * (-len(raw) % 4)
with open(f"{OUT}/mapa.bin.gz", "wb") as f:
    f.write(gzip.compress(raw, 9, mtime=0))
print(len(blocks), "buildings,", len(courts), "courtyards,", len(corners), "corners,", int(heads[:, 1].sum()), "tiled,", measured, "measured,", heads[:, 0].max(), "floors max,", len(trees), "trees,", surveyed, "surveyed, height", height.min(), height.max())
