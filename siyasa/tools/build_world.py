"""Builds public/mundo.bin.gz: the excavated quarter of Siyâsa, the rest of the town and the hill.

    python build_world.py <317_01.pdf> <terrain.tif> <river.json> <public dir>

The excavated walls, rooms and levels are archaeological data (see rooms.py). What stood above the
preserved height (roofs, upper windows, plaster) follows the published reconstruction of house 10,
and the houses outside the dig are invented to fill the area that the survey found built up.
"""
import gzip
import json
import sys

import numpy as np
import shapely
import tifffile
from pyproj import Transformer
from scipy import ndimage
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box
from shapely.ops import unary_union

import regions as rg
import town
from bake import bake
from mesh import *
from mesh import geo, noise, rng, tiles
from plan import layers, paving, walls
from regions import R, X0, Z0, ij, polygons

PDF, DEM, RIVER, OUT = sys.argv[1:5]
E0, N0 = 638089.5, 4232023.6  # ETRS89 / UTM 30N of the world origin
# ---------------------------------------------------------------- ground
dem = tifffile.imread(DEM).astype(float)
dem = ndimage.gaussian_filter(dem, 1.2)


def mdt(x, z):
    e, n = E0 + np.asarray(x, float), N0 - np.asarray(z, float)
    q = np.stack([np.ravel((4234500 - n) / 5 - 0.5), np.ravel((e - 636200) / 5 - 0.5)])
    return ndimage.map_coordinates(dem, q, order=1, mode="nearest").reshape(np.shape(x))


DATUM = float(mdt(-15, -5))
lay = layers(PDF)
W, G, opened = rg.open_up(rg.close(walls(lay)), paving(PDF))
print("doorways", {k: sum(o[0] == k for o in opened) for k in ("wider", "new", "still narrow", "no way in")})
L, HH, UNDER = G.label, G.height, G.under
FUERA, CALLE = G.ids("fuera")[0], G.ids("calle")[0]
print("rooms", len(G.rooms), "doors", len(G.door))

is_street = np.isin(L, [CALLE] + G.ids("cobertizo", "corral"))
near_in = ndimage.distance_transform_edt(~G.inside, return_distances=True, return_indices=True)
built_d = near_in[0] * R
deep_in = ndimage.distance_transform_edt(G.inside | G.wall) * R
to_street = is_street[tuple(near_in[1])].astype(float)
# Away from the houses the nearest level changes abruptly, so blend it over a couple of metres.
soft_street, soft_level = (ndimage.gaussian_filter(v, 1.6 / R, mode="nearest") for v in (to_street, UNDER))


# Where a street runs out into open ground, the ground starts at the street and eases away from it.
spill, reached = np.zeros(L.shape), is_street.copy()
for _ in range(int(3.5 / R)):
    reached = ndimage.binary_dilation(reached, mask=is_street | (L == FUERA))
    spill += reached
spill = ndimage.gaussian_filter(spill / int(3.5 / R), 0.2 / R)
street_level = ndimage.gaussian_filter(UNDER[tuple(ndimage.distance_transform_edt(~is_street, return_distances=False, return_indices=True))], 0.3 / R)
solid_or_floor = G.inside | G.wall


def worn(x, z):
    """Ground trodden by those who come and go from the street."""
    a, b = ij(x, z)
    return np.where((x > X0) & (x < X0 + 78) & (z > Z0) & (z < Z0 + 66), spill[a, b], 0)


def built(x, z):
    """Where a floor or a wall of the quarter stands, so that no terrain is needed."""
    a, b = ij(x, z)
    return solid_or_floor[a, b] & (x > X0 + 0.1) & (x < X0 + 77.9) & (z > Z0 + 0.1) & (z < Z0 + 65.9)


def ground(x, z):
    """Final height of the terrain, tied to the streets of the quarter."""
    x, z = np.asarray(x, float), np.asarray(z, float)
    base = mdt(x, z) - DATUM
    base = base + (noise(x, z, 7, 1) - 0.5) * 0.9 + (noise(x, z, 2.3, 2) - 0.5) * 0.35
    a, b = ij(x, z)
    dx = np.maximum(np.maximum(X0 - x, x - (X0 + 78)), 0); dz = np.maximum(np.maximum(Z0 - z, z - (Z0 + 66)), 0)
    d = built_d[a, b] + np.hypot(dx, dz)
    k = np.clip(d / 2, 0, 1)
    street = to_street[a, b] * (1 - k) + soft_street[a, b] * k
    level = UNDER[a, b] * (1 - k) + soft_level[a, b] * k
    w = np.exp(-(d / 9) ** 2)
    st = base * (1 - w) + level * w
    wc = np.exp(-(d / 5) ** 2)
    cliff = base * (1 - wc) + np.minimum(base, level - 1.4) * wc
    out = st * street + cliff * (1 - street)
    near = np.where(np.hypot(dx, dz) > 0, 0, np.clip(spill[a, b] * 2, 0, 1)); near = near * near * (3 - 2 * near)
    out = out * (1 - near) + (street_level[a, b] + 0.025) * near  # just over the edge of the street, to hide it
    # Under the floors the terrain sinks out of sight, but not right at their edge.
    return np.where(d <= 0.0, level - 0.03 - 0.4 * np.clip(deep_in[a, b] / 0.8 - 0.4, 0, 1), out)


