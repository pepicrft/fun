"""Mesh helpers shared by the builders. Everything ends up in geo, as triangles by material."""
import mapbox_earcut as earcut
import numpy as np
import shapely
from shapely.geometry import LineString, Polygon, box
from shapely.ops import unary_union

rng = np.random.default_rng(1243)
SLOPE = 0.42  # pitch of the roofs, from the section of house 10

# Materials
EXT, INT, FLOOR, DIRT, STONE, WOOD, CLAY, ROCK, STUCCO, DARK, EARTH, PATIO, LEAF = range(13)

geo = {}  # material -> list of (positions, normals, height above floor)
shade = []  # the same walls and roofs in as few triangles as possible, only to cast shadows


def noise(x, z, s, seed=0):
    """Cheap value noise."""
    x, z = np.asarray(x, float) / s, np.asarray(z, float) / s
    i, j = np.floor(x).astype(int), np.floor(z).astype(int)
    f, g = x - i, z - j
    f, g = f * f * (3 - 2 * f), g * g * (3 - 2 * g)
    h = lambda a, b: np.modf(np.abs(np.sin(a * 127.1 + b * 311.7 + seed * 74.7) * 43758.5453))[0]
    return (h(i, j) * (1 - f) + h(i + 1, j) * f) * (1 - g) + (h(i, j + 1) * (1 - f) + h(i + 1, j + 1) * f) * g


def add(mat, tri, hag=None, normal=None):
    """tri: (n, 3, 3) triangles, counter-clockwise seen from outside."""
    tri = np.asarray(tri, float).reshape(-1, 3, 3)
    if not len(tri):
        return
    n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    l = np.linalg.norm(n, axis=1)
    ok = l > 1e-7
    tri, n = tri[ok], n[ok] / l[ok, None]
    n = np.repeat(n[:, None], 3, 1) if normal is None else np.broadcast_to(normal, (len(ok), 3, 3))[ok]
    hag = np.full((len(ok), 3), 9.0) if hag is None else np.asarray(hag, float).reshape(-1, 3)
    geo.setdefault(mat, []).append((tri, n, hag[ok]))


def quad(a, b, c, d):
    return [[a, b, c], [a, c, d]]


def tris(poly):
    """Earcut triangles of a polygon, counter-clockwise in (x, y)."""
    rings = [np.array(poly.exterior.coords)[:-1, :2]] + [np.array(h.coords)[:-1, :2] for h in poly.interiors]
    v = np.concatenate(rings)
    if len(v) < 3:
        return np.zeros((0, 3, 2))
    t = v[earcut.triangulate_float64(v, np.cumsum([len(r) for r in rings]).astype(np.uint32)).reshape(-1, 3)]
    a = (t[:, 1, 0] - t[:, 0, 0]) * (t[:, 2, 1] - t[:, 0, 1]) - (t[:, 2, 0] - t[:, 0, 0]) * (t[:, 1, 1] - t[:, 0, 1])
    t[a < 0] = t[a < 0][:, ::-1]
    return t[np.abs(a) > 1e-7]


def cells(poly, size):
    """Triangles of a polygon cut on a grid, so that baked light has somewhere to live."""
    out = []
    for p in getattr(poly, "geoms", [poly]):
        if p.geom_type != "Polygon" or p.area < 1e-4:
            continue
        a, b, c, d = p.bounds
        xs, ys = np.arange(np.floor(a / size), np.ceil(c / size)), np.arange(np.floor(b / size), np.ceil(d / size))
        g = [box(x * size, y * size, (x + 1) * size, (y + 1) * size) for x in xs for y in ys]
        shapely.prepare(p)
        inside = shapely.contains(p, g)
        for q, full in zip(g, inside):
            if full:
                out.append(tris(q))
            else:
                r = p.intersection(q)
                out += [tris(k) for k in getattr(r, "geoms", [r]) if k.geom_type == "Polygon" and k.area > 1e-4]
    return np.concatenate(out) if out else np.zeros((0, 3, 2))


def flat(poly, y, size, mat, up=True, hag=0.0, smooth=False):
    """A horizontal or height-following surface. y is a number or a function of (x, z)."""
    if mat not in (FLOOR, DIRT, STONE):  # a little inside, so that a surface does not shade itself
        for p in getattr(poly, "geoms", [poly]):
            if p.geom_type == "Polygon" and p.area > 0.01:
                t = tris(p)
                shade.append(np.stack([t[..., 0], (y(t[..., 0], t[..., 1]) if callable(y) else np.full(t.shape[:2], y)) + (-0.04 if up else 0.04), t[..., 1]], -1))
    t = cells(poly, size)
    if not len(t):
        return
    h = y(t[..., 0], t[..., 1]) if callable(y) else np.full(t.shape[:2], y)
    p = np.stack([t[..., 0], h, t[..., 1]], -1)
    n = None
    if smooth:
        x, z, e = t[..., 0], t[..., 1], 0.15
        n = np.stack([y(x - e, z) - y(x + e, z), np.full(x.shape, 2 * e), y(x, z - e) - y(x, z + e)], -1)
        n = (n / np.linalg.norm(n, axis=-1, keepdims=True))[:, ::-1]
    add(mat, p[:, ::-1] if up else p, np.full(t.shape[:2], hag), n)


