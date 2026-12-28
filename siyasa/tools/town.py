"""The hill: terrain, town wall, castle, cemetery, and the invented houses around the dig.

Outlines were read off the survey plan in Navarro Palazón and Jiménez Castillo, "Algunas reflexiones
sobre el urbanismo islámico" (Artigrama 22), figure 5. That plan is about 23 degrees off north.
"""
import json

import numpy as np
import shapely
from pyproj import Transformer
from scipy import ndimage
from shapely.geometry import LineString, MultiPoint, Point, Polygon, box
from shapely.ops import unary_union, voronoi_diagram

from castle import Castle
from mesh import *
from mesh import geo, noise

SEED = 1254  # its own, so that a change in the quarter does not move every house on the hill

A = np.radians(23)


def fig(pts):
    p = (np.array(pts, float) - [1140, 985]) * 0.2857
    return np.stack([p[:, 0] * np.cos(A) - p[:, 1] * np.sin(A), p[:, 0] * np.sin(A) + p[:, 1] * np.cos(A)], 1)


TOWN = [(410, 60), (480, 60), (540, 130), (560, 230), (600, 320), (700, 420), (790, 420), (830, 490), (945, 495), (930, 640), (800, 700), (800, 740), (1040, 870), (1050, 920),
        (1240, 920), (1250, 990), (1200, 1040), (1340, 1110), (1310, 1190), (1280, 1300), (1230, 1460), (1190, 1600), (1185, 1690), (1180, 1790), (1060, 1810), (950, 1850), (745, 1910),
        (650, 1760), (520, 1640), (500, 1590), (440, 1510), (350, 1440), (320, 1340), (250, 1300), (195, 1250), (200, 1210), (375, 1130), (395, 1080), (335, 890), (340, 780), (320, 660), (240, 540), (205, 445), (360, 260), (430, 180)]
EMPTY = [[(205, 445), (350, 330), (385, 600), (320, 660), (240, 540)], [(550, 1640), (640, 1580), (790, 1730), (1000, 1660), (1180, 1680), (1180, 1790), (745, 1910)],
         [(180, 640), (640, 640), (600, 1000), (560, 1330), (180, 1360)]]  # the last one is the steep ground under the castle
WALLS = [[(430, 180), (360, 260), (205, 445), (240, 540), (320, 660), (340, 780)],
         [(195, 1250), (250, 1300), (320, 1340), (350, 1440), (440, 1510), (500, 1590), (520, 1640)],
         [(545, 1665), (650, 1760), (745, 1910), (950, 1850), (1060, 1810), (1180, 1790), (1185, 1690), (1190, 1600), (1230, 1460), (1370, 1445), (1430, 1460), (1545, 1550)]]
ROAD = [(1120, 1075), (980, 1170), (850, 1280), (760, 1390), (640, 1560), (530, 1652), (430, 1760), (400, 1900)]
CEMETERY = (1360, 1320)
WAY = ((-37, 2), (-45, -13), (-59, -25), (-54, -43), (-52, -61), (-59, -79), (-68, -97), (-84, -114), (-102, -115), (-118, -104), (-130, -86), (-141, -69), (-159, -56), (-177, -49), (-194, -53), (-212, -59), (-230, -65), (-239, -79), (-226, -91))  # roughly where the path to the castle runs, to choose the houses that open onto it
CASTLE = np.array([-236.0, -84.0])  # on the summit of the terrain model, 20 m from where the plan's low resolution puts it


