"""Turns wall polygons and room seeds into labelled floor areas, floor heights and doorways."""
import cv2
import numpy as np
from scipy import ndimage
from scipy.sparse import coo_matrix
from scipy.sparse.linalg import spsolve
from shapely.geometry import LineString, Polygon
from shapely.ops import unary_union
from skimage.segmentation import watershed

from plan import px
from rooms import CLOSE, COVERED, COVERED_KINDS, ROOMS, SPLIT, STREET

R = 0.05
X0, Z0 = -39.0, -36.0
W, H = int(78 / R), int(66 / R)


def uv(u, v):
    return u * 0.034 - 35, v * 0.034 - 32


def ij(x, z):
    return np.clip(((np.asarray(z) - Z0) / R).astype(int), 0, H - 1), np.clip(((np.asarray(x) - X0) / R).astype(int), 0, W - 1)


def fill(polys, sub=16):
    m = np.zeros((H, W), np.uint8)
    f = lambda c: np.round((np.array(c)[:, :2] - [X0, Z0]) / R * sub - sub / 2).astype(np.int32)
    for p in polys:
        t = np.zeros((H, W), np.uint8)
        cv2.fillPoly(t, [f(p.exterior.coords)] + [f(h.coords) for h in p.interiors], 1, shift=4)
        m |= t
    return m.astype(bool)