def ray(x, z):
    a, b = ij(x, z)
    return a, b


# ---------------------------------------------------------------- roofs
houses = {}
for i, r in enumerate(G.rooms):
    if r["house"] and r["covered"]:
        houses.setdefault(r["house"], []).append(i)
wall_or_free = G.wall
uncovered = np.isin(L, [i for i, r in enumerate(G.rooms) if not r["covered"]])
mask = {}
for h, ids in houses.items():
    m = np.isin(L, ids)
    mask[h] = m
for o in G.door:  # the thickness of a doorway belongs to the house it leads into
    ra, rb = G.rooms[o["a"]], G.rooms[o["b"]]
    cov = ra if ra["covered"] else rb if rb["covered"] else None
    if cov is None or not cov["house"]:
        continue
    t, n = o["t"] * (o["w"] / 2 + 0.05), o["n"] * (o["th"] / 2 + 0.03)
    q = rg.fill([Polygon([o["c"] + t + n, o["c"] + t - n, o["c"] - t - n, o["c"] - t + n])])
    o["mask"] = q
    mask[cov["house"]] |= q & ~G.wall & ~(np.isin(L, [i for i, r in enumerate(G.rooms) if r["covered"] and r["house"] != cov["house"]]))

info = {}
for h, ids in houses.items():
    pat = [i for i, r in enumerate(G.rooms) if r["house"] == h and r["kind"] == "patio"]
    lvl = max(G.rooms[i]["level"] for i in pat) if pat else -6.6
    p = max(polygons(L == pat[0]), key=lambda q: q.area).convex_hull if pat else Point(*G.rooms[ids[0]]["at"]).buffer(0.5)
    e = 0.05
    while len(p.exterior.coords) > 6:
        p = p.simplify(e); e += 0.05
    info[h] = dict(eave=lvl + 5.05 + rng.uniform(-0.15, 0.25), patio=shapely.geometry.polygon.orient(p.convex_hull), level=lvl)
owner = np.zeros(L.shape, int)
for h in sorted(houses, key=lambda h: info[h]["eave"]):
    m = ndimage.binary_closing(mask[h], iterations=3) & ~(uncovered & ~mask[h])
    owner[m & ~G.wall] = h
    owner[(ndimage.distance_transform_edt(~mask[h]) * R < 1.0) & G.wall] = h
for h in houses:
    owner[mask[h]] = h

gx, gz = X0 + (np.arange(rg.W) + 0.5) * R, Z0 + (np.arange(rg.H) + 0.5) * R
GX, GZ = np.meshgrid(gx, gz)
roof = np.full(L.shape, -99.0)
for h, f in info.items():
    c = np.array(f["patio"].exterior.coords)
    f["edges"] = [(np.array([-(b - a)[1], (b - a)[0]]) / -np.hypot(*(b - a)), a) for a, b in zip(c[:-1], c[1:])]
    m = owner == h
    dist = np.max([(GX[m] - a[0]) * n[0] + (GZ[m] - a[1]) * n[1] for n, a in f["edges"]], 0)
    deep = np.percentile(dist, 97)
    f["fold"] = 99.0 if deep < 4.2 else max(2.4, deep * 0.55)
    roof[m] = f["eave"] + SLOPE * np.where(dist < f["fold"], dist, 2 * f["fold"] - dist)
    f["top"] = float(np.percentile(roof[m], 98))


def roof_at(h, x, z):
    f = info[h]
    d = np.max([(x - a[0]) * n[0] + (z - a[1]) * n[1] for n, a in f["edges"]], 0)
    return f["eave"] + SLOPE * np.where(d < f["fold"], d, 2 * f["fold"] - d)


for h, f in info.items():
    m = owner == h
    other = (owner != h) & (owner > 0)
    eaves = ndimage.binary_dilation(m, iterations=int(0.32 / R)) & ~other & ~(G.wall & ~m)
    eaves |= ndimage.binary_dilation(m, iterations=2) & ~other
    for p in polygons(eaves, 0.07):
        if p.area > 0.3:
            lay_roof(p.buffer(0), f["edges"], f["fold"], f["eave"])
            skirt(p, lambda x, z, h=h: roof_at(h, x, z) + 0.05, 0.1, WOOD, hag=9)

# ---------------------------------------------------------------- floors
ceil = np.full(L.shape, -99.0)
for i, r in enumerate(G.rooms):
    if not r["covered"]:
        continue
    m = L == i
    if not m.any():
        continue
    if r["kind"] in ("salon", "alcoba"):
        c = r["level"] + 4.15
    elif r["kind"] == "cobertizo":
        c = HH[m].max() + r["clear"]
    else:
        c = HH[m].max() + 2.5
    r["ceil"] = float(min(c, info[r["house"]]["eave"] + 0.02))
    ceil[m] = r["ceil"]

pools = [  # sunken basins of houses 9 and 6 as drawn
    (9, Polygon([(432, 1035), (492, 1020), (509, 1072), (450, 1090)])), (6, Polygon([(728, 570), (797, 560), (801, 622), (733, 632)]))]