def skirt(poly, y, drop, mat, hag=0.0, step=0.5, normal=None):
    """Vertical faces below the outline of a surface."""
    for p in getattr(poly, "geoms", [poly]):
        p = shapely.geometry.polygon.orient(p)
        for ring in [p.exterior, *p.interiors]:
            c = np.array(ring.coords)[:, :2]
            for a, b in zip(c[:-1], c[1:]):
                n = max(1, int(np.hypot(*(b - a)) / step))
                s = a + (b - a) * np.linspace(0, 1, n + 1)[:, None]
                h = y(s[:, 0], s[:, 1]) if callable(y) else np.full(n + 1, y)
                for i in range(n):
                    A, B = s[i], s[i + 1]
                    add(mat, quad([B[0], h[i + 1], B[1]], [B[0], h[i + 1] - drop, B[1]], [A[0], h[i] - drop, A[1]], [A[0], h[i], A[1]]), np.full((2, 3), hag), normal)


def block(c, t, n, poly, depth, base, mat, side=None, hag=None, cell=0.4, rim=True, back=True):
    """Extrudes a polygon drawn in the plane (along t, up) through a wall of the given depth."""
    c, t, n = np.asarray(c), np.asarray(t), np.asarray(n)
    P = lambda s, y, d: np.stack([c[0] + t[0] * s + n[0] * d, y, c[1] + t[1] * s + n[1] * d], -1)
    hand = t[0] * n[1] - t[1] * n[0]  # whether (t, up, n) is right-handed
    if mat not in (STUCCO, DARK) and depth > 0.03:
        for p in getattr(poly, "geoms", [poly]):
            if p.geom_type == "Polygon" and p.area > 0.01:
                f = tris(p); shade.append(P(f[..., 0], f[..., 1], np.zeros(f.shape[:2])))
    f = cells(poly, cell)
    for sgn in (1, -1) if back else (1,):
        p = P(f[..., 0], f[..., 1], np.full(f.shape[:2], sgn * depth / 2))
        add(mat, p if (sgn * hand > 0) else p[:, ::-1], f[..., 1] - base if hag is None else np.full(f.shape[:2], hag))
    for q in getattr(poly, "geoms", [poly]) if rim else []:
        if q.geom_type != "Polygon":
            continue
        q = shapely.geometry.polygon.orient(q)
        for ring in [q.exterior, *q.interiors]:
            r = np.array(ring.coords)[:, :2]
            for a, b in zip(r[:-1], r[1:]):
                w = quad(P(b[0], b[1], depth / 2), P(b[0], b[1], -depth / 2), P(a[0], a[1], -depth / 2), P(a[0], a[1], depth / 2))
                w = np.array(w)
                if hand > 0:
                    w = w[:, ::-1]
                add(side if side is not None else mat, w, w[..., 1] - base if hag is None else np.full((2, 3), hag))


def horseshoe(w, h, spring):
    """Pointed horseshoe arch."""
    r = w / 2 * 1.12
    pts = [(-w / 2, -5), (-w / 2, spring)]
    for u in np.linspace(-0.45, np.pi / 2, 14):
        x, y = -np.cos(u) * r, np.sin(u)
        y = y * (h - spring - 0.2) if y > 0 else y * r
        pts.append((x, spring + 0.2 + y + 0.05 * max(0, 1 - abs(x) / (0.25 * w)) ** 2))
    pts += [(-x, y) for x, y in pts[2:][::-1]]
    pts += [(w / 2, spring), (w / 2, -5)]
    return Polygon(pts).buffer(0)


