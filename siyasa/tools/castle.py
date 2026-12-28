"""The inside of the castle, after what the archaeologists describe of it.

Documented: an upper enclosure with walls near 10 m, a row of beam holes that points to a roofed
porch, a square tower beside its gate (a door and an arrow slit below, three horseshoe windows on
the first floor, a terrace on top) and, in the open lower enclosure, a vaulted cistern of three
bays built against the wall, with narrow walkways to draw water from. Where each thing stands, its
size, the two terraces, the stairs, the store and the guard room are invented.
Coordinates are metres from the centre of the castle: x to the east, z to the south.
"""
import numpy as np
import shapely
from shapely.geometry import LineString, Point, Polygon, box

from mesh import *
from mesh import shade

UP = [(-24, -11), (14, -15), (22, -2), (10, 10), (-18, 9), (-24, -11)]
LOW = [(22, -2), (52, 4), (60, 24), (30, 40), (-14, 44), (-36, 26), (-24, -11)]
EDGE = -3.5  # the line between the upper terrace and the lower one
TANK = dict(c=(53.1, 15.15), t=np.array([8, 20]) / np.hypot(8, 20), long=10.4, wide=4.9)
RISE = 0.235


class Castle:
    def __init__(self, at, natural):
        self.at, self.natural = np.asarray(at, float), natural
        self.up, self.low = self.at + np.array(UP, float), self.at + np.array(LOW, float)
        self.high = float(natural(*(self.at + [-5.75, 9.4]))) + 0.05  # the sill of the gate
        north = self.up[0] + (self.up[1] - self.up[0]) * np.linspace(0, 1, 40)[:, None]
        self.deep = float(natural(north[:, 0], north[:, 1]).max()) + 4.6  # a terrace level with the old wall walk
        self.inside = Polygon(self.up)
        t = TANK["t"]; n = np.array([-t[1], t[0]])
        self.tc, self.tt, self.tn = self.at + TANK["c"], t, n
        self.tank = Polygon([self.tc + t * i * TANK["long"] / 2 + n * j * TANK["wide"] / 2 for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
        k = np.array(self.tank.exterior.coords)
        self.tank_y = float(natural(k[:, 0], k[:, 1]).max()) + 0.08
        self.decks, self.halls, self.lamps, self.pools, self.solids, self.high_solids = [], [], [], [], [], []

    def ground(self, x, z):
        """The hill, cut down under the two terraces and the cistern."""
        x, z = np.asarray(x, float), np.asarray(z, float)
        y = self.natural(x, z)
        near = np.hypot(x - self.at[0], z - self.at[1]) < 80
        if not near.any():
            return y
        low = self.at[1] + EDGE + 1.6
        y = np.where(near & shapely.contains_xy(self.inside.buffer(0.2), x, z), np.minimum(y, np.where(z < low, self.deep, self.high) - 0.5), y)
        return np.where(near & shapely.contains_xy(self.tank.buffer(-0.4), x, z), np.minimum(y, self.tank_y - 2.2), y)

    def top(self, edge, q):
        """Height of the upper wall at a point: a parapet to look over in the north, and taller elsewhere."""
        if edge == 0:
            return self.deep + 0.62
        base = self.high + 3.0 if q[1] - self.at[1] > EDGE - 1 else self.deep + 3.6
        return max(base, float(self.natural(*q)) + 3.0)

    # ---- helpers in local coordinates
    def rect(self, x0, z0, x1, z1):
        return shapely.affinity.translate(box(x0, z0, x1, z1), *self.at)

    def deck(self, poly, y):
        self.decks.append([round(float(v), 3) for q in list(shapely.geometry.polygon.orient(poly).exterior.coords)[:-1] for v in q] + [round(y, 3)])

    def stop(self, poly, lo=None, hi=None):
        """A piece that stops whoever walks, at every height or only between two."""
        if lo is None and hi is None:
            self.solids.append(poly)
        else:
            self.high_solids.append(dict(p=np.round(np.array(shapely.geometry.polygon.orient(poly).exterior.coords)[:-1], 2).tolist(), lo=round(-1e3 if lo is None else lo, 2), hi=round(1e4 if hi is None else hi, 2)))

    def solid_box(self, x0, z0, x1, z1, y0, y1, mat, cell=0.7, hag=3):
        c = self.at + [(x0 + x1) / 2, (z0 + z1) / 2]
        block(c, (1, 0), (0, 1), box(-(x1 - x0) / 2, y0, (x1 - x0) / 2, y1), z1 - z0, y0, mat, hag=hag, cell=cell)
        flat(self.rect(x0, z0, x1, z1), y1 + 0.004, cell, mat, hag=hag)

    def flight(self, x0, x1, z0, z1, y0, y1, way, floor):
        """Solid steps that climb from y0 to y1 along x ('e', 'w') or z ('n', 's')."""
        n = int(np.ceil((y1 - y0) / RISE)); span = (x1 - x0) if way in "ew" else (z1 - z0)
        for i in range(n):
            a, b = i * span / n, (i + 1) * span / n
            y = y0 + (y1 - y0) * (i + 1) / n
            r = {"e": (x0 + a, z0, x0 + b, z1), "w": (x1 - b, z0, x1 - a, z1), "s": (x0, z0 + a, x1, z0 + b), "n": (x0, z1 - b, x1, z1 - a)}[way]
            self.solid_box(*r, floor, y - 0.004, STONE, cell=1, hag=1)
            self.deck(self.rect(*r), y)
            if y - y0 > 0.5:  # nobody walks into the side of the stair
                self.stop(self.rect(*r), y0 - 0.3, y - 0.62)

    def wall(self, a, b, thick, y0, y1, holes=(), inner=None, mat=EARTH, base=None, lo=None, hi=None, face=1):
        """A wall between two local points. holes: (metres from a, shape above y0, whether you can walk through)."""
        a, b = self.at + a, self.at + b
        ln = np.hypot(*(b - a)); t = (b - a) / ln; n = np.array([-t[1], t[0]]); c = (a + b) / 2
        poly = box(-ln / 2, y0 if base is None else base, ln / 2, y1)
        cut = unary_union([shapely.affinity.translate(h, s - ln / 2, y0) for s, h, _ in holes]) if holes else Polygon()
        block(c, t, n, poly.difference(cut), thick, y0, mat, cell=0.8, side=INT if inner else None)
        if inner:  # plaster on the side of the room
            block(c + n * face * (thick / 2 + 0.012), t, n, box(-ln / 2, y0 - 0.05, ln / 2, inner).difference(cut), 0.024, y0, INT, hag=3, cell=0.5, rim=False)
        s0 = 0.0
        for s, h, door in sorted(holes, key=lambda q: q[0]):
            if door:
                w = h.bounds[2]
                self.stop(LineString([a + t * s0, a + t * (s - w)]).buffer(thick / 2, cap_style="flat"), lo, hi)
                s0 = s + w
        self.stop(LineString([a + t * s0, b]).buffer(thick / 2, cap_style="flat"), lo, hi)

    def beams(self, x0, z0, x1, z1, y, step=0.55, along="x"):
        if along == "x":
            for x in np.arange(x0 + step / 2, x1, step):
                beam([self.at[0] + x, y, self.at[1] + z0], [self.at[0] + x, y, self.at[1] + z1], 0.12, 0.15, WOOD)
        else:
            for z in np.arange(z0 + step / 2, z1, step):
                beam([self.at[0] + x0, y, self.at[1] + z], [self.at[0] + x1, y, self.at[1] + z], 0.12, 0.15, WOOD)

    def hall(self, k, poly, y, c, light, hole=None, doors=()):
        ring = lambda p: np.round(np.array(shapely.geometry.polygon.orient(p).exterior.coords)[:-1], 2).tolist()
        self.halls.append(dict(k=k, p=ring(poly), y=round(y, 3), c=round(c, 2), l=light, doors=[np.round(self.at + d, 2).tolist() for d in doors], **(dict(hole=ring(hole)) if hole else {})))

    def lamp(self, x, y, z, power=2.0):
        self.lamps.append([round(self.at[0] + x, 2), round(y, 2), round(self.at[1] + z, 2), power])

    # ---- the pieces
    def build(self):
        H, D = self.high, self.deep
        big = 200
        upper = self.inside.intersection(self.rect(-big, EDGE, big, big))
        lower = self.inside.intersection(self.rect(-big, -big, big, EDGE))
        flat(upper, H, 0.8, DIRT); flat(lower, D, 0.8, DIRT)
        self.deck(upper, H); self.deck(lower, D)
        self.retaining(H, D)
        self.tower(3.5, 5.0, H)
        self.store(H); self.guards(H); self.porch(D)
        self.cistern()

    def retaining(self, H, D):
        x0, x1 = -22.5, 21.0
        gap = (7.75, 10.0)
        self.wall((x0, EDGE), (x1, EDGE), 0.8, D, H - 0.02, mat=EARTH, base=D - 1)
        self.solids.pop()  # what stops you is the parapet, which leaves the stair free
        self.wall((x0, EDGE), (x1, EDGE), 0.86, D, D + 0.9, mat=STONE, base=D - 1); self.solids.pop()
        for a, b in ((x0, gap[0]), (gap[1], x1)):
            self.solid_box(a, EDGE - 0.22, b, EDGE + 0.22, H - 0.05, H + 0.85, EARTH)
            self.stop(self.rect(a, EDGE - 0.4, b, EDGE + 0.22))
        z0, z1 = -5.9, EDGE - 0.4
        foot = gap[0] - 0.3 * np.ceil((H - D) / RISE)
        self.flight(foot, gap[0], z0, z1, D, H, "e", D - 0.5)
        self.solid_box(gap[0], z0, gap[1], EDGE, D - 0.5, H - 0.004, STONE, hag=1)
        self.deck(self.rect(gap[0], z0, gap[1], EDGE + 0.05), H)
        # A low wall on the open side of the stair and its landing.
        n = 9
        for i in range(n):
            a, b = foot + 1.2 + (gap[0] - foot - 1.2) * i / n, foot + 1.2 + (gap[0] - foot - 1.2) * (i + 1) / n
            y = D + (H - D) * (b - foot) / (gap[0] - foot)
            self.solid_box(a, z0 - 0.26, b, z0, D - 0.5, y + 0.6, STONE)
        self.solid_box(gap[0], z0 - 0.26, gap[1] + 0.26, z0, D - 0.5, H + 0.75, STONE)
        self.solid_box(gap[1], z0, gap[1] + 0.26, EDGE - 0.2, D - 0.5, H + 0.75, STONE)
        self.stop(self.rect(foot + 1.2, z0 - 0.26, gap[1] + 0.26, z0)); self.stop(self.rect(gap[1], z0, gap[1] + 0.26, EDGE))
        self.way = [(-5.6, 6.6), (-4.6, -0.6), (6.6, -1.2), (8.9, -2.0), (8.9, -4.6), (7.4, -4.9), (foot - 0.4, -4.9), (foot - 2, -7.6)]

    def tower(self, cx, cz, H):
        s, th = 4.0, 1.15; i = s - th
        x0, x1, z0, z1 = cx - s, cx + s, cz - s, cz + s
        F0, F1, F2 = H + 0.02, H + 3.72, H + 7.3
        top = F2 - 0.02
        down = min(float(self.natural(*(self.at + q))) for q in ((x0, z0), (x1, z0), (x1, z1), (x0, z1), (cx, cz))) - 1.5
        down = min(down, H - 1)
        door = horseshoe(1.1, 2.15, 1.2); slit = box(-0.07, 0.95, 0.07, 2.0)
        win = shapely.affinity.translate(horseshoe(0.82, 1.95, 1.1).intersection(box(-9, 0.8, 9, 9)), 0, F1 - F0)
        lo, hi = None, F1 - 0.4
        side = dict(inner=F2 - 0.2, base=down)
        # Two walls the whole width, two between them. Each has its holes on both floors.
        N = [(cx - 1.0 - x0, slit, False), (cx - 1.35 - x0, win, False), (cx + 0.75 - x0, win, False)]
        for a, b, holes, face in (((x0, z0 + th / 2), (x1, z0 + th / 2), N, 1), ((x0, z1 - th / 2), (x1, z1 - th / 2), [(cx - x0, win, False)], -1),
                                  ((x1 - th / 2, z0 + th), (x1 - th / 2, z1 - th), [], 1)):
            self.wall(a, b, th, F0, top, holes, face=face, hi=F2 - 0.3, **side)
        a, b = (x0 + th / 2, z0 + th), (x0 + th / 2, z1 - th)
        dz = cz + 0.4 - (z0 + th)
        self.wall(a, b, th, F0, top, [(dz, door, True)], face=-1, hi=F1 - 0.4, **side)
        self.stop(self.rect(x0, z0, x0 + th, z1), F1 - 0.4, F2 - 0.3)  # above the door the wall is whole
        room = self.rect(cx - i, cz - i, cx + i, cz + i)
        flat(room.buffer(0.05), F0, 0.5, FLOOR); flat(self.rect(x0 - 0.02, cz - 0.3, x0 + th, cz + 1.1), F0, 0.5, FLOOR)
        self.deck(self.rect(x0 - 0.02, cz - i, cx + i, cz + i), F0)
        # First flight along the east wall, second along the west one.
        e, w = (cx + i - 1.05, cx + i), (cx - i, cx - i + 1.05)
        za, zb = cz - i + 0.75, cz + i - 0.35
        for y0, y1, (q0, q1) in ((F0, F1, e), (F1, F2, w)):
            self.flight(q0, q1, za, zb, y0, y1, "n", y0)
            hole = self.rect(q0, za, q1, cz + i)
            outer = room if y1 == F1 else self.rect(x0, z0, x1, z1)
            slab = outer.buffer(0.04 if y1 == F1 else 0).difference(hole)
            flat(slab, y1, 0.5, FLOOR); flat(room.buffer(0.03).difference(hole), y1 - 0.26, 0.6, WOOD, up=False)
            for r in (hole,):
                skirt(shapely.geometry.polygon.orient(r, -1), y1 + 0.001, 0.27, WOOD, hag=3)
                c = np.array(r.exterior.coords)
                for p, q in zip(c[:-1], c[1:]):  # and its other face, seen from inside the opening
                    add(WOOD, quad([p[0], y1, p[1]], [p[0], y1 - 0.27, p[1]], [q[0], y1 - 0.27, q[1]], [q[0], y1, q[1]]), np.full((2, 3), 3.0))
            # The slab is walked on in three pieces round the opening.
            ox0, oz0, ox1, oz1 = (v - self.at[k % 2] for k, v in enumerate(outer.bounds))
            for r in ((ox0, oz0, q0, oz1), (q1, oz0, ox1, oz1), (q0, oz0, q1, za)):
                if r[2] - r[0] > 0.01:
                    self.deck(self.rect(*r), y1)
            if oz1 > cz + i:
                self.deck(self.rect(q0, cz + i, q1, oz1), y1)
            # A rail round the opening.
            edge = q0 if q0 > cx else q1
            for z in np.linspace(za + 0.05, cz + i - 0.05, 5):
                beam([self.at[0] + edge, y1, self.at[1] + z], [self.at[0] + edge, y1 + 0.85, self.at[1] + z], 0.07, 0.07, WOOD)
            for h in (0.45, 0.85):
                beam([self.at[0] + edge, y1 + h, self.at[1] + za], [self.at[0] + edge, y1 + h, self.at[1] + cz + i], 0.07, 0.06, WOOD)
            self.stop(self.rect(edge - 0.05, za, edge + 0.05, cz + i), y1 - 0.25, y1 + 1.5)
        self.beams(cx - i, cz - i, e[0], cz + i, F1 - 0.33); self.beams(w[1], cz - i, cx + i, cz + i, F2 - 0.33)
        # The terrace: a parapet with merlons, except over the opening's side, which has it too.
        for a, b, c, d in ((x0, z0, x1, z0 + 0.42), (x0, z1 - 0.42, x1, z1), (x0, z0, x0 + 0.42, z1), (x1 - 0.42, z0, x1, z1)):
            self.solid_box(a, b, c, d, F2 - 0.04, F2 + 0.62, EARTH, hag=5)
            self.stop(self.rect(a, b, c, d), F2 - 0.3, None)
            long = max(c - a, d - b)
            for u in np.linspace(0.3, long - 0.3, 7):
                q = (a + u, b, a + u, d) if c - a > d - b else (a, b + u, c, b + u)
                q = (q[0] - 0.28, q[1], q[2] + 0.28, q[3]) if c - a > d - b else (q[0], q[1] - 0.28, q[2], q[3] + 0.28)
                self.solid_box(*q, F2 + 0.6, F2 + 1.35, EARTH, hag=5)
        self.hall("torre", room, F0, F1 - 0.42, [0.24, 0.14, 0.4], self.rect(e[0], za, e[1], cz + i), [(x0 + th, cz + 0.4), (e[0] - 0.3, zb)])
        self.hall("mirador", room, F1, F2 - 0.42, [0.42, 0.2, 0.25], self.rect(w[0], za, w[1], cz + i), [(e[0] - 0.3, za - 0.3), (w[1] + 0.3, zb)])
        self.hall("azotea", self.rect(x0, z0, x1, z1), F2, 99, [0.95, 0.36, 0], None, [(w[0], za)])
        self.lamp(cx - 1.6, F0 + 2.6, cz + 2.2); self.lamp(cx + 0.3, F0 + 2.7, cz - 2.2, 1.4); self.lamp(cx + 0.4, F1 + 2.5, cz + 2.2)
        self.stairs = [[(x0 - 1.4, cz + 0.4), (cx - 1.2, cz + 0.4), (e[0] + 0.5, cz + i - 0.15)], [(e[0] + 0.5, za - 0.35), (cx + 0.6, za - 0.4), (w[1] + 0.5, cz + i - 0.4), (w[0] + 0.52, cz + i - 0.15)], [(w[0] + 0.52, za - 0.4), (cx, cz)]]

    def house(self, x0, z0, x1, z1, y, door, k, light):
        """A plain room with an earthen roof. door: (which wall, metres along it)."""
        th, c = 0.5, y + 2.85
        h = door[2] if len(door) > 2 else horseshoe(1.1, 2.05, 1.2)
        for name, a, b, face in (("n", (x0, z0 + th / 2), (x1, z0 + th / 2), 1), ("s", (x0, z1 - th / 2), (x1, z1 - th / 2), -1), ("w", (x0 + th / 2, z0 + th), (x0 + th / 2, z1 - th), -1), ("e", (x1 - th / 2, z0 + th), (x1 - th / 2, z1 - th), 1)):
            self.wall(a, b, th, y, c + 0.75, [(door[1], h, True)] if name == door[0] else [], inner=c + 0.05, base=y - 1.2, face=face)
        room = self.rect(x0 + th, z0 + th, x1 - th, z1 - th)
        flat(self.rect(x0 + 0.05, z0 + 0.05, x1 - 0.05, z1 - 0.05), y + 0.02, 0.6, FLOOR); self.deck(self.rect(x0, z0, x1, z1), y + 0.02)
        flat(room.buffer(0.04), c, 0.6, WOOD, up=False); flat(self.rect(x0, z0, x1, z1), c + 0.5, 1, EARTH, hag=5)
        long = "x" if x1 - x0 > z1 - z0 else "z"
        self.beams(x0 + th, z0 + th, x1 - th, z1 - th, c - 0.07, along=long)
        d = {"n": (x0 + door[1], z0 + th), "s": (x0 + door[1], z1 - th), "w": (x0 + th, z0 + th + door[1]), "e": (x1 - th, z0 + th + door[1])}[door[0]]
        self.hall(k, room, y + 0.02, c, light, None, [d])

    def store(self, H):
        """The common granary, with a porch in front."""
        self.house(-17.2, -2.7, -10.6, 5.9, H, ("e", 3.8), "granero", [0.2, 0.12, 0.5])
        self.lamp(-13.8, H + 2.4, -0.4); self.lamp(-13.8, H + 2.4, 3.6)
        for x in np.arange(-16.4, -13.2, 1.55):  # bins of plastered earth along the back wall
            self.solid_box(x, -2.2, x + 1.45, -1.1, H - 0.1, H + 0.95, INT); self.stop(self.rect(x, -2.2, x + 1.45, -1.1))
        self.lean((-10.6, -2.7, -7.9, 5.9), H, (-1, 0))
        self.hall("porche", self.rect(-10.6, -2.6, -7.9, 5.9), H, H + 2.4, [0.55, 0.3, 0.05])

    def guards(self, H):
        self.house(10.3, -2.7, 15.2, 3.6, H, ("w", 2.6), "guardia", [0.2, 0.12, 0.5])
        self.lamp(12.8, H + 2.4, -0.9); self.lamp(12.8, H + 2.4, 1.9)

    def porch(self, D):
        """The long porch that the row of beam holes suggests, against the wall between the terraces."""
        self.lean((-20.4, -7.2, 0.0, EDGE - 0.4), D, (0, 1))
        self.hall("cuadra", self.rect(-20.4, -7.2, 0.0, EDGE - 0.4), D, D + 2.4, [0.5, 0.28, 0.05])

    def lean(self, r, y, up):
        """A tiled roof on posts that leans on a wall. up: the way it rises."""
        x0, z0, x1, z1 = r
        p = self.rect(*r); up = np.array(up, float)
        front = np.array([x1 if up[0] < 0 else x0, z0 if up[1] > 0 else z1], float)
        eave = y + 2.45
        lay_roof(p, [(up, self.at + front)], 99, eave, loose=True, size=0.9)
        skirt(p, lambda x, z: eave + SLOPE * ((x - self.at[0] - front[0]) * up[0] + (z - self.at[1] - front[1]) * up[1]) + 0.05, 0.1, WOOD, hag=9)
        deep = (x1 - x0) if up[0] else (z1 - z0)
        run = (z0, z1) if up[0] else (x0, x1)
        P = lambda s, d, h: [self.at[0] + (front[0] + up[0] * d if up[0] else s), h, self.at[1] + (s if up[0] else front[1] + up[1] * d)]
        beam(P(run[0], 0.3, eave - 0.03), P(run[1], 0.3, eave - 0.03), 0.16, 0.2, WOOD)
        n = max(2, round((run[1] - run[0]) / 2.7))
        for s in np.linspace(run[0] + 0.15, run[1] - 0.15, n + 1):
            beam(P(s, 0.3, y + 0.3), P(s, 0.3, eave - 0.1), 0.17, 0.17, WOOD)
            q = P(s, 0.3, 0); q = (q[0] - self.at[0], q[2] - self.at[1])
            self.solid_box(q[0] - 0.19, q[1] - 0.19, q[0] + 0.19, q[1] + 0.19, y - 0.3, y + 0.32, STONE)
            self.stop(self.rect(q[0] - 0.14, q[1] - 0.14, q[0] + 0.14, q[1] + 0.14))
        for s in np.arange(run[0] + 0.3, run[1], 0.6):
            beam(P(s, 0.0, eave - 0.05), P(s, deep, eave - 0.05 + SLOPE * deep), 0.09, 0.12, WOOD)

    def cistern(self):
        c, t, n, Y = self.tc, self.tt, self.tn, self.tank_y
        long, wide, th = TANK["long"], TANK["wide"], 0.8
        half, r = wide / 2, wide / 2 - th
        spring = Y + 1.45
        low = min(float(self.natural(*(c + t * i * long / 2 + n * j * half))) for i in (-1, 1) for j in (-1, 1)) - 1.0
        bed = Y - 1.5
        arc = lambda a, b, y, m=18: [(a * np.cos(u), y + b * np.sin(u)) for u in np.linspace(0, np.pi, m)]
        void = Polygon([(-r, bed), (r, bed), *arc(r, r, spring)])
        shell = Polygon([(-half, min(low, bed - 0.4)), (half, min(low, bed - 0.4)), *arc(half, half * 0.86, spring + 0.35)])
        body, skin = shapely.segmentize(shell.difference(void), 0.8), shapely.segmentize(void.difference(shapely.affinity.scale(void, 0.985, 0.992)), 0.6)
        inner = long - 2 * th
        k = 10
        for i in range(k):  # n x up is the section, pushed along t
            q = c + t * inner * ((i + 0.5) / k - 0.5)
            block(q, n, t, body, inner / k, Y, EARTH, cell=4, hag=3); block(q, n, t, skin, inner / k, Y, INT, cell=4, hag=3)
        # The sun must not come in between the slices: one closed shell throws the shadow.
        mid = np.array([(-half + 0.3, low), *arc(half - 0.3, half * 0.86 - 0.3, spring + 0.35)[::-1], (half - 0.3, low)])
        for a, b in zip(mid[:-1], mid[1:]):
            p, q = [[(*(c + t * s * long / 2 + n * u), y) for s in (-1, 1)] for u, y in (a, b)]
            f = lambda v: [v[0], v[2], v[1]]
            shade.append(np.array(quad(f(p[0]), f(p[1]), f(q[1]), f(q[0]))))
        door = box(-0.48, Y, 0.48, Y + 1.95)
        for s in (-1, 1):
            q = c + t * s * (long - th) / 2
            face = shell.difference(door) if s < 0 else shell
            block(q, n, t, face, th, Y, EARTH, cell=0.8, hag=3)
            block(c + t * s * (inner / 2 - 0.012), n, t, void.difference(door) if s < 0 else void, 0.024, Y, INT, cell=0.6, hag=3, rim=False)
        # Three bays between two arches, with a wall under water below each.
        P = lambda a, b: c + t * a + n * b
        quadr = lambda a0, a1, b0, b1: shapely.geometry.polygon.orient(Polygon([P(a0, b0), P(a1, b0), P(a1, b1), P(a0, b1)]))
        a0, a1, b = -inner / 2 + 1.0, inner / 2 - 0.35, r - 0.78
        span = (a1 - a0) / 3
        for i in (1, 2):
            arch = Polygon([(-r + 0.16, Y - 9), (r - 0.16, Y - 9), *arc(r - 0.16, r - 0.3, spring - 0.05)])
            block(P(a0 + span * i, 0), n, t, void.difference(arch), 0.42, Y, INT, cell=0.6, hag=3)
            block(P(a0 + span * i, 0), n, t, box(-b, bed, b, Y - 0.32), 0.36, Y, INT, cell=0.6, hag=3)
        for q in ((-inner / 2 - th - 0.05, a0, -r - 0.02, r + 0.02), (a1, inner / 2, -r, r), (a0, a1, -r, -b), (a0, a1, b, r)):
            p = quadr(*q); flat(p, Y, 0.5, FLOOR); self.deck(p, Y)
        pool = quadr(a0, a1, -b, b)
        flat(pool, bed + 0.02, 0.6, INT)
        ring = np.array(pool.exterior.coords)
        for p, q in zip(ring[:-1], ring[1:]):
            add(FLOOR, quad([p[0], Y, p[1]], [p[0], bed, p[1]], [q[0], bed, q[1]], [q[0], Y, q[1]]), np.full((2, 3), 3.0))
        self.stop(pool, None, Y + 0.45)
        self.pools.append(dict(h="castillo", y=round(Y - 0.02, 3), deep=1.4, p=np.round(ring, 2).tolist()))
        for s in (-1, 1):
            self.stop(quadr(-long / 2, long / 2, min(s * r, s * half), max(s * r, s * half)))
        self.stop(quadr(inner / 2, long / 2, -half, half))
        for s in (-1, 1):
            self.stop(quadr(-long / 2, -inner / 2, min(s * 0.48, s * half), max(s * 0.48, s * half)))
        # Steps up to the door from wherever the hill lies in front of it.
        for i in range(8):
            q = P(-long / 2 - 0.17 - 0.32 * i, 0); g = float(self.natural(*q)); y = Y - RISE * (i + 1)
            if g > y - 0.04:
                break
            block(q, n, t, box(-0.75, g - 0.8, 0.75, y - 0.004), 0.34, g, STONE, cell=1)
            p = quadr(-long / 2 - 0.34 - 0.32 * i, -long / 2 - 0.32 * i, -0.75, 0.75); flat(p, y, 0.8, STONE, hag=1); self.deck(p, y)
        for a in (-0.6, 0.5):
            q = P(a * inner / 2, 0); self.lamps.append([round(q[0], 2), round(Y + 1.75, 2), round(q[1], 2), 2.0])
        room = quadr(-inner / 2, inner / 2, -r, r)
        self.hall("aljibe", room, Y, spring + r - 0.35, [0.14, 0.09, 0.42], None, [P(-inner / 2, 0) - self.at])
        self.mouth = P(-long / 2 - 2.4, 0)

    def head(self):
        local = lambda pts: [np.round(self.at + p, 2).tolist() for p in pts]
        return dict(up=np.round(self.up[:-1], 1).tolist(), low=np.round(self.low, 1).tolist(), halls=self.halls, high=self.high_solids, way=local(self.way), tower=[local(s) for s in self.stairs], mouth=np.round(self.mouth, 2).tolist())