pools = [(h, shapely.transform(p, lambda c: np.stack(rg.uv(c[:, 0], c[:, 1]), 1))) for h, p in pools]
holes = {h: p for h, p in pools}

for i, r in enumerate(G.rooms):
    if r["kind"] in ("fuera", "calle", "cobertizo"):
        continue
    m = L == i
    mat = {"patio": FLOOR, "establo": DIRT, "corral": DIRT, "letrina": STONE}.get(r["kind"], FLOOR)
    grown = ndimage.binary_dilation(m, iterations=3) & ((L == i) | G.wall)
    for lv in np.unique(np.round(HH[m], 3)):
        lm = grown & (np.abs(np.where(m, HH, lv) - lv) < 0.002)
        if len(np.unique(np.round(HH[m], 3))) > 1:
            lm = ndimage.binary_dilation(m & (np.abs(HH - lv) < 0.002), iterations=2) & (m & (HH <= lv + 0.002) | G.wall)
        for p in polygons(lm, 0.035):
            if r["kind"] == "patio" and r["house"] in holes:
                p = p.difference(holes[r["house"]])
            flat(p, float(lv), 0.4, mat)
            skirt(p, float(lv), 0.42, mat)
    if r["covered"]:
        for p in polygons(grown, 0.05):
            flat(p, r["ceil"], 0.6, WOOD if r["kind"] not in ("establo", "letrina") else EARTH, up=False)
            # Beams across the short side.
            q = p.minimum_rotated_rectangle
            c = np.array(q.exterior.coords)[:4]
            u, v = c[1] - c[0], c[2] - c[1]
            if np.hypot(*u) < np.hypot(*v):
                u, v, c0 = v, -u, c[1]
            else:
                c0 = c[0]
            n = int(np.hypot(*u) / 0.52)
            for k in range(n):
                a = c0 + u * (k + 0.5) / max(n, 1)
                line = LineString([a, a + v]).intersection(p)
                for s in getattr(line, "geoms", [line]):
                    if s.geom_type == "LineString" and s.length > 0.4:
                        A, B = np.array(s.coords[0]), np.array(s.coords[-1])
                        beam([A[0], r["ceil"] - 0.06, A[1]], [B[0], r["ceil"] - 0.06, B[1]], 0.1 + rng.uniform(0, .03), 0.13, WOOD)
for h, p in pools:
    y = info[h]["level"]
    deep = 0.55 if h == 9 else 0.3
    flat(p, y - deep, 0.3, FLOOR if h == 9 else DIRT)
    c = np.array(shapely.geometry.polygon.orient(p).exterior.coords)
    for a, b in zip(c[:-1], c[1:]):
        add(FLOOR, quad([a[0], y, a[1]], [a[0], y - deep, a[1]], [b[0], y - deep, b[1]], [b[0], y, b[1]]), np.zeros((2, 3)))

st = np.isin(L, [CALLE] + G.ids("cobertizo"))
hsm = UNDER[tuple(ndimage.distance_transform_edt(~st, return_distances=False, return_indices=True))]  # past its edge a street stays level
def street_h(x, z):
    a, b = (np.asarray(z) - Z0) / R - 0.5, (np.asarray(x) - X0) / R - 0.5
    return ndimage.map_coordinates(hsm, [a, b], order=1, mode="nearest") + (noise(x, z, 0.9, 5) - 0.5) * 0.05
for p in polygons(ndimage.binary_dilation(st, iterations=4) & (st | G.wall | (L == FUERA)), 0.04):
    flat(p, street_h, 0.25, DIRT, smooth=True)
    skirt(p, street_h, 1.2, DIRT, normal=[0, 1, 0])  # lit like the street, so that its edge does not draw a line
for i in G.ids("cobertizo"):
    r = G.rooms[i]
    for p in polygons(ndimage.binary_dilation(L == i, iterations=3), 0.05):
        flat(p, r["ceil"], 0.5, WOOD, up=False)
        c = np.array(p.minimum_rotated_rectangle.exterior.coords)[:4]
        u, v = c[1] - c[0], c[2] - c[1]
        # Beams span the street, wall to wall: across the direction the street runs.
        along = np.array([0.12, 1.0]) if r["at"][1] < -8 else np.array([1.0, -0.2])
        if abs(u @ along) / np.hypot(*u) < abs(v @ along) / np.hypot(*v):
            u, v, c0 = v, -u, c[1]
        else:
            c0 = c[0]
        n = int(np.hypot(*u) / 0.4)
        for k in range(n):
            s = LineString([c0 + u * (k + 0.5) / n, c0 + u * (k + 0.5) / n + v]).intersection(p)
            if s.geom_type == "LineString" and s.length > 0.4:
                A, B = np.array(s.coords[0]), np.array(s.coords[-1])
                beam([A[0], r["ceil"] - 0.08, A[1]], [B[0], r["ceil"] - 0.08, B[1]], 0.14, 0.17, WOOD)