def build(ground, built, worn, mdt, datum, river_path, origin, fill):
    rng = np.random.default_rng(SEED)
    natural, castle = ground, Castle(CASTLE, ground)
    ground = castle.ground
    town = Polygon(fig(TOWN)).buffer(0)
    empty = unary_union([Polygon(fig(e)).buffer(0) for e in EMPTY])
    road = LineString(fig(ROAD))
    dig = Polygon([(-34, -9), (-23, -33), (-14, -33), (-14, -16), (8, -14), (13, -9), (30, -8), (31, 10), (30, 20), (12, 27), (-10, 28), (-22, 24), (-37, 1)]).buffer(2.5)
    area = town.buffer(-2).difference(empty).difference(dig).difference(road.buffer(2.3))

    # ---- invented houses: Voronoi cells give irregular plots that share narrow lanes
    a, b, c, d = area.bounds
    pts, grid = [], {}
    for x, z in rng.uniform([a, b], [c, d], (26000, 2)):
        r = 9.6
        k = (int(x // r), int(z // r))
        if any(np.hypot(x - q[0], z - q[1]) < r for i in (-1, 0, 1) for j in (-1, 0, 1) for q in grid.get((k[0] + i, k[1] + j), [])):
            continue
        if not area.contains(Point(x, z)):
            continue
        g = [float(mdt(x + i, z + j)) for i, j in ((4, 0), (-4, 0), (0, 4), (0, -4))]
        if np.hypot(g[0] - g[1], g[2] - g[3]) / 8 > 0.62:
            continue
        grid.setdefault(k, []).append((x, z)); pts.append((x, z))
    plots = []
    for cell in voronoi_diagram(MultiPoint(pts), envelope=area).geoms:
        p = cell.intersection(area)
        p = max(getattr(p, "geoms", [p]), key=lambda q: q.area)
        if p.geom_type != "Polygon":
            continue
        q = p.convex_hull.intersection(p.buffer(0.3)).buffer(-rng.uniform(0.75, 1.15), join_style="mitre").simplify(0.6)
        q = max(getattr(q, "geoms", [q]), key=lambda s: s.area)
        if q.geom_type != "Polygon" or q.area < 26 or q.area > 170 or not q.contains(q.centroid):
            continue
        plots.append(orient(q.simplify(0.9)))
    solids, homes, treads, dec = [], [], [], np.random.default_rng(8)

    def enter_home(p, court, v, door, floor, ceil):
        """The inside of an invented house: rooms all round a yard, a street door and two arches."""
        inside, yard = orient(p.buffer(-0.42, join_style="mitre")), orient(court.buffer(0.34, join_style="mitre"))
        rooms = inside.difference(yard)
        flat(p.buffer(-0.02).difference(court), floor, 0.6, FLOOR)
        flat(rooms.buffer(0.06), ceil, 0.8, WOOD, up=False)
        holes = []

        def doorway(a, b, thick, arch, face):
            t = (b - a) / np.hypot(*(b - a)); o = np.array([t[1], -t[0]]); mid = (a + b) / 2
            c = mid - o * face * thick / 2
            hole = unary_union([box(-.45, floor - 9, .45, floor + 1.55), shapely.affinity.scale(Point(0, floor + 1.55).buffer(.45), 1, .85)]) if arch else box(-.45, floor - 9, .45, floor + 1.95)
            block(c, t, o, box(-.52, floor - 0.05, .52, floor + 2.04).difference(hole), thick + 0.02, floor, STUCCO if arch else WOOD)
            k = [c + t * i * .45 + o * j * (thick / 2 + .2) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            holes.append(Polygon(k))
            return mid, t, o
        mid, t, o = doorway(v[door], v[door + 1], 0.42, False, 1)
        c = np.array(court.exterior.coords)[::-1]
        for i in (0, 2):
            doorway(c[i], c[i + 1], 0.34, True, 1)
        # The faces of both walls that look into the rooms.
        cut = unary_union(holes)
        for ring, flip in ((inside.exterior, True), (yard.exterior, False)):
            r = np.array(ring.coords)
            r = r[::-1] if flip else r
            for a, b in zip(r[:-1], r[1:]):
                line = LineString([a, b]); w = np.hypot(*(b - a))
                if w < 0.05:
                    continue
                marks = {0.0, 1.0} | {j / max(1, int(w / 0.6)) for j in range(max(1, int(w / 0.6)))}
                hit = line.intersection(cut)
                for g in getattr(hit, "geoms", [hit]):
                    if g.length > 0.1:
                        marks |= {line.project(Point(q)) / w for q in g.coords}
                marks = sorted(marks)
                for f0, f1 in zip(marks[:-1], marks[1:]):
                    if (f1 - f0) * w < 0.01:
                        continue
                    m, n = a + (b - a) * f0, a + (b - a) * f1
                    low = floor + 2.0 if cut.contains(Point((m + n) / 2)) else floor - 0.1
                    strip(n, m, [low, low], [ceil + .03] * 2, floor, INT, 0.6)
        # Solid for whoever walks, except at the doorways.
        for wall in (p.difference(p.buffer(-0.42, join_style="mitre")), yard.difference(court)):
            left = wall.difference(cut)
            for g in getattr(left, "geoms", [left]):
                if g.geom_type == "Polygon" and g.area > 0.01:
                    solids.extend(convex(g))
        # Steps from the street up to the floor.
        y = float(ground(*(mid + o * 0.9)))
        k = max(0, int(np.ceil((floor - y) / 0.24)) - 1)
        for i in range(k):
            h, d = floor - (i + 1) * (floor - y) / (k + 1), 0.16 + 0.30 * i
            q = mid + o * d
            block(q, t, o, box(-.7, y - 1.2, .7, h - .01), 0.32, y, STONE, cell=1)
            z = [q + t * i2 * .7 + o * j * .16 for i2, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            flat(orient(Polygon(z)), h, 0.7, FLOOR, hag=1)
            treads.append([round(float(e), 3) for w in z for e in w] + [round(h, 3)])
        # A lamp on each side of the yard, or the rooms behind the corners stay black.
        lamps = []
        for a, b in zip(c[:-1], c[1:]):
            m, n = (a + b) / 2, np.array([(b - a)[1], -(b - a)[0]]) / np.hypot(*(b - a))
            n = n if not court.contains(Point(m + n * 0.1)) else -n
            reach = LineString([m + n * 0.36, m + n * 9]).intersection(inside)
            reach = min(getattr(reach, "geoms", [reach]), key=lambda g: g.distance(Point(m)))
            q = reach.interpolate(0.5, normalized=True)
            lamps.append([round(float(q.x), 2), round(ceil - .5, 2), round(float(q.y), 2), 2.0])
        homes.append(dict(p=np.round(np.array(p.exterior.coords)[:-1], 2).tolist(), yard=np.round(np.array(court.exterior.coords)[:-1], 2).tolist(), y=round(floor, 3), c=round(ceil, 2),
                          door=[round(float(e), 2) for e in (*mid, *o)], lamps=lamps))

    def convex(g):
        """Collision only understands polygons without holes, so a ring is cut into triangles."""
        return [Polygon(q) for q in tris(g)] if g.interiors or g.convex_hull.area > g.area * 1.02 else [g]
    way = LineString(WAY)

    def front(q, t, o, ln, top):
        """Small windows, putlog holes and rain spouts, to break up the walls nobody comes close to."""
        for s in np.arange(1.0, ln - 0.8, 1.9):
            if dec.random() < 0.42 or abs(s - ln / 2) < 0.7:
                continue
            e = q + t * (s + dec.uniform(-.3, .3)); y0, y1 = float(ground(*(e + o * .3))), float(top(*e))
            low = dec.random() < 0.4 and y1 - y0 > 4.6
            w, h = (0.13, 0.4) if low else ((0.3, 0.72) if dec.random() < 0.5 else (0.2, 0.42))
            y = y0 + 1.9 if low else y1 - 1.45 + dec.uniform(-.25, .2)
            block(e + o * 0.012, t, o, box(-w, y, w, y + h), 0.02, y, DARK, hag=2, cell=2, rim=False, back=False)
            block(e + o * 0.03, t, o, box(-w - .14, y + h, w + .14, y + h + .1), 0.1, y, WOOD, hag=2, cell=3, back=False)
            if w > .25:
                block(e + o * 0.03, t, o, unary_union([box(-w, y + k * h - .015, w, y + k * h + .015) for k in (.25, .5, .75)] + [box(k * w - .015, y, k * w + .015, y + h) for k in (-.5, 0, .5)]), 0.02, y, WOOD, hag=2, cell=3, rim=False, back=False)

    def level(p):
        x0, z0, x1, z1 = p.bounds
        x, z = np.meshgrid(np.arange(x0, x1, 0.5), np.arange(z0, z1, 0.5))
        ok = shapely.contains_xy(p, x, z)
        g = ground(x[ok], z[ok])
        return float(g.min()), float(g.max())
    # The gentlest plots by the path, with room for a yard, are open: you can walk in.
    able = []
    for i, p in enumerate(plots):
        q = shapely.affinity.scale(p.minimum_rotated_rectangle, 0.36, 0.36, origin=p.centroid)
        if p.area > 55 and way.distance(p) < 16 and p.buffer(-1.6).contains(q) and np.hypot(*p.centroid.coords[0]) > 44:
            lo, hi = level(p)
            if hi - lo < 4.6:
                able.append((hi - lo, i))
    print('could open', len(able), [round(d, 1) for d, _ in sorted(able)[:14]], 'of', sum(way.distance(p) < 16 for p in plots), 'by the path, large', sum(way.distance(p) < 16 and p.area > 55 for p in plots))
    able = {i for _, i in sorted(able)[:10]}
    for number, p in enumerate(plots):
        v = np.array(p.exterior.coords)
        g = ground(v[:, 0], v[:, 1])
        ctr = np.array(p.centroid.coords[0])
        near = np.hypot(*ctr) < 62
        seen = near or way.distance(p) < 18
        gm = float(np.percentile(g, 80))
        eave = gm + rng.uniform(3.6, 5.0)
        court = None
        if p.area > 52:
            court = shapely.affinity.scale(p.minimum_rotated_rectangle, 0.36, 0.36, origin=p.centroid)
            court = orient(court)
            if not p.buffer(-1.6).contains(court):
                court = None
        if court is not None:
            cc = np.array(court.exterior.coords)
            edges = [(np.array([-(q - r)[1], (q - r)[0]]) / -np.hypot(*(q - r)), r) for r, q in zip(cc[:-1], cc[1:])]
            fold = 99.0 if rng.random() < 0.6 else 2.4
        else:
            m = np.array(p.minimum_rotated_rectangle.exterior.coords)
            u, w = m[1] - m[0], m[2] - m[1]
            base, along = (m[0], w) if np.hypot(*u) > np.hypot(*w) else (m[1], -u)
            n = along / np.hypot(*along)
            edges, fold = [(n, base)], np.hypot(*along) / 2

        home = number in able and court is not None
        if home:
            gm = level(p)[1] + 0.06  # the floor lies just over the highest ground inside
            eave = gm + 2.75

        def top(x, z):
            dd = np.max([(x - q[0]) * n[0] + (z - q[1]) * n[1] for n, q in edges], 0)
            return eave + SLOPE * np.where(dd < fold, dd, 2 * fold - dd)
        body = p if court is None else p.difference(court)
        roofed = p.buffer(0.28, join_style="mitre")
        if court is not None:
            roofed = roofed.difference(court.buffer(-0.3, join_style="mitre"))
        lay_roof(roofed, edges, fold, eave, loose=near, size=1.2 if near else 3.0)
        skirt(roofed, lambda x, z: top(x, z) + 0.05, 0.1, WOOD, hag=9, step=4)
        earthen = rng.random()
        side = EXT if earthen < 0.76 else EARTH
        door = rng.integers(len(v) - 1)
        if home:  # the door opens where the street stands highest
            wide = [i for i in range(len(v) - 1) if np.hypot(*(v[i + 1] - v[i])) > 2.6]
            door = max(wide, key=lambda i: float(ground(*(((v[i] + v[i + 1]) / 2) + 0.0))) - 0.12 * way.distance(Point((v[i] + v[i + 1]) / 2)))
            enter_home(p, court, v, door, gm, eave)
        for ring, inner in [(p.exterior, False)] + ([(court.exterior, True)] if court is not None else []):
            r = np.array(ring.coords)[::-1] if inner else np.array(ring.coords)
            for i, (q, s) in enumerate(zip(r[:-1], r[1:])):
                ln = np.hypot(*(s - q))
                k = max(1, int(ln / (0.8 if near or home else 2.2)))
                cuts = [j / k for j in range(k + 1)]
                gap = home and (i in (0, 2) if inner else i == door)
                if gap:  # leave room for the doorway in the middle of this side
                    a0, a1 = .5 - .5 / ln, .5 + .5 / ln
                    cuts = sorted([c for c in cuts if not a0 - .08 < c < a1 + .08] + [a0, a1])
                for f0, f1 in zip(cuts[:-1], cuts[1:]):
                    m, n = q + (s - q) * f0, q + (s - q) * f1
                    h = ground(np.array([m[0], n[0]]), np.array([m[1], n[1]])) if not inner else np.array([gm, gm])
                    tp = top(np.array([m[0], n[0]]), np.array([m[1], n[1]]))
                    if gap and abs((f0 + f1) / 2 - .5) < .01:
                        strip(n, m, [gm + 2.0, gm + 2.0], [float(tp[1]), float(tp[0])], float(h.mean()), PATIO if inner else side, 0.8)
                        if not inner:
                            strip(n, m, [float(h[1]) - 1.0, float(h[0]) - 1.0], [gm, gm], float(h.mean()), STONE, 0.8)
                        continue
                    strip(n, m, [float(h[1]) - 1.0, float(h[0]) - 1.0], [float(tp[1]), float(tp[0])], float(h.mean()), PATIO if inner else side, 0.8 if near else 2.0)
                    if seen and not inner:  # a rough stone footing, thicker than the wall
                        o = np.array([(s - q)[1], -(s - q)[0]]) / ln * 0.05
                        y = [float(h[1]) + 0.55, float(h[0]) + 0.55]
                        strip(n + o, m + o, [float(h[1]) - 0.12, float(h[0]) - 0.12], y, float(h.mean()), STONE, 0.4)
                        add(STONE, quad([n[0], y[0] + .04, n[1]], [n[0] + o[0], y[0], n[1] + o[1]], [m[0] + o[0], y[1], m[1] + o[1]], [m[0], y[1] + .04, m[1]]), np.full((2, 3), 0.55))
                if not inner and ln > 2.4:
                    t = (s - q) / ln
                    o = np.array([t[1], -t[0]])
                    mid = (q + s) / 2
                    if i == door and home:
                        pass
                    elif i == door:
                        y = float(ground(*(mid + o * 0.6)))
                        block(mid + o * 0.07, t, o, box(-0.48, y - 0.3, 0.48, y + 1.85), 0.06, y, WOOD, hag=2, cell=0.4)
                        block(mid + o * 0.07, t, o, box(-0.7, y + 1.85, 0.7, y + 1.99), 0.14, y, WOOD, hag=2, cell=2)
                    elif rng.random() < 0.35:
                        y = float(top(*mid)) - rng.uniform(1.0, 1.7)
                        block(mid + o * 0.012, t, o, box(-0.17, y, 0.17, y + 0.42), 0.03, y, DARK, hag=2, cell=2)
                        front(q, t, o, ln, top)
                    elif seen and dec.random() < 0.6:  # a wider window behind a wooden lattice, under a lintel
                        y = float(top(*mid)) - 1.5
                        block(mid + o * 0.01, t, o, box(-0.34, y, 0.34, y + 0.8), 0.03, y, DARK, hag=2, cell=2)
                        for j in range(5):
                            block(mid + o * 0.05, t, o, box(-0.31 + j * .145, y, -0.27 + j * .145, y + 0.8), 0.03, y, WOOD, hag=2, cell=2)
                            block(mid + o * 0.06, t, o, box(-0.36, y + .02 + j * .18, 0.36, y + .055 + j * .18), 0.03, y, WOOD, hag=2, cell=2)
                        block(mid + o * 0.03, t, o, box(-0.52, y + .8, 0.52, y + .93), 0.13, y, WOOD, hag=2, cell=2)
                    else:
                        front(q, t, o, ln, top)
                    if seen:  # beam ends under the eaves
                        for j in range(1, int(ln / 0.7)):
                            e = q + t * (j * 0.7 + 0.1)
                            y = float(top(*e)) - 0.2
                            block(e + o * 0.09, t, o, box(-0.05, y, 0.05, y + 0.11), 0.26, y, WOOD, hag=2, cell=2)
        if court is not None:
            flat(court.buffer(0.1), gm, 0.6 if home else 1.5, FLOOR)
        if not home:
            solids.append(p.buffer(0.02, join_style="mitre"))
    print("invented houses", len(plots), "open", len(homes), "steps", len(treads))

    gates = []

    # ---- town wall of earth on a stone footing, with square towers
    def curtain(line, height, thick, step=1.1, gate=None, level=None):
        """gate: number of the edge whose middle has a doorway. level: the height of the top, from the edge and a point."""
        p = np.array(line)
        for e, (a, b) in enumerate(zip(p[:-1], p[1:])):
            ln = np.hypot(*(b - a)); t = (b - a) / ln; n = np.array([-t[1], t[0]])
            k = max(1, int(ln / 3.2))
            for i in range(k):
                q = a + (b - a) * (i + 0.5) / k
                w = ln / k / 2 + 0.03
                y = float(natural(*q))
                lo = float(np.min(natural(np.array([q[0] - t[0] * w, q[0] + t[0] * w]) , np.array([q[1] - t[1] * w, q[1] + t[1] * w])))) - 1.4
                tp = level(e, q) if level else y + height + rng.uniform(-0.12, 0.12)
                if e == gate and i == k // 2:
                    hole = unary_union([box(-0.85, y - 9, 0.85, y + 1.75), Point(0, y + 1.75).buffer(0.85)])
                    block(q, t, n, box(-w, lo, w, tp).difference(hole), thick + 0.12, y, EARTH, cell=1)
                    for s in (-1, 1):
                        solids.append(LineString([q + t * s * 0.85, q + t * s * w]).buffer(thick / 2 + 0.05, cap_style="flat"))
                    gates.append(dict(q=q, y=y))
                    continue
                block(q, t, n, box(-w, lo, w, y + 0.9), thick + 0.12, y, STONE, cell=1.6)
                block(q, t, n, box(-w, y + 0.9, w, tp), thick, y, EARTH, cell=1.6)
                for s in np.arange(-w + 0.35, w, step):  # merlons
                    block(q + t * s + n * (thick / 2 - 0.22), t, n, box(-0.3, tp, 0.3, tp + 0.75), 0.4, y, EARTH, hag=5, cell=2)
                solids.append(LineString([q - t * w, q + t * w]).buffer(thick / 2 + 0.05, cap_style="flat"))

    def tower(c, t, size, height, top=None):
        t = np.asarray(t) / np.hypot(*t); n = np.array([-t[1], t[0]])
        s = size / 2
        k = [c + t * i * s + n * j * s for i in (-1, 1) for j in (-1, 1)]
        g = natural(np.array([q[0] for q in k]), np.array([q[1] for q in k]))
        y = float(g.mean())
        height = top - y if top else height
        block(c, t, n, box(-s - .08, float(g.min()) - 1.6, s + .08, y + 1.2), size + .16, y, STONE, cell=1.6)
        block(c, t, n, box(-s, y + 1.2, s, y + height), size, y, EARTH, cell=1.6)
        flat(Polygon([k[0], k[1], k[3], k[2]]), y + height, 2, EARTH, hag=5)
        for e, f in ((t, n), (n, t)):
            for sg in (-1, 1):
                for u in np.linspace(-s + 0.3, s - 0.3, max(2, int(size / 1.1))):
                    block(c + f * sg * (s - 0.2) + e * u, e, f, box(-0.28, y + height, 0.28, y + height + 0.8), 0.4, y, EARTH, hag=5, cell=2)
        solids.append(Polygon([k[0], k[1], k[3], k[2]]).buffer(0.05))

    for w in WALLS:
        p = fig(w)
        curtain(p, 4.2, 1.1)
        for a, b in zip(p[:-1], p[1:]):
            tower(a, b - a, 4.4, 6.4)
            if np.hypot(*(b - a)) > 45:
                tower((a + b) / 2, b - a, 3.8, 6.0)
        tower(p[-1], p[-1] - p[-2], 4.4, 6.4)

    # ---- the castle: a lower enclosure for people and livestock, and the upper one, see castle.py
    curtain(castle.up, 7.6, 1.5, gate=3, level=castle.top)
    for i, q in enumerate(castle.up[:-1]):
        tower(q, (1, 0.25), 5, 0, (castle.deep + 2.6) if i < 2 else (castle.high + 4.6))
    curtain(castle.low, 4.4, 1.2, gate=2)
    for q in castle.low[1:-1]:
        tower(q, (1, 0.25), 4.2, 6.5)
    castle.build()
    solids.extend(orient(p) for p in castle.solids)
    decks, foot, look = castle.decks, CASTLE + castle.way[0], CASTLE + [-5.6, -11.1]

    # ---- cemetery: narrow graves dug across the direction of prayer, each under a low mound
    ctr = fig([CEMETERY])[0]
    qibla = np.radians(103)  # Mecca from Cieza; the dead lie on their right side facing it
    f = np.array([np.sin(qibla), -np.cos(qibla)]); s = np.array([-f[1], f[0]])
    for i in range(-6, 7):
        for j in range(-4, 5):
            q = ctr + f * i * 1.9 + s * j * 2.9 + rng.normal(0, 0.18, 2)
            if np.hypot(*(q - ctr)) > 13 or rng.random() < 0.15:
                continue
            y = float(ground(*q)); ln = rng.choice([1.9, 1.8, 1.2], p=[.5, .3, .2])
            for h, w in ((0.0, .62), (0.14, .46), (0.26, .28)):
                block(q, s, f, box(-ln / 2 + h, y - 0.4 if h == 0 else y + h, ln / 2 - h, y + h + 0.13), w, y, INT, hag=2, cell=2)

    # ---- the path up to the castle: the easiest walk between the houses, through both gates
    from skimage.graph import route_through_array
    x0, z0 = -330, -190
    px, pz = np.meshgrid(np.arange(x0, 0), np.arange(z0, 90))
    py = ground(px, pz); sz, sx = np.gradient(py)
    taken = unary_union([Polygon(h["p"]) for h in homes] + solids)
    walls_in = taken.buffer(0.65)
    shapely.prepare(walls_in)
    cost = 1 + (np.hypot(sx, sz) * 3.2) ** 2 + 5000 * shapely.contains_xy(walls_in, px, pz) + 5000 * (shapely.contains_xy(dig, px, pz) & (np.hypot(px + 36, pz - 2) > 5))
    stops = [np.array([-37.0, 2.0]), gates[1]["q"], gates[0]["q"], foot]
    trail = []
    for a, b in zip(stops[:-1], stops[1:]):
        r, _ = route_through_array(cost, (int(round(a[1])) - z0, int(round(a[0])) - x0), (int(round(b[1])) - z0, int(round(b[0])) - x0), geometric=True)
        r = np.array(r, float)[:, ::-1] + [x0, z0]
        r[0], r[-1] = a, b
        for _ in range(6):
            r[1:-1] = r[1:-1] / 2 + (r[:-2] + r[2:]) / 4
        trail += r[(1 if trail else 0):].tolist()
    trail = np.array(trail)
    ty = ground(trail[:, 0], trail[:, 1])
    print("path to the castle", round(float(np.hypot(*np.diff(trail, axis=0).T).sum())), "m, climbs", round(float(ty[-1] - ty[0])), "steepest", np.abs(np.diff(ty) / np.hypot(*np.diff(trail, axis=0).T)).max().round(2), "through walls", int(shapely.contains_xy(walls_in, trail[:, 0], trail[:, 1]).sum()))
    road = unary_union([road, LineString(trail)])

    # ---- terrain, in four rings of detail, each starting on the grid of the next
    tr = Transformer.from_crs(4326, 25830, always_xy=True)
    streams = []
    for e in json.load(open(river_path))["elements"]:
        if "geometry" in e:
            x, y = tr.transform([g["lon"] for g in e["geometry"]], [g["lat"] for g in e["geometry"]])
            streams.append(LineString(np.stack([np.array(x) - origin[0], origin[1] - np.array(y)], 1)))
    river = unary_union(streams)
    shapely.prepare(river)
    rings = []

    def sheet(x0, x1, z0, z1, step, holes=(), outer=None):
        xs, zs = np.arange(x0, x1 + step / 2, step), np.arange(z0, z1 + step / 2, step)
        X, Z = np.meshgrid(xs, zs)
        Y = ground(X, Z)
        far = np.hypot(X, Z) > 260
        dr = np.array(shapely.distance(river, shapely.points(X, Z)))
        Y = np.where((dr < 14) & far, Y - 2.0 * (1 - (dr / 14) ** 2), Y)
        if outer:  # its edge runs as straight as the next ring's, or the sky shows through the seam
            cx, cz = np.arange(x0, x1 + outer / 2, outer), np.arange(z0, z1 + outer / 2, outer)
            for i, z in ((0, z0), (-1, z1)):
                Y[i] = np.interp(xs, cx, ground(cx, np.full(cx.shape, float(z))))
            for i, x in ((0, x0), (-1, x1)):
                Y[:, i] = np.interp(zs, cz, ground(np.full(cz.shape, float(x)), cz))
        for hole in holes:  # tuck the edge of a coarser ring under the finer one
            inside = (X > hole[0]) & (X < hole[1]) & (Z > hole[2]) & (Z < hole[3])
            Y = np.where(inside, Y - step * 0.25, Y)
        under = built(X, Z) if step < 1 else np.zeros(X.shape, bool)
        if under.any():  # points under a house follow the ground outside, or they would stick out through the wall
            Y = np.where(under, np.minimum(Y, ndimage.minimum_filter(np.where(under, np.inf, Y), 3)), Y)
            deep = ndimage.minimum_filter(under, 3)  # further in, a dark bed below every floor
            Y = np.where(deep, ndimage.minimum_filter(Y, 5) - 0.25, Y)
        gz, gx = np.gradient(Y, step)
        slope = np.hypot(gx, gz)
        N = np.stack([-gx, np.ones_like(gx), -gz], -1); N /= np.linalg.norm(N, axis=-1, keepdims=True)
        path = np.clip(1 - (np.array(shapely.distance(road, shapely.points(X, Z))) - 1.2) / 1.3, 0, 1)
        lanes = np.array(shapely.distance(shapely.union_all(solids[:0] or [box(0, 0, .1, .1)]), shapely.points(X, Z))) < 0
        inhab = np.array(shapely.contains_xy(area, X, Z)).astype(float)
        abs_h = Y + datum
        green = np.clip((dr < 620) * (1 - slope / 0.12), 0, 1) * np.clip((212 - abs_h) / 12, 0, 1)
        wet = np.clip((15 - dr) / 3, 0, 1)
        idx = np.arange(X.size).reshape(X.shape)
        a, b, c, d = idx[:-1, :-1], idx[:-1, 1:], idx[1:, 1:], idx[1:, :-1]
        keep = np.ones(a.shape, bool)
        for hole in holes:
            keep &= ~((X[:-1, :-1] > hole[0] + step) & (X[1:, 1:] < hole[1] - step) & (Z[:-1, :-1] > hole[2] + step) & (Z[1:, 1:] < hole[3] - step))
        F = np.concatenate([np.stack([a, d, c], -1)[keep], np.stack([a, c, b], -1)[keep]])
        rings.append(dict(P=np.stack([X, Y, Z], -1).reshape(-1, 3), N=N.reshape(-1, 3), F=F,
                          S=np.stack([np.maximum.reduce([path, inhab * 0.75, worn(X, Z)]), green, wet, np.clip(slope - 0.45, 0, 1)], -1).reshape(-1, 4), step=step))

    near, mid, wide, hill = (-60, 60, -57, 57), (-150, 72, -126, 69), (-420, 300, -360, 360), (-285, -150, -117, -30)
    sheet(*near, 0.5, outer=1)
    sheet(*mid, 1, [near], 3)
    sheet(*hill, 1, outer=3)
    sheet(*wide, 3, [mid, hill], 20)
    sheet(-1860, 2080, -2440, 1500, 20, [wide])
    geo["terrain"] = rings

    # ---- scrub, esparto grass and trees
    plants = []
    solid = taken
    walks = unary_union([Polygon(np.array(d[:-1]).reshape(-1, 2)).buffer(0) for d in decks] + [castle.tank.buffer(1)])  # the floors of the castle
    shapely.prepare(solid); shapely.prepare(dig)
    KIND = dict(mata=0, esparto=1, arbol=2, huerta=3, roca=4, piedra=5, chopo=6)

    def sow(kind, x, z, size):
        """Leaves out what would stand on a house, a path or a floor."""
        n = len(x)
        P = shapely.points(x, z)
        big = kind in ("roca", "arbol")
        ok = (np.array(shapely.distance(solid, P)) > (1.6 if big else 0.5)) & ~np.array(shapely.contains(dig, P)) & (np.array(shapely.distance(road, P)) > (3.4 if kind == "roca" else 1.9))
        ok &= np.array(shapely.distance(walks, P)) > (9 if kind == "arbol" else 2 if big else 0.6)
        ok &= ~(np.array(shapely.contains_xy(area, x, z)) & (rng.random(n) < (0.8 if kind != "arbol" else 0.4)))
        x, z, size = x[ok], z[ok], size[ok]
        sink = size * 0.22 if kind == "roca" else 0.04
        plants.append(np.stack([x, ground(x, z) - sink, z, size, np.full(len(x), KIND[kind]), rng.random(len(x))], 1))
    hub = [(0, 0, 230), (CASTLE[0] + 40, CASTLE[1] + 25, 62), (-150, -60, 60)]
    for kind, counts, size in (("mata", (6500, 3000, 1800), (.45, 1.5)), ("esparto", (7000, 4200, 2200), (.55, 1.35)), ("arbol", (300, 26, 40), (.7, 1.2)), ("piedra", (3000, 6000, 3500), (.06, .3))):
        for (cx, cz, r), n in zip(hub, counts):
            x, z = cx + rng.normal(0, r, n), cz + rng.normal(0, r, n)
            thick = noise(x, z, 14, 31) * .6 + noise(x, z, 5, 32) * .4  # it grows in patches
            ok = rng.random(n) < np.clip(thick * 2.4 - .45, 0.08, 1)
            sow(kind, x[ok], z[ok], rng.uniform(*size, n)[ok])
    # Limestone breaks through the soil in bands, more where the hill is steep.
    for (cx, cz, r), n in zip(hub, (9000, 6000, 3500)):
        x, z = cx + rng.normal(0, r, n), cz + rng.normal(0, r, n); e = 3
        steep = np.hypot(natural(x + e, z) - natural(x - e, z), natural(x, z + e) - natural(x, z - e)) / (2 * e)
        band = np.abs(np.sin(natural(x, z) * 0.42 + noise(x, z, 30, 41) * 5))
        ok = rng.random(n) < np.clip((band - 0.62) * 2.2, 0, 1) * np.clip(steep * 2.4 - .35, 0.05, 1) * np.clip(noise(x, z, 11, 42) * 2.2 - .4, 0, 1)
        x, z = x[ok], z[ok]
        sow("roca", x, z, 0.35 + 2.1 * rng.random(len(x)) ** 2.6)
    # The valley: orchards in rows, and poplars and willows along the river.
    vx, vz, vk = [], [], []
    for _ in range(420):
        c = np.array([rng.uniform(150, 1500), rng.uniform(-1500, 1100)]); a = rng.uniform(0, np.pi); w, d = rng.uniform(16, 36, 2); gap = rng.choice([6.5, 8, 9.5])
        u, v = np.meshgrid(np.arange(-w, w, gap), np.arange(-d, d, gap)); u, v = u.ravel() + rng.normal(0, .5, u.size), v.ravel() + rng.normal(0, .5, u.size)
        vx.append(c[0] + u * np.cos(a) - v * np.sin(a)); vz.append(c[1] + u * np.sin(a) + v * np.cos(a)); vk.append(np.full(u.size, 3))
    for line in getattr(river, "geoms", [river]):
        for s in np.arange(0, line.length, 7):
            q = line.interpolate(s); vx.append(np.array([q.x]) + rng.normal(0, 13, 2)); vz.append(np.array([q.y]) + rng.normal(0, 13, 2)); vk.append(np.full(2, 6))
    x, z, k = np.concatenate(vx), np.concatenate(vz), np.concatenate(vk)
    ok = (np.abs(x) < 1800) & (np.abs(z) < 1500); x, z, k = x[ok], z[ok], k[ok]
    dr = np.array(shapely.distance(river, shapely.points(x, z))); e = 6
    sl = np.hypot(mdt(x + e, z) - mdt(x - e, z), mdt(x, z + e) - mdt(x, z - e)) / (2 * e)
    ok = np.where(k == 3, (dr > 24) & (dr < 620) & (sl < 0.14) & (mdt(x, z) < 210), (dr > 13) & (dr < 34))
    x, z, k = x[ok], z[ok], k[ok]
    plants.append(np.stack([x, ground(x, z) - 0.1, z, rng.uniform(.75, 1.35, len(x)), k, rng.random(len(x))], 1))
    plants = np.concatenate(plants).astype(np.float32)
    print("plants", {k: int((plants[:, 4] == v).sum()) for k, v in KIND.items()})

    def head(put):
        solid_list = [np.round(np.array(s.exterior.coords)[:-1], 2).tolist() for s in solids]
        out = dict(plants=dict(n=len(plants), at=put(plants)), solids=solid_list, road=np.round(fig(ROAD), 1).tolist(), cemetery=np.round(ctr, 1).tolist(), castle=CASTLE.tolist(), trail=np.round(trail, 2).tolist(), decks=decks, homes=homes, steps=treads, look=np.round(look, 2).tolist(), **castle.head())
        # The same heights the terrain is drawn with, so that feet touch the ground outside the quarter.
        out["land"] = []
        for (x0, x1, z0, z1), r in ((near, 0.5), (mid, 1), (hill, 1), (wide, 3)):
            x, z = np.meshgrid(np.arange(x0, x1 + r / 2, r), np.arange(z0, z1 + r / 2, r))
            out["land"].append(dict(x=x0, z=z0, r=r, w=x.shape[1], h=x.shape[0], y=put((ground(x, z) * 100).round().astype(np.int16))))
        return out
    return dict(head=head, lamps=[l for h in homes for l in h["lamps"]] + castle.lamps, pools=castle.pools)


def orient(p):
    return shapely.geometry.polygon.orient(p)