def polygons(mask, simplify=0.03, grow=0.0):
    """Outlines of a raster mask, in metres."""
    up = np.kron(mask, np.ones((2, 2), np.uint8)).astype(np.uint8)
    cs, hier = cv2.findContours(up, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    out = []
    if hier is None:
        return out
    f = lambda c: c[:, 0, :] * R / 2 + [X0 + R / 4, Z0 + R / 4]
    for i, c in enumerate(cs):
        if hier[0][i][3] >= 0 or len(c) < 4:
            continue
        holes, k = [], hier[0][i][2]
        while k >= 0:
            if len(cs[k]) >= 4:
                holes.append(f(cs[k]))
            k = hier[0][k][0]
        p = Polygon(f(c), holes).buffer(R / 4 + grow, join_style="mitre").simplify(simplify)
        out += [q for q in getattr(p, "geoms", [p]) if q.area > 0.01]
    return out


def close(walls):
    extra = [LineString([uv(*a), uv(*b)]).buffer(t / 2, cap_style="square") for a, b, t in CLOSE if t]
    w = unary_union([p.buffer(0.03).buffer(-0.03) for p in walls] + extra).simplify(0.045)
    return [p for p in getattr(w, "geoms", [w]) if p.area > 0.01]


def laplace(mask, fixed, value):
    """Smooth heights on mask with the given fixed cells."""
    idx = -np.ones(mask.shape, int)
    idx[mask] = np.arange(mask.sum())
    n = mask.sum()
    r, c, v = [], [], []
    deg = np.zeros(n)
    for ax, d in ((0, 1), (0, -1), (1, 1), (1, -1)):
        nb = np.roll(idx, -d, ax)
        ok = mask & (nb >= 0)
        a = idx[ok]
        r.append(a); c.append(nb[ok]); v.append(-np.ones(len(a)))
        np.add.at(deg, a, 1)
    fi = fixed & mask
    f = idx[fi]
    big = 1e4
    b = np.zeros(n)
    b[f] = value[fi] * big
    deg = deg + 1e-6
    deg[f] += big
    r.append(np.arange(n)); c.append(np.arange(n)); v.append(deg)
    out = np.zeros(mask.shape)
    out[mask] = spsolve(coo_matrix((np.concatenate(v), (np.concatenate(r), np.concatenate(c)))).tocsc(), b)
    return out


def geodesic(mask, start, limit):
    """Walking distance inside mask from start."""
    d = np.full(mask.shape, np.inf)
    d[start & mask] = 0
    k = np.array([[1.414, 1, 1.414], [1, 0, 1], [1.414, 1, 1.414]]) * R
    for _ in range(int(limit / R) + 2):
        m = d
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                if a or b:
                    m = np.minimum(m, np.roll(np.roll(d, a, 0), b, 1) + k[a + 1, b + 1])
        d = np.where(mask, m, np.inf)
    return d


class Regions:
    def __init__(self, walls, street):
        self.wall = fill(walls)
        free = ~self.wall
        dist = ndimage.distance_transform_edt(free) * R
        mark = np.zeros((H, W), np.int32)
        self.rooms = [dict(house=h, kind=k, level=l, at=uv(u, v)) for h, k, u, v, l in ROOMS]
        for i, r in enumerate(self.rooms):
            a, b = ij(*r["at"])
            if self.wall[a, b]:
                print("seed inside a wall", ROOMS[i])
            mark[a - 2:a + 3, b - 2:b + 3] = i + 1
        mark[self.wall] = 0
        # Outside: whatever is far from the houses and is not drawn as street.
        open_street = fill([Polygon([px(*p) for p in STREET]).buffer(0)])
        solid = fill(street) | open_street | ndimage.binary_dilation(self.wall, iterations=int(0.2 / R))
        hull = ndimage.binary_closing(np.pad(solid, 60), iterations=50)[60:-60, 60:-60]
        for r in self.rooms:
            if r["kind"] != "calle":
                a, b = ij(*r["at"]); hull[a - 6:a + 7, b - 6:b + 7] = True
        outside = free & ~hull & ~open_street
        out_id = len(self.rooms) + 1
        self.rooms.append(dict(house=0, kind="fuera", level=None, at=(0, 0)))
        mark[outside] = out_id
        grown = ndimage.binary_erosion(open_street, iterations=6) & free & (mark == 0) & (dist > 0.3)
        mark[grown] = [i for i, r in enumerate(self.rooms) if r["kind"] == "calle"][0] + 1
        self.label = watershed(-np.minimum(dist, 1.6), mark, mask=free) - 1  # -1 is wall
        # Covered street stretches become rooms of the house above them.
        for house, poly, clear in COVERED:
            m = fill([Polygon(poly)]) & free
            m &= np.isin(self.label, [i for i, r in enumerate(self.rooms) if r["kind"] == "calle"])
            self.rooms.append(dict(house=house, kind="cobertizo", level=None, at=np.mean(poly, 0), clear=clear))
            self.label[m] = len(self.rooms) - 1
        for house, kind, poly in SPLIT:
            m = fill([Polygon(poly)])
            own = [i for i, r in enumerate(self.rooms) if r["house"] == house]
            to = [i for i in own if self.rooms[i]["kind"] == kind][0]
            self.label[m & np.isin(self.label, own)] = to
        for r in self.rooms:
            r["covered"] = r["kind"] in COVERED_KINDS or r["kind"] == "cobertizo"
        # A crumb of a room cut off by a wall belongs to the space it opens into.
        L = self.label
        for i, r in enumerate(self.rooms):
            lab, n = ndimage.label(L == i)
            size = np.bincount(lab.ravel())[1:]
            for k in range(1, n + 1):
                if size[k - 1] < 0.4 * size.max() and size[k - 1] * R * R < 0.7:
                    m = lab == k
                    near = L[ndimage.binary_dilation(m, iterations=1) & ~m & free]
                    if len(near):
                        L[m] = np.bincount(near).argmax()
        self.heights()
        streets = self.ids("calle")
        self.label[np.isin(self.label, streets)] = streets[0]
        self.doors()

    def ids(self, *kinds):
        return [i for i, r in enumerate(self.rooms) if r["kind"] in kinds]

    def heights(self):
        L, h = self.label, np.zeros((H, W))
        street = np.isin(L, self.ids("calle", "cobertizo"))
        val, fix = np.zeros((H, W)), np.zeros((H, W), bool)
        for r in self.rooms:
            if r["kind"] == "calle":
                a, b = ij(*r["at"]); fix[a - 4:a + 5, b - 4:b + 5] = True; val[a - 4:a + 5, b - 4:b + 5] = r["level"]
        h[street] = laplace(street, fix, val)[street]
        flat = np.zeros((H, W), bool)
        for i, r in enumerate(self.rooms):
            if r["level"] is not None and r["kind"] != "calle":
                h[L == i] = r["level"]; flat |= L == i
        # Passages: stairs that join whatever is at each end.
        passage = np.isin(L, self.ids("zaguan"))
        known = street | flat
        fix, val = np.zeros((H, W), bool), np.zeros((H, W))
        for a, b in ((0, 1), (1, 0), (0, -1), (-1, 0)):
            kn, hn = np.roll(known, (a, b), (0, 1)), np.roll(h, (a, b), (0, 1))
            t = passage & kn & ~fix
            val[t] = hn[t]; fix |= t
        lab, n = ndimage.label(passage)
        smooth = laplace(passage, fix, val)
        for k in range(1, n + 1):
            m = lab == k
            if not (fix & m).any():
                print("passage without a known end", np.argwhere(m)[0] * R + [Z0, X0]); continue
            lo, hi = val[fix & m].min(), val[fix & m].max()
            steps = max(1, round((hi - lo) / 0.21))
            rise = (hi - lo) / steps
            h[m] = lo + np.round((smooth[m] - lo) / max(rise, 1e-6)) * rise if hi - lo > 0.05 else lo
        self.steps = np.zeros((H, W), bool)
        # A flat room entered from a higher one gets steps down from the door.
        for i in range(len(self.rooms)):
            if self.rooms[i]["kind"] in ("fuera",):
                continue
            me = L == i
            if not flat[me].any():
                continue
            base = self.rooms[i]["level"]
            top = np.zeros((H, W), bool); tv = np.full((H, W), -99.0)
            for a, b in ((0, 1), (1, 0), (0, -1), (-1, 0)):
                ln, hn = np.roll(L, (a, b), (0, 1)), np.roll(h, (a, b), (0, 1))
                t = me & (ln != i) & (ln >= 0) & (ln != self.ids("fuera")[0]) & (hn > base + 0.27)
                tv[t] = np.maximum(tv[t], hn[t]); top |= t
            lab, n = ndimage.label(top, np.ones((3, 3)))
            for k in range(1, n + 1):
                s = lab == k
                if s.sum() < 6:
                    continue
                drop = tv[s].max() - base
                steps = int(np.ceil(drop / 0.24)); rise = drop / steps
                d = geodesic(me, s, steps * 0.27)
                level = base + drop - rise * (1 + np.floor(d / 0.27))
                m = me & np.isfinite(d) & (level > base + 0.01)
                self.steps |= m
                h[m] = np.maximum(h[m], level[m])
        # Streets and passages climb to the doors that stand above them.
        for me in (street, passage):
            hi = np.full((H, W), -99.0)
            for a, b in ((0, 1), (1, 0), (0, -1), (-1, 0)):
                ln, hn = np.roll(L, (a, b), (0, 1)), np.roll(h, (a, b), (0, 1))
                t = me & ~np.roll(me, (a, b), (0, 1)) & (ln >= 0) & (ln != self.ids("fuera")[0]) & (hn > h + 0.3)
                hi[t] = np.maximum(hi[t], hn[t])
            lab, n = ndimage.label(hi > -90, np.ones((3, 3)))
            for k in range(1, n + 1):
                s = lab == k
                top = hi[s].max()
                # On the street only a couple of steps before a door; a wide gap in the plan is no door.
                if s.sum() < 6 or (me is street and (s.sum() * R > 1.8 or top - h[s].min() > 1.75)):
                    continue
                steps = int(np.ceil((top - h[s].min()) / 0.23)); rise = (top - h[s].min()) / steps
                far = steps + 8  # the street may keep falling away from the door
                d = geodesic(me, s, far * 0.27)
                level = np.where(np.isfinite(d), top - rise * (1 + np.floor(np.where(np.isfinite(d), d, 0) / 0.27)), -99)
                m = me & (level > h + 0.01)
                self.steps |= m
                h[m] = level[m]
        self.height = h
        # Heights also reach under the walls, so that meshes can overlap them.
        inside = (L >= 0) & (L != self.ids("fuera")[0])
        near = ndimage.distance_transform_edt(~inside, return_distances=False, return_indices=True)
        self.under = h[tuple(near)]
        self.inside = inside

    def doors(self):
        """Every narrow passage between two spaces: centre, direction, width and wall thickness."""
        L = self.label
        out = []
        pairs = {}
        for ax in (0, 1):
            n = np.roll(L, -1, ax)
            t = (L != n) & (L >= 0) & (n >= 0)
            if ax == 0: t[-1] = False
            else: t[:, -1] = False
            for a, b in np.argwhere(t):
                p, q = L[a, b], n[a, b]
                pairs.setdefault((min(p, q), max(p, q)), []).append((b + (0.5 if ax else 0), a + (0.5 if ax == 0 else 0)))
        free = ~self.wall

        def reach(c, d, far):
            s = 0.0
            while s < far:
                a, b = ij(c[0] + d[0] * (s + R), c[1] + d[1] * (s + R))
                if not free[a, b]:
                    break
                s += R / 2
            return s

        for (p, q), pts in pairs.items():
            rp, rq = self.rooms[p], self.rooms[q]
            pts = np.array(pts)
            m = np.zeros((H, W), bool)
            m[pts[:, 1].astype(int), pts[:, 0].astype(int)] = True
            lab, n = ndimage.label(ndimage.binary_dilation(m, iterations=2), np.ones((3, 3)))
            which = lab[pts[:, 1].astype(int), pts[:, 0].astype(int)]
            for k in range(1, n + 1):
                s = pts[which == k] * R + [X0 + R / 2, Z0 + R / 2]
                if len(s) < 6:
                    continue
                c = s.mean(0)
                e, v = np.linalg.eigh(np.cov((s - c).T))
                t = v[:, 1]
                a, b = reach(c, t, 6), reach(c, -t, 6)
                span = np.ptp((s - c) @ t)
                # The narrowest cross direction is the true door line.
                best = (a + b, t, a, b)
                for ang in np.radians(np.arange(-30, 31, 3)):
                    u = np.array([t[0] * np.cos(ang) - t[1] * np.sin(ang), t[0] * np.sin(ang) + t[1] * np.cos(ang)])
                    a, b = reach(c, u, 6), reach(c, -u, 6)
                    if a + b < best[0] - 0.02:
                        best = (a + b, u, a, b)
                w, t, a, b = best
                c = c + t * (a - b) / 2
                nrm = np.array([-t[1], t[0]])
                ext = []
                for sgn in (1, -1):
                    e = 0.0
                    while e < 0.7:
                        o = c + nrm * sgn * (e + 0.05)
                        if reach(o, t, 3) + reach(o, -t, 3) > w + 0.22 or not free[ij(*o)]:
                            break
                        e += 0.05
                    ext.append(e)
                th = sum(ext)
                over = rp["covered"] != rq["covered"]
                if w < 0.25 or w > 5.5 or (sum(ext) < 0.12 and not over) or (w > 3.4 and not over):
                    continue
                cc = c + nrm * (ext[0] - ext[1]) / 2
                g = lambda o: self.height[ij(*o)] if self.label[ij(*o)] >= 0 else -99
                f1, f2 = g(c + nrm * (ext[0] + 0.12)), g(c - nrm * (ext[1] + 0.12))
                side1 = self.label[ij(*(c + nrm * (ext[0] + 0.15)))]
                a, b = (p, q) if side1 == p else (q, p)
                out.append(dict(c=cc, t=t, n=nrm, w=w, th=max(th, 0.0), a=int(a), b=int(b), floor=float(max(f1, f2)), low=float(min(f1, f2)), at=c))
        self.door = out


def reach(g, start=(-17, -13.5), radius=0.2, step=0.5):
    """Where the boy can walk to from the street he starts in."""
    ok = (ndimage.distance_transform_edt(~g.wall) * R > radius) & (g.label >= 0)
    seen = np.zeros(ok.shape, bool)
    seen[ij(*start)] = True
    new = seen.copy()
    while new.any():
        grown = np.zeros_like(seen)
        for ax, s in ((0, 1), (0, -1), (1, 1), (1, -1)):
            grown |= np.roll(new, s, ax) & ok & ~seen & (g.height - np.roll(g.height, s, ax) < step)
        new = grown
        seen |= new
    return seen


def open_up(walls, street, want=0.86):
    """Widens doorways that are too narrow to walk through, and opens one into each room that stays out of reach.

    The plan records worn wall stumps, so some gaps are only 30 cm wide and some rooms look sealed.
    A new opening never touches a third room. Returns the walls, their regions and what was changed.
    """
    g = Regions(walls, street)
    L, out, cut, log = g.label, g.ids("fuera")[0], [], []

    def slot(c, t, n, w, depth):
        a, b = t * w / 2, n * depth / 2
        return Polygon([c + a + b, c + a - b, c - a - b, c - a + b])

    def fits(p, i, j):
        seen = np.unique(L[ndimage.binary_dilation(fill([p]), iterations=2)])
        return set(seen.tolist()) <= {-1, i, j}

    for o in g.door:
        i, j, w = o["a"], o["b"], o["w"]
        if out in (i, j) or w >= 0.7:
            continue
        depth = max(o["th"], 0.3) + 0.14
        tries = ((size, side * (size - w) / 2) for size in np.arange(want, w + 0.04, -0.05) for side in (0, 1, -1, 0.5, -0.5))
        for size, shift in tries:
            p = slot(o["c"] + o["t"] * shift, o["t"], o["n"], size, depth)
            if fits(p, i, j):
                cut.append(p); log.append(("wider", i, j, round(float(w), 2), round(float(size), 2)))
                break
        else:
            log.append(("still narrow", i, j, round(float(w), 2), round(float(w), 2)))

    left = unary_union(walls).difference(unary_union(cut)) if cut else unary_union(walls)
    walls = [p for p in getattr(left, "geoms", [left]) if p.geom_type == "Polygon" and p.area > 0.01]
    g = Regions(walls, street)
    L, cut, seen = g.label, [], reach(g)
    for i, r in enumerate(g.rooms):
        if i == out or not (L == i).any() or seen[L == i].any():
            continue
        best = None
        for j, q in enumerate(g.rooms):
            if j in (i, out) or not seen[L == j].any() or not (q["house"] == r["house"] or (r["kind"] == "corral" and q["kind"] == "calle")):
                continue
            d, near = ndimage.distance_transform_edt(L != j, return_indices=True)
            cells = np.argwhere(L == i)
            dist = d[cells[:, 0], cells[:, 1]] * R
            for k in np.argsort(dist)[:600:6]:
                if dist[k] > 1.3:
                    break
                a = cells[k]; b = near[:, a[0], a[1]]
                v = (b - a)[::-1] * R; l = np.hypot(*v)
                if l < 0.06:
                    continue
                n = v / l; t = np.array([-n[1], n[0]])
                c = np.array([X0 + (a[1] + b[1] + 1) / 2 * R, Z0 + (a[0] + b[0] + 1) / 2 * R])
                p = slot(c, t, n, 0.86, l + 0.16)
                if not fits(p, i, j):
                    continue
                score = l + 0.5 * abs(g.height[tuple(a)] - g.height[tuple(b)]) + (0 if q["kind"] in ("patio", "zaguan", "portico") else 0.5)
                if best is None or score < best[0]:
                    best = (score, p, j)
        if best:
            cut.append(best[1]); log.append(("new", i, best[2], 0.0, 0.86))
        else:
            log.append(("no way in", i, -1, 0.0, 0.0))
    left = unary_union(walls).difference(unary_union(cut)) if cut else unary_union(walls)
    walls = [p for p in getattr(left, "geoms", [left]) if p.geom_type == "Polygon" and p.area > 0.01]
    return walls, Regions(walls, street), log


if __name__ == "__main__":
    import sys
    from PIL import Image, ImageDraw
    from plan import layers, paving, walls
    lay = layers(sys.argv[1])
    w = close(walls(lay))
    g = Regions(w, paving(sys.argv[1]))
    rng = np.random.default_rng(2)
    col = rng.integers(90, 255, (len(g.rooms) + 1, 3)).astype(np.uint8)
    col[g.ids("fuera")[0]] = 255; col[-1] = (60, 40, 30)
    im = Image.fromarray(col[g.label])
    d = ImageDraw.Draw(im)
    p = lambda c: ((c[0] - X0) / R, (c[1] - Z0) / R)
    for o in g.door:
        t, n = o["t"] * o["w"] / 2, o["n"] * max(o["th"], .1) / 2
        d.polygon([p(o["c"] + t + n), p(o["c"] + t - n), p(o["c"] - t - n), p(o["c"] - t + n)], outline=(255, 0, 0))
    for r in g.rooms:
        a, b = p(r["at"]); hh = g.height[ij(*r["at"])]
        d.text((a - 14, b - 5), f"{r['house']}{r['kind'][:3]}{hh:.1f}", fill=(0, 0, 0))
    im.save(sys.argv[2]); print(len(g.door), "doors")
    hm = g.height.copy(); hm[g.label < 0] = np.nan
    n = (hm - np.nanmin(hm)) / (np.nanmax(hm) - np.nanmin(hm)); 
    Image.fromarray(np.nan_to_num((np.sin(n * 60) * .25 + .25 + n * .5) * 255).astype(np.uint8)).save(sys.argv[2].replace(".png", "_h.png"))