# ---------------------------------------------------------------- walls
FREE_WALL = 2.3
wall_top = np.where(roof > -90, roof + 0.02, UNDER + FREE_WALL)
open_cell = ndimage.distance_transform_edt(L < 0, return_distances=False, return_indices=True)
near_wall = ndimage.distance_transform_edt(~G.wall, return_distances=False, return_indices=True)
# Where two houses or a yard wall meet, a short stretch would be left lower than both sides: a black slit.
spot = np.hypot(*np.mgrid[-0.9:0.901:R, -0.9:0.901:R]) <= 0.9
full = ndimage.grey_dilation(np.where(G.wall, wall_top, -99.0), footprint=spot)
full = ndimage.grey_erosion(np.where(G.wall, full, 99.0), footprint=spot)
piece = np.where(G.wall, np.where(full > wall_top + 0.15, 1000, owner), -1)  # whose height each bit of wall has
wall_top = np.maximum(wall_top, full)
wall_top = wall_top[tuple(near_wall)]
free_owner = owner[tuple(near_wall)]
for w in W:
    w = shapely.geometry.polygon.orient(w, -1)  # clockwise in (x, z)
    for ring in [w.exterior, *w.interiors]:
        c = np.array(ring.coords)[:, :2]
        for a, b in zip(c[:-1], c[1:]):
            ln = np.hypot(*(b - a))
            if ln < 1e-3:
                continue
            t = (b - a) / ln
            out = np.array([-t[1], t[0]])  # outside of the wall
            along = a + t * np.arange(0.02, ln, 0.05)[:, None] - out * 0.08
            tops = wall_top[ij(along[:, 0], along[:, 1])]
            jumps = 0.045 + 0.05 * np.nonzero(np.abs(np.diff(tops)) > 0.15)[0]  # also cut where the wall changes height
            cuts = np.sort(np.concatenate([np.linspace(0, ln, max(1, int(np.ceil(ln / 0.4))) + 1), jumps]))
            for s0, s1 in zip(cuts[:-1], cuts[1:]):
                if s1 - s0 < 1e-3:
                    continue
                p, q = a + t * s0, a + t * s1
                mid = (p + q) / 2
                r = -1
                for off in (0.07, 0.12, 0.18):
                    ia = ij(*(mid + out * off))
                    if L[ia] >= 0:
                        r = L[ia]; break
                if r < 0:  # tight corners look onto more wall
                    ia = ij(*(mid + out * 0.07)); ia = open_cell[0][ia], open_cell[1][ia]
                    r = L[ia]
                room = G.rooms[r]
                wi = ij(*(mid - out * 0.08))
                top = float(wall_top[wi])
                kind = room["kind"]
                if kind == "fuera":
                    lo = [float(ground(*(p + out * 0.6))) - 1.2, float(ground(*(q + out * 0.6))) - 1.2]
                    fl = float(UNDER[wi])
                    lo = [min(v, fl - 0.35, top - 0.05) for v in lo]
                    strip(p, q, lo, [min(fl - 0.3, top)] * 2, fl - 9, STONE)
                    strip(p, q, [min(fl - 0.3, top)] * 2, [top, top], fl - 3, EXT)
                    continue
                fl = float(HH[ia] if HH[ia] > -90 else UNDER[ia])
                if not room["covered"]:
                    strip(p, q, [fl - 0.45] * 2, [top, top], fl, PATIO if kind == "patio" else EXT)
                else:
                    c1 = room["ceil"]
                    strip(p, q, [fl - 0.45] * 2, [c1 + 0.03] * 2, fl, EARTH if kind == "establo" else INT)
                    mine = roof[ia] if roof[ia] > -90 else c1
                    if top > mine + 0.15:  # a taller neighbour shows above this roof
                        strip(p, q, [mine - 0.1] * 2, [top, top], mine - 3, EXT)

# The tops of the walls that no roof covers, a storey at a time so that no top hangs down to a lower one.
bare = G.wall & (wall_top > roof + 0.15)
for lv in np.unique(np.floor(wall_top[bare] / 0.8)):
    m = bare & (np.floor(wall_top / 0.8) == lv)
    own = ndimage.distance_transform_edt(~m, return_distances=False, return_indices=True)
    for p in polygons(ndimage.binary_dilation(m, iterations=1) & bare, 0.03):
        if p.area > 0.005:
            flat(p, lambda x, z: wall_top[own[0][ij(x, z)], own[1][ij(x, z)]], 0.5, EXT)

# Inside a wall that two houses share, the taller one stands over the lower: that step needs a face too.
for h in np.unique(piece[piece >= 0]):
    for w in polygons(piece == h, 0.03):
        w = shapely.geometry.polygon.orient(w, -1)
        for ring in [w.exterior, *w.interiors]:
            c = np.array(ring.coords)[:, :2]
            for a, b in zip(c[:-1], c[1:]):
                ln = np.hypot(*(b - a))
                if ln < 1e-3:
                    continue
                k = max(1, int(np.ceil(ln / 0.3)))
                t = (b - a) / ln
                out = np.array([-t[1], t[0]])
                for i in range(k):
                    p, q = a + (b - a) * i / k, a + (b - a) * (i + 1) / k
                    far, here = ij(*((p + q) / 2 + out * 0.08)), ij(*((p + q) / 2 - out * 0.08))
                    if G.wall[far] and wall_top[here] > wall_top[far] + 0.12:
                        strip(p - t * 0.1, q + t * 0.1, [float(wall_top[far]) - 0.15] * 2, [float(wall_top[here])] * 2, float(wall_top[far]) - 3, EXT)


