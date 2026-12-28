"""Reads the published vector plan of the excavated quarter (ATARAL 317_01) as wall polygons.

World space: metres, +X east, +Z south, origin near the patio of house 5.
"""
import numpy as np
import pymupdf
import shapely
from shapely.geometry import LineString, Polygon, box
from shapely.ops import polygonize, unary_union

PT = 14.172  # points per metre at 1:200
OX, OZ = 840.0, 610.0


def px(x, y):
    """World position of a pixel in the 2000 px wide preview of the plan, used to place seeds by eye."""
    return (((x - 127) / 2.0928 + 424.72 - OX) / PT, ((y - 1735) / 2.0928 + 993.76 - OZ) / PT)


def layers(path):
    out = {}
    for d in pymupdf.open(path)[0].get_drawings():
        for it in d["items"]:
            if it[0] == "l":
                pts = [it[1], it[2]]
            elif it[0] == "c":
                a, b, c, e = (np.array([p.x, p.y]) for p in it[1:5])
                t = np.linspace(0, 1, 9)[:, None]
                pts = (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * e
            elif it[0] == "qu":
                q = it[1]
                pts = [q.ul, q.ur, q.lr, q.ll, q.ul]
            else:
                continue
            p = np.array([[q[0], q[1]] for q in pts], float)
            out.setdefault(d["layer"], []).append((p - [OX, OZ]) / PT)
    return out


def paving(path):
    """The streets and patios, which the drawing shades in grey."""
    out = []
    for d in pymupdf.open(path)[0].get_drawings():
        if d["layer"] == "TramaPatios" and d["type"] == "fs":
            pts = [q for it in d["items"] for q in (it[1:] if it[0] == "l" else [it[1].ul, it[1].ur, it[1].lr, it[1].ll] if it[0] == "qu" else [it[1].tl, it[1].tr, it[1].br, it[1].bl] if it[0] == "re" else [])]
            if len(pts) > 2:
                out.append(shapely.MultiPoint([((q.x - OX) / PT, (q.y - OZ) / PT) for q in pts]).convex_hull.buffer(0.02))
    return [p for p in out if p.geom_type == "Polygon"]


def walls(lay):
    """Closed outlines whose inside is hatched are walls."""
    lines = [LineString(p) for k in ("Seccion", "SeccionR") for p in lay[k] if np.ptp(p, 0).max() > 1e-4]
    # Walls that the drawing cuts at the edge of the dig, or that leave small gaps, need closing.
    ends = {}
    for l in lines:
        for c in (l.coords[0], l.coords[-1]):
            ends.setdefault((round(c[0], 2), round(c[1], 2)), []).append(c)
    loose = [v[0] for v in ends.values() if len(v) == 1]
    extra = []
    for i, a in enumerate(loose):
        d = sorted((np.hypot(a[0] - b[0], a[1] - b[1]), j) for j, b in enumerate(loose) if j != i)
        if d and d[0][0] < 0.9:
            extra.append(LineString([a, loose[d[0][1]]]))
    ext = []
    for l in lines:  # overshoot a little so that near misses cross
        c = np.array(l.coords)
        u, v = c[0] - c[1], c[-1] - c[-2]
        c[0] += u / (np.hypot(*u) + 1e-9) * 0.012
        c[-1] += v / (np.hypot(*v) + 1e-9) * 0.012
        ext.append(LineString(c))
    net = unary_union(ext + extra)
    hatch = shapely.STRtree([LineString(p) for p in lay["Trama"]])
    out = []
    for g in polygonize(net):
        if g.area < 0.004:
            continue
        core = g.buffer(-0.03)
        if core.is_empty:
            core = g
        n = sum(hatch.geometries[i].intersection(core).length for i in hatch.query(core))
        if n / core.area > 4:
            out.append(g)
    # Hatch that no closed outline explains: fill it from the hatch itself.
    cover = unary_union(out).buffer(0.02)
    rest = [l.difference(cover) for l in hatch.geometries]
    fill = unary_union([r.buffer(0.09, cap_style="flat") for r in rest if r.length > 0.08]).buffer(0.05).buffer(-0.1).buffer(0.05)
    parts = [p for p in getattr(fill, "geoms", [fill]) if p.area > 0.05]
    w = unary_union(out + parts).buffer(0.012, join_style="mitre").buffer(-0.012, join_style="mitre")
    return [p.simplify(0.02) for p in getattr(w, "geoms", [w]) if p.area > 0.015]


if __name__ == "__main__":
    import sys
    from PIL import Image, ImageDraw
    lay = layers(sys.argv[1])
    W = walls(lay)
    print(len(W), "wall polygons", sum(p.area for p in W))
    S = 30
    im = Image.new("RGB", (68 * S, 60 * S), "white")
    d = ImageDraw.Draw(im)
    f = lambda c: [((x + 35) * S, (z + 32) * S) for x, z in c]
    for l in lay["Proyeccion"]:
        d.line(f(l), fill=(120, 160, 255))
    for p in W:
        d.polygon(f(p.exterior.coords), fill=(120, 90, 60))
    for p in W:
        for h in p.interiors:
            d.polygon(f(h.coords), fill="white")
    im.save(sys.argv[2])