def beam(a, b, w, h, mat):
    """A square timber between two points."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    d = b - a; L = np.linalg.norm(d); d /= L
    up = np.array([0, 1.0, 0]) if abs(d[1]) < 0.9 else np.array([1.0, 0, 0])
    s = np.cross(d, up); s /= np.linalg.norm(s); u = np.cross(s, d)
    c = [a + s * i * w / 2 + u * j * h / 2 for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    e = [p + d * L for p in c]
    out = []
    for i in range(4):
        j = (i + 1) % 4
        out += quad(c[i], c[j], e[j], e[i])
    out += quad(c[3], c[2], c[1], c[0]) + quad(e[0], e[1], e[2], e[3])
    add(mat, out)


def wobble(p):
    """Hand-built walls are never plumb. Depends on position only, so neighbouring faces still meet."""
    x, y, z = p[..., 0], p[..., 1], p[..., 2]
    q = p.copy()
    q[..., 0] += (noise(x + y * 0.7, z + y * 0.9, 1.3, 11) - 0.5) * 0.034 + (noise(x + y, z - y, 0.5, 12) - 0.5) * 0.008
    q[..., 2] += (noise(x - y * 0.8, z + y * 0.6, 1.3, 13) - 0.5) * 0.034 + (noise(x - y, z + y, 0.5, 14) - 0.5) * 0.008
    return q


def strip(a, b, bottom, top, floor, mat, dv=0.5):
    """A vertical wall patch from a to b, facing the left of a->b seen from above with z down."""
    # Cut at the same heights everywhere, so that neighbouring patches share their corners.
    c, d = np.asarray(b) - np.asarray(a), max(bottom) + 0.05
    n = np.array([-c[1], 0, c[0]]) / np.hypot(*c)
    A, B = np.asarray(a) - n[[0, 2]] * 0.035, np.asarray(b) - n[[0, 2]] * 0.035
    shade.append(np.array(quad([A[0], top[0], A[1]], [A[0], bottom[0], A[1]], [B[0], bottom[1], B[1]], [B[0], top[1], B[1]])))
    cuts = [q for q in np.arange(np.ceil(d / dv), np.floor((min(top) - 0.05) / dv) + 1) * dv]
    for lo, hi in zip([list(bottom)] + [[q, q] for q in cuts], [[q, q] for q in cuts] + [list(top)]):
        q = wobble(np.array(quad([a[0], hi[0], a[1]], [a[0], lo[0], a[1]], [b[0], lo[1], b[1]], [b[0], hi[1], b[1]])))
        add(mat, q, q[..., 1] - floor, n if np.cross(q[0][1] - q[0][0], q[0][2] - q[0][0]) @ n > 0 else -n)


def half(n, k, big=200):
    """Half-plane n·p >= k as a large polygon."""
    n = np.asarray(n, float); l = np.hypot(*n); n = n / l; k = k / l
    o, t = n * k, np.array([-n[1], n[0]])
    return Polygon([o + t * big, o - t * big, o - t * big + n * big, o + t * big + n * big])


tiles = []  # x, y, z, yaw, tone


def tiled(poly, plane, down):
    """Lays curved tiles on a sloping plane. down is the horizontal direction water runs."""
    down = np.asarray(down) / np.hypot(*down); side = np.array([-down[1], down[0]])
    q = np.array(poly.exterior.coords)[:, :2]
    s, d = q @ side, q @ down
    ss, dd = np.meshgrid(np.arange(np.floor(s.min() / 0.21), s.max() / 0.21) * 0.21, np.arange(np.floor(d.min() / 0.34), d.max() / 0.34) * 0.34)
    p = ss.ravel()[:, None] * side + dd.ravel()[:, None] * down
    p = p + rng.normal(0, 0.008, p.shape)
    ok = shapely.contains_xy(poly.buffer(0.03), p[:, 0], p[:, 1])
    p = p[ok]
    y = plane(p[:, 0], p[:, 1])
    yaw = np.arctan2(down[0], down[1]) + rng.normal(0, 0.025, len(p))
    tiles.extend(np.stack([p[:, 0], y, p[:, 1], yaw, rng.random(len(p))], 1))


def lay_roof(poly, edges, fold, height, loose=True, size=0.9):
    """Splits a roof into its planes, and builds tiles, underside and rim."""
    for i, (n, a) in enumerate(edges):
        q = poly
        for j, (m, b) in enumerate(edges):
            if j != i and np.hypot(*(n - m)) > 1e-3:
                q = q.intersection(half(n - m, n @ a - m @ b))
        for sgn, part in ((1, q.intersection(half(-n, -(n @ a + fold))) if fold < 90 else q), (-1, q.intersection(half(n, n @ a + fold)) if fold < 90 else None)):
            if part is None or part.is_empty:
                continue
            f = lambda x, z, n=n, a=a, sgn=sgn: height + SLOPE * ((x - a[0]) * n[0] + (z - a[1]) * n[1] if sgn > 0 else 2 * fold - ((x - a[0]) * n[0] + (z - a[1]) * n[1]))
            for p in getattr(part, "geoms", [part]):
                if p.geom_type != "Polygon" or p.area < 0.02:
                    continue
                flat(p, lambda x, z: f(x, z) + 0.05, size, CLAY)
                flat(p, lambda x, z: f(x, z) - 0.03, size, WOOD, up=False)
                if loose:
                    tiled(p, lambda x, z: f(x, z) + 0.05, -n * sgn)