# ---------------------------------------------------------------- arches
def lobes(w, h, spring, n=9, pointed=0.12):
    """Outline of a polylobed arch, like the window of house 10."""
    t = np.linspace(0, np.pi, n + 1)
    ex = lambda a: np.array([-np.cos(a) * w / 2, spring + (h - spring) * (np.sin(a) ** 0.85) * (1 + pointed * np.exp(-((a - np.pi / 2) / 0.35) ** 2)) / (1 + pointed)])
    pts = [np.array([-w / 2, -5]), np.array([-w / 2, spring])]
    for i in range(n):
        a, b = ex(t[i]) * [0.93, 1], ex(t[i + 1]) * [0.93, 1]
        m, d = (a + b) / 2, b - a
        o = np.array([-d[1], d[0]])
        o = o if o @ (m - [0, spring]) > 0 else -o
        for u in np.linspace(0, np.pi, 8):
            pts.append(m - d / 2 * np.cos(u) + o * 0.42 * np.sin(u))
    pts += [np.array([w / 2, spring]), np.array([w / 2, -5])]
    return Polygon(pts).buffer(0)


def flat_top(w, h, corbel=0.0):
    p = Polygon([(-w / 2, -5), (w / 2, -5), (w / 2, h), (-w / 2, h)])
    if corbel:
        for s in (-1, 1):  # stepped, scrolled plaster brackets under the beam
            x = lambda u: s * (w / 2 - u)
            p = p.difference(Polygon([(x(-.1), h + .1), (x(corbel), h + .1), (x(corbel), h - 0.1), (x(corbel * .8), h - .1), (x(corbel * .74), h - .2), (x(corbel * .45), h - .22),
                                      (x(corbel * .38), h - .34), (x(corbel * .2), h - .42), (x(corbel * .16), h - .56), (x(0), h - .62), (x(-.1), h - .62)]))
    return p


def sebka(w, y0, y1, cellw=0.30):
    """The openwork net of lobed rhombuses of the south portico of house 10."""
    hh = cellw * 1.55
    lines = []
    ys = np.linspace(y0 - hh, y1 + hh, int((y1 - y0 + 2 * hh) / 0.016))
    for k in range(-1, int(w / cellw) + 2):
        for s in (1, -1):
            ph = ys / hh * 2 * np.pi
            tri = np.arcsin(np.clip(np.sin(ph / 2), -1, 1)) / (np.pi / 2)
            x = -w / 2 + k * cellw + s * tri * cellw / 2 + 0.022 * np.sin(ph * 5) * s
            lines.append(LineString(np.stack([x, ys], 1)).buffer(0.017, quad_segs=1))
    # A palmette hangs inside each rhombus.
    for k in range(-1, int(w / cellw) + 2):
        for j in range(int((y1 - y0) / (hh / 2)) + 2):
            cx, cy = -w / 2 + (k + (j % 2) * 0.5) * cellw, y0 + j * hh / 2
            for s in (-1, 1):
                a = np.linspace(0, 1, 9)
                lines.append(LineString(np.stack([cx + s * 0.055 * np.sin(a * np.pi) * (1 + .5 * a), cy - 0.11 + a * 0.2], 1)).buffer(0.012, quad_segs=1))
            lines.append(LineString([(cx, cy - 0.22), (cx, cy + .1)]).buffer(0.009, quad_segs=1))
    frame = box(-w / 2, y0, w / 2, y1)
    net = unary_union(lines).intersection(frame).union(frame.difference(frame.buffer(-0.035)))
    return net


portals, leaves, windows = [], [], []
RICH = {6, 10, 4, 1, 9, 5, 14, 12, 3, 7, 16}  # houses whose carved plaster was found
for o in G.door:
    a, b = G.rooms[o["a"]], G.rooms[o["b"]]
    c, t, n, w = o["c"], o["t"], o["n"], o["w"]
    kinds = {a["kind"], b["kind"]}
    base = o["floor"]
    th = o["th"] if o["th"] > 0.12 else 0.32
    cov = [r for r in (a, b) if r["covered"]]
    house = (cov or [a])[0]["house"] or b["house"]
    if len(cov) == 2:
        top = max(a["ceil"], b["ceil"]) + 0.1
    elif cov:
        top = float(roof_at(cov[0]["house"], *c)) - 0.02
    else:
        top = base + 2.75
    room_for = min([r["ceil"] for r in cov] + [top]) - base - 0.12
    # The wall over a doorway is as tall as the wall beside it, or a slit opens above the lintel.
    top = max(top, min(float(wall_top[ij(*(c + t * s * (w / 2 + 0.2)))]) for s in (-1, 1)) - 0.04)
    street = "calle" in kinds or "cobertizo" in kinds
    rich = house in RICH
    trim = STUCCO
    hang = None
    if "fuera" in kinds and "cobertizo" not in kinds:
        if "calle" in kinds:
            continue
        sill = 0.85  # the belvedere of house 6 looks over the cliff
        op = lobes(w - 0.1, 2.5, 1.7).intersection(box(-9, sill, 9, 9)) if w < 3 else flat_top(w, 2.5, .4).intersection(box(-9, sill, 9, 9))
        windows.append((c, t, n, w, base))
    elif "cobertizo" in kinds:
        op = flat_top(w + 0.02, room_for + 0.02)
        th = 0.42
    elif street and len(cov) + ("patio" in kinds) + ("corral" in kinds) >= 1 and w < 2.2:
        op = flat_top(w, min(2.0, room_for)); trim = WOOD
        if len(cov) and w < 1.6:
            leaves.append((c, t, n, w, base, min(2.0, room_for), th, a["kind"] not in ("calle", "cobertizo")))
    elif street:
        continue
    elif kinds == {"patio", "salon"} or kinds == {"salon", "portico"}:
        h = min(2.9 if rich else 2.4, room_for + 1.4)
        op = lobes(w, h, h * 0.66) if rich and house in (10, 6, 1, 4) else horseshoe(w, h, h * 0.62)
    elif "alcoba" in kinds:
        h = min(3.1, max(2.0, room_for)) if w > 0.8 else 2.1
        op = lobes(w, h, h * 0.62, 13) if rich else horseshoe(w, h, h * 0.6)
    elif "portico" in kinds and ("patio" in kinds):
        if w > 1.45:
            op = flat_top(w, min(2.35, room_for), 0.42)
        elif house == 10:
            op = lobes(w, min(2.2, room_for), 1.45)
        else:
            op = horseshoe(w, min(2.2, room_for), 1.4)
    elif len(cov) == 2:
        op = flat_top(w, min(1.95, room_for)); trim = WOOD
    else:
        h = min(2.05, room_for)
        op = horseshoe(w, h, 1.25) if w < 1.1 else flat_top(w, h, 0.2)
    solid = box(-w / 2 - 0.12, max(o["low"], base - 2.5) - 0.4, w / 2 + 0.12, top).buffer(0)
    face = solid.difference(shapely.affinity.translate(op, 0, base))
    # House 10 kept its two openwork panels over the side arches of the south portico.
    if house == 10 and kinds == {"patio", "portico"}:
        y0, y1 = base + 2.62, min(base + 4.75, top - 0.25)
        if w > 1.45:
            face = face.difference(shapely.affinity.translate(flat_top(w, y1 - base, 0.45).intersection(box(-9, 2.62, 9, 9)), 0, base))
        else:
            arch = shapely.affinity.translate(lobes(w - 0.06, 1.35, 0.75).intersection(box(-9, 0.0, 9, 9)), 0, y0)
            face = face.difference(box(-w / 2, y0, w / 2, y1))
            net = sebka(w, y0, y1).union(arch.buffer(0.05).intersection(box(-w / 2, y0, w / 2, y1))).difference(arch)
            block(c, t, n, net, 0.11, base, STUCCO, hag=3, cell=0.5)
        for u in np.arange(-w / 2 + 0.06, w / 2, 0.11):  # balustrade
            p = c + t * u
            beam([p[0], y0, p[1]], [p[0], y0 + 0.85, p[1]], 0.035, 0.035, WOOD)
        p, q = c - t * w / 2, c + t * w / 2
        beam([p[0], y0 + 0.87, p[1]], [q[0], y0 + 0.87, q[1]], 0.07, 0.06, WOOD)
    outer = EXT if street else PATIO if "patio" in kinds else INT
    block(c, t, n, face, th + 0.015, base, outer, side=INT)
    if trim == STUCCO and "fuera" not in kinds and w > 0.6 and "cobertizo" not in kinds:
        # A raised plaster band follows the arch, inside a square frame.
        moved = shapely.affinity.translate(op, 0, base)
        keep = box(-w / 2 - 0.1, base + 1.0, w / 2 + 0.1, top - 0.03)
        band = moved.buffer(0.055).difference(moved).intersection(keep)
        ht = moved.bounds[3]
        fr = box(-w / 2 - 0.09, base + 1.0, w / 2 + 0.09, min(ht + 0.2, top - 0.05))
        fr = fr.difference(fr.buffer(-0.035)).difference(box(-9, base, 9, base + 1.05)).difference(moved)
        block(c, t, n, unary_union([band, fr]), th + 0.05, base, STUCCO, hag=3, cell=0.6)
    if trim == WOOD:
        for sgn in (-1, 1):
            p, q = c - t * (w / 2 + 0.16) + n * sgn * (th / 2 - 0.05), c + t * (w / 2 + 0.16) + n * sgn * (th / 2 - 0.05)
            y = op.bounds[3] + base + 0.055
            beam([p[0], y, p[1]], [q[0], y, q[1]], 0.14, 0.12, WOOD)
    portals.append(o)

for c, t, n, w, base, h, th, flip in leaves:  # plank doors, standing open against the wall inside
    s = -1 if flip else 1
    hinge = c + t * (w / 2 - 0.03) + n * s * -(th / 2 - 0.04)
    d = -n * s * 0.985 + t * 0.17
    e = np.array([-d[1], d[0]])
    m = hinge + d * w / 2
    k = max(3, round(w / 0.17))
    for i in range(k):
        x = (i + 0.5) / k * w - w / 2
        block(m + d * x, d, e, box(-w / k / 2 + 0.003, base + 0.03, w / k / 2 - 0.003, base + h - 0.04), 0.04, base, WOOD, hag=2, cell=1.2)
    for y in (0.35, h - 0.4):
        block(m, d, e, box(-w / 2 + .03, base + y - .05, w / 2 - .03, base + y + .05), 0.075, base, WOOD, hag=2, cell=1.2)

# Upper windows over the patios: paired arches behind a wooden lattice.
for h, f in info.items():
    c = np.array(f["patio"].exterior.coords)
    pid = [i for i, r in enumerate(G.rooms) if r["house"] == h and r["kind"] == "patio"]
    if not pid:
        continue
    for a, b in zip(c[:-1], c[1:]):
        ln = np.hypot(*(b - a))
        if ln < 2.2 or h == 10 and (a + b)[1] / 2 > c[:, 1].mean() + 1:
            continue
        t = (b - a) / ln
        nn = np.array([-t[1], t[0]])
        mid = (a + b) / 2 + t * rng.uniform(-0.3, 0.3)
        nn = nn if nn @ (c.mean(0) - mid) > 0 else -nn
        # Find the real wall face behind the straightened patio edge.
        s = [x for x in np.arange(1.2, -1.6, -0.03) if G.wall[ij(*(mid + nn * x))]]
        if not s or any(not G.wall[ij(*(mid + t * u + nn * (s[0] - 0.12)))] for u in (-0.5, 0.5)):
            continue
        p = mid + nn * (s[0] + 0.065)  # clear of the uneven wall
        wd, y = 0.62, f["level"] + 2.95
        one = shapely.affinity.translate(lobes(wd, 1.25, 0.72, 9).intersection(box(-9, 0, 9, 9)), 0, y)
        two = unary_union([shapely.affinity.translate(one, s2 * (wd / 2 + 0.05), 0) for s2 in (-1, 1)])
        fr = box(-wd - 0.17, y - 0.1, wd + 0.17, y + 1.5)
        block(p, t, nn, fr.difference(two), 0.09, y, STUCCO, hag=3, cell=0.5)
        block(p - nn * 0.035, t, nn, two.buffer(0.02), 0.01, y, DARK, hag=3, cell=3, rim=False, back=False)
        bars = [LineString([(x - 1.5, y - 0.2), (x + 1.5, y + 2.8)]).buffer(0.012) for x in np.arange(-2.6, 2.6, 0.11)]
        bars += [LineString([(x + 1.5, y - 0.2), (x - 1.5, y + 2.8)]).buffer(0.012) for x in np.arange(-2.6, 2.6, 0.11)]
        block(p - nn * 0.012, t, nn, unary_union(bars).intersection(two), 0.02, y, WOOD, hag=3, cell=3, rim=False, back=False)

print("quarter", {k: sum(len(x[0]) for x in v) for k, v in geo.items()}, "tiles", len(tiles))

# ---------------------------------------------------------------- the rest of the town
T = town.build(ground, built, worn, mdt, DATUM, RIVER, (E0, N0), rg.fill)

# ---------------------------------------------------------------- lamps
lamps = []
for i, r in enumerate(G.rooms):
    if r["kind"] in ("salon", "cocina", "portico", "cobertizo", "alcoba", "zaguan") and (L == i).sum() * R * R > 2.2:
        a, b = np.nonzero(L == i)
        d = ndimage.distance_transform_edt(L == i)
        k = np.argmax(d); q = np.unravel_index(k, d.shape)
        x, z = X0 + (q[1] + 0.5) * R, Z0 + (q[0] + 0.5) * R
        y = float(HH[q]) + (2.25 if r["kind"] != "cobertizo" else 2.3)
        lamps.append([x, min(y, r["ceil"] - 0.3), z, 1.0 if r["kind"] != "cobertizo" else 1.6])
lamps += T["lamps"]

# ---------------------------------------------------------------- light
SUNS = {"alba": (78, 9), "dia": (150, 55), "tarde": (262, 16)}  # azimuth from north, elevation


def sun(az, el):
    a, e = np.radians([az, el])
    return [np.sin(a) * np.cos(e), np.sin(e), -np.cos(a) * np.cos(e)]


# Floors run on under the walls. Their light is taken from the nearest open spot instead of the inside of the wall.
open_at = ndimage.distance_transform_edt(ndimage.distance_transform_edt(~G.wall) * R < 0.1, return_distances=False, return_indices=True)


def settle(p):
    a, b = ij(p[:, 0], p[:, 2])
    ok = G.wall[a, b] | (np.hypot(open_at[0][a, b] - a, open_at[1][a, b] - b) > 0)
    ok &= (p[:, 0] > X0) & (p[:, 0] < X0 + 78) & (p[:, 2] > Z0) & (p[:, 2] < Z0 + 66)
    q = p.copy()
    q[ok, 0] = X0 + (open_at[1][a, b][ok] + 0.5) * R; q[ok, 2] = Z0 + (open_at[0][a, b][ok] + 0.5) * R
    return q


chunks = bake(geo, [sun(*v) for v in SUNS.values()], np.array(lamps), settle)

# ---------------------------------------------------------------- output
blob, parts, at = [], [], 0


def put(a):
    global at
    b = np.ascontiguousarray(a).tobytes()
    b += b"\0" * (-len(b) % 4)
    blob.append(b); at += len(b)
    return at - len(b)


for c in chunks:
    lo, hi = c["pos"].min(0), c["pos"].max(0)
    s = np.maximum(hi - lo, 1e-3)
    if c["mat"] == 20:  # patches of ground share one lattice, so that no sky shows between them
        cell = 2.0 ** (-9 if c["step"] <= 1 else -8 if c["step"] == 3 else -6)
        assert max(s) < cell * 65534
        lo, s = np.floor(lo / cell) * cell, np.full(3, cell * 65535)
    else:
        lo, s = lo.round(4), s.round(5)
    parts.append(dict(m=c["mat"], n=len(c["pos"]), i=len(c["idx"]), lo=lo.tolist(), s=s.tolist(),
                      pos=put(np.column_stack([((c["pos"] - lo) / s * 65535).round().clip(0, 65535), np.zeros(len(c["pos"]))]).astype(np.uint16)),
                      nor=put(np.column_stack([(c["nor"] * 127).round(), np.zeros(len(c["pos"]))]).astype(np.int8)),
                      li=put(c["light"]), aux=put(c["aux"]), idx=put(c["idx"].astype(np.uint32 if len(c["pos"]) > 65535 else np.uint16))))
sh = np.concatenate(shade)
sh = sh[(np.linalg.norm(np.cross(sh[:, 1] - sh[:, 0], sh[:, 2] - sh[:, 0]), axis=1) > 1e-4)]
c = sh.mean(1); size = np.where(np.hypot(c[:, 0], c[:, 2]) > 48, 70, 16)
key = size * 1000000 + np.floor(c[:, 0] / size).astype(int) * 1000 + np.floor(c[:, 2] / size).astype(int)
for k in np.unique(key):
    p, idx = np.unique(sh[key == k].reshape(-1, 3).round(3), axis=0, return_inverse=True)
    lo, hi = p.min(0), p.max(0); s = np.maximum(hi - lo, 1e-3)
    parts.append(dict(m=99, n=len(p), i=idx.size, lo=lo.round(4).tolist(), s=s.round(5).tolist(),
                      pos=put(np.column_stack([((p - lo) / s * 65535).round().clip(0, 65535), np.zeros(len(p))]).astype(np.uint16)), idx=put(idx.ravel().astype(np.uint32 if len(p) > 65535 else np.uint16))))
print("shadow casters", len(sh), "triangles")
tl = np.array(tiles)
tl = tl[np.lexsort((np.floor(tl[:, 2] / 14), np.floor(tl[:, 0] / 14)))]
# Walkable ground of the quarter: heights every 10 cm, what each cell is, and the light on people there.
sub = 2
hs = np.where(L == FUERA, ground(GX, GZ), UNDER)[::sub, ::sub]
lab = L[::sub, ::sub].copy(); lab[lab < 0] = 255
glass = rg.fill([Polygon([c + t * w / 2 + n * .2, c + t * w / 2 - n * .2, c - t * w / 2 - n * .2, c - t * w / 2 + n * .2]) for c, t, n, w, _ in windows])
clear = np.minimum(ndimage.distance_transform_edt(~(G.wall | glass)) * R, 2.5)[::sub, ::sub]  # nobody walks out of a window
from bake import probe
gxs, gzs = np.meshgrid(X0 + (np.arange(rg.W // 4) * 4 + 2) * R, Z0 + (np.arange(rg.H // 4) * 4 + 2) * R)
gy = UNDER[2::4, 2::4]
body = probe(np.stack([gxs, gy + 1.0, gzs], -1).reshape(-1, 3))
rooms = [dict(h=5 if r["house"] == 50 else r["house"], k=r["kind"], x=round(float(r["at"][0]), 2), z=round(float(r["at"][1]), 2), c=round(r.get("ceil", 99), 2)) for r in G.rooms]
head = dict(parts=parts, rooms=rooms, lamps=np.round(lamps, 2).tolist(), suns=SUNS, pools=[dict(h=h, y=info[h]["level"], deep=0.45 if h == 9 else 0.3, p=np.round(np.array(p.exterior.coords), 2).tolist()) for h, p in pools] + T["pools"],
            grid=dict(x=X0, z=Z0, r=R * sub, w=hs.shape[1], h=hs.shape[0], y=put((hs * 200).round().astype(np.int16)), l=put(lab.astype(np.uint8)), d=put((clear * 100).round().astype(np.uint8))),
            body=dict(r=R * 4, w=gxs.shape[1], h=gxs.shape[0], li=put(body)),
            tiles=dict(n=len(tl), at=put(tl.astype(np.float32))),
            doors=[[round(float(v), 2) for v in (*o["c"], *o["n"], o["w"], o["floor"])] + [o["a"], o["b"]] for o in portals], **T["head"](put))
data = json.dumps(head, separators=(",", ":")).encode()
data += b" " * (-len(data) % 4)
raw = np.array([len(data)], np.uint32).tobytes() + data + b"".join(blob)
with open(f"{OUT}/mundo.bin.gz", "wb") as f:
    f.write(gzip.compress(raw, 9))
print("written", len(raw) / 1e6, "MB raw", len(chunks), "chunks", sum(len(c["idx"]) // 3 for c in chunks), "triangles")
