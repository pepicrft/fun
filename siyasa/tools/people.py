"""Builds public/gente.bin.gz and the skin textures: the people of Siyâsa.

    python people.py <makehuman/data> <makehuman system assets> <public dir>

Bodies are MakeHuman meshes. Tunics and veils are simulated cloth. Each person is one mesh whose
vertices are stored for every frame of a short loop, so the page plays them without a skeleton.
Space: metres, Y up, facing +Z.
"""
import gzip
import json
import multiprocessing as mp
import sys
from pathlib import Path

import numba as nb
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.interpolate import CubicSpline, PchipInterpolator
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes

from animals import herd, lathe

DATA, SYS, OUT = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
SKIN, CLOTH, VEIL, HAIR, EYE, LEATHER, CLAY = range(7)

# ---------------------------------------------------------------- MakeHuman base
V, VT, F, FT, eyes = [], [], [], [], {"l": set(), "r": set()}
g = ""
for line in open(DATA / "3dobjs/base.obj"):
    t = line.split()
    if not t: continue
    if t[0] == "v": V.append([float(x) for x in t[1:4]])
    elif t[0] == "vt": VT.append([float(x) for x in t[1:3]])
    elif t[0] == "g": g = t[1]
    elif t[0] == "f":
        c = [p.split("/") for p in t[1:]]
        if g == "body":
            for tri in ((0, 1, 2), (0, 2, 3))[: len(c) - 2]:
                F.append([int(c[i][0]) - 1 for i in tri]); FT.append([int(c[i][1]) - 1 for i in tri])
        elif g in ("helper-l-eye", "helper-r-eye"):
            eyes[g[7]].update(int(p[0]) - 1 for p in c)
V, VT, F, FT = np.array(V), np.array(VT), np.array(F), np.array(FT)
BODY = np.unique(F)
skel = json.load(open(DATA / "rigs/default.mhskel"))
bones = skel["bones"]
raw_w = json.load(open(DATA / "rigs/default_weights.mhw"))["weights"]
order, seen = [], set()


def visit(b):
    if b in seen: return
    if bones[b]["parent"]: visit(bones[b]["parent"])
    seen.add(b); order.append(b)


for b in bones: visit(b)
W = np.zeros((len(V), len(order)))
for i, b in enumerate(order):
    for v, w in raw_w.get(b, []): W[v, i] = w
W[W.sum(1) == 0, order.index("head")] = 1
W /= W.sum(1, keepdims=True)


def target(v, name, w):
    if w:
        for line in open(DATA / "targets" / (name + ".target")):
            if line[0] != "#" and line.strip():
                t = line.split()
                v[int(t[0])] += w * np.array([float(x) for x in t[1:4]])


def body(sex, ages, muscle=0.0, weight=0.0, african=0.15, extra=()):
    v = V.copy()
    for age, aw in ages.items():
        target(v, f"macrodetails/caucasian-{sex}-{age}", aw * (1 - african))
        target(v, f"macrodetails/african-{sex}-{age}", aw * african)
        for mn, mw in {"min": max(-muscle, 0), "average": 1 - abs(muscle), "max": max(muscle, 0)}.items():
            for kn, kw in {"min": max(-weight, 0), "average": 1 - abs(weight), "max": max(weight, 0)}.items():
                target(v, f"macrodetails/universal-{sex}-{age}-{mn}muscle-{kn}weight", aw * mw * kw)
    for n, w in extra: target(v, n, w)
    v = v * 0.1
    v[:, 1] -= v[BODY, 1].min()
    return v


def R(axis, deg):
    a = np.asarray(axis, float); a = a / np.linalg.norm(a); t = np.radians(deg)
    K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + np.sin(t) * K + (1 - np.cos(t)) * K @ K


def align(a, b):
    a, b = a / np.linalg.norm(a), np.asarray(b, float) / np.linalg.norm(b)
    ax = np.cross(a, b); s = np.linalg.norm(ax)
    return np.eye(3) if s < 1e-8 else R(ax, np.degrees(np.arctan2(s, a @ b)))


X, Y, Z = np.eye(3)
euler = lambda e: R(Y, e[1]) @ R(Z, e[2]) @ R(X, e[0])


class Rig:
    def __init__(self, v):
        self.v = v
        J = {k: v[i].mean(0) for k, i in skel["joints"].items()}
        self.head = {b: J[bones[b]["head"]] for b in bones}
        self.tail = {b: J[bones[b]["tail"]] for b in bones}

    def pose(self, p):
        H, T = self.head, self.tail
        G = {}
        rot = {}
        # Directions for the limbs come from two-bone IK once the trunk is placed.
        done = {}
        for b in order:
            par = bones[b]["parent"]
            if par is None:
                r = euler(p.get("root", (0, 0, 0)))
                hip = (H["upperleg01.L"] + H["upperleg01.R"]) / 2
                G[b] = (r, np.asarray(p["hip"], float) - r @ hip); continue
            Rp, tp = G[par]
            r = Rp
            side = b[-1] if b[-2:] in (".L", ".R") else ""
            base = b.split(".")[0]
            if base in ("spine05", "spine04", "spine03", "spine02", "spine01"):
                r = Rp @ euler(np.array(p.get("spine", (0, 0, 0))) / 5)
            elif base in ("neck01", "neck02", "neck03", "head"):
                r = Rp @ euler(np.array(p.get("neck", (0, 0, 0))) * (0.2 if base != "head" else 0.4))
            elif base in ("upperarm01", "upperleg01"):
                arm = base == "upperarm01"
                o = Rp @ H[b] + tp
                mid, end = ("lowerarm01", "wrist") if arm else ("lowerleg01", "foot")
                a, c = np.linalg.norm(H[f"{mid}.{side}"] - H[b]), np.linalg.norm(H[f"{end}.{side}"] - H[f"{mid}.{side}"])
                goal, pole = p[("hand" if arm else "foot") + side]
                goal = np.asarray(goal, float); d = goal - o
                L = min(np.linalg.norm(d), (a + c) * 0.995); u = d / np.linalg.norm(d)
                k = (a * a - c * c + L * L) / (2 * L); h = np.sqrt(max(a * a - k * k, 0))
                q = np.asarray(pole, float); q = q - (q @ u) * u; q /= np.linalg.norm(q)
                knee = o + u * k + q * h
                done[mid + side] = (o + u * L) - knee
                done[b] = knee - o
                r = align(Rp @ (H[f"{mid}.{side}"] - H[b]), knee - o) @ Rp
            elif base in ("lowerarm01", "lowerleg01"):
                end = "wrist" if base == "lowerarm01" else "foot"
                r = align(Rp @ (H[f"{end}.{side}"] - H[b]), done[base + side]) @ Rp
            elif base == "foot":
                toe = p.get("toe" + side)
                if toe is not None:
                    r = align(Rp @ (T[b] - H[b]), toe) @ Rp
            elif base == "wrist":
                aim = p.get("palm" + side)
                if aim is not None:
                    r = align(Rp @ (H[f"finger3-1.{side}"] - H[b]), aim) @ Rp
            elif base.startswith("finger"):
                f, k = int(base[6]), int(base[8])
                across = H[f"finger2-1.{side}"] - H[f"finger5-1.{side}"]
                s = 1 if side == "L" else -1
                r = Rp @ R(across, -s * p.get("curl" + side, 1.0) * [18, 26, 20][k - 1] * (0.4 if f == 1 else 1 + 0.12 * (f - 2)))
            G[b] = (r, Rp @ H[b] + tp - r @ H[b])
        Rs, Ts = np.stack([G[b][0] for b in order]), np.stack([G[b][1] for b in order])
        M, t = np.einsum("vb,bij->vij", W, Rs), W @ Ts
        return np.einsum("vij,vj->vi", M, self.v) + t, G


def normals(v, f):
    n = np.zeros_like(v)
    c = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    for i in range(3): np.add.at(n, f[:, i], c)
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)


# ---------------------------------------------------------------- garments
def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)


def segdist(p, a, b):
    t = np.clip(((p - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)
    return np.linalg.norm(p - a - t[..., None] * (b - a), axis=-1), t


def tidy(v, f, keep, trim=None):
    f = f[keep]
    # Only the largest connected piece.
    lab = np.arange(len(v))
    while True:
        m = np.minimum.reduce([lab[f[:, 0]], lab[f[:, 1]], lab[f[:, 2]]])
        n = lab.copy()
        for i in range(3): np.minimum.at(n, f[:, i], m)
        if (n == lab).all(): break
        lab = n
    big = np.bincount(lab[f[:, 0]]).argmax()
    f = f[lab[f[:, 0]] == big]
    u, inv = np.unique(f, return_inverse=True)
    v, f = v[u], inv.reshape(-1, 3)
    # Even out marching-cubes slivers, holding the borders.
    e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
    se = np.sort(e, 1)
    uq, cnt = np.unique(se, axis=0, return_counts=True)
    border = np.zeros(len(v), bool); border[uq[cnt == 1].ravel()] = True
    if trim is not None:  # slide the ragged edge of an opening along the cloth onto a clean outline
        rim = uq[cnt == 1]
        for it in range(40):
            n = normals(v, f); g, d = trim(v)
            on = border & (np.abs(g) < .9)
            t = d - (d * n).sum(1, keepdims=True) * n
            go = -(g / np.maximum((t * t).sum(1), 1e-9))[:, None] * t
            ln = np.linalg.norm(go, axis=1, keepdims=True); go *= np.minimum(1, .006 / np.maximum(ln, 1e-9))
            v = np.where(on[:, None], v + go * .6, v)
            s, k = np.zeros_like(v), np.zeros(len(v))
            for a, b in ((0, 1), (1, 0)):
                np.add.at(s, rim[:, a], v[rim[:, b]]); np.add.at(k, rim[:, a], 1)
            v = np.where(on[:, None], v + (s / np.maximum(k, 1)[:, None] - v) * .35, v)
    for it in range(12):
        s, d = np.zeros_like(v), np.zeros(len(v))
        for a, b in ((0, 1), (1, 0)):
            np.add.at(s, uq[:, a], v[uq[:, b]]); np.add.at(d, uq[:, a], 1)
        m = s / d[:, None]
        v = np.where(border[:, None], v, v + (m - v) * (0.5 if it % 2 else -0.52))
    return v, f, border


def tunic(rig, hem, flare, sleeve, res):
    v, H = rig.v, rig.head
    arm = np.zeros(len(v))
    for i, b in enumerate(order):
        if any(b.startswith(k) for k in ("upperarm", "lowerarm", "wrist", "finger", "metacarpal", "shoulder")): arm += W[:, i]
    trunk = BODY[arm[BODY] < 0.35]
    hip, neck = H["upperleg01.L"][1], H["neck01"][1]
    ys = np.linspace(hem - 0.1, neck + 0.08, 60)
    hw, hd, cz = [], [], []
    for y in ys:
        s = trunk[np.abs(v[trunk, 1] - max(y, hip - 0.02)) < 0.03]
        q = v[s]
        hw.append(np.abs(q[:, 0]).max()); hd.append(np.ptp(q[:, 2]) / 2); cz.append((q[:, 2].max() + q[:, 2].min()) / 2)
    hw, hd, cz = (np.convolve(np.pad(np.array(a), 4, "edge"), np.ones(9) / 9, "valid") for a in (hw, hd, cz))
    drop = np.clip((hip + 0.08 - ys) / (hip - hem), 0, 1.2)
    hw = np.maximum(hw, 0.12) + 0.03 + flare * drop; hd = np.maximum(hd, .1) + 0.032 + flare * 0.95 * drop
    lo, hi = np.array([-0.8, hem, -0.55]), np.array([0.8, neck + 0.1, 0.6])
    n = np.ceil((hi - lo) / res).astype(int)
    P = np.stack(np.meshgrid(*[lo[i] + np.arange(n[i]) * res for i in range(3)], indexing="ij"), -1)
    a, b, c = (np.interp(P[..., 1], ys, q) for q in (hw, hd, cz))
    d = (np.sqrt((P[..., 0] / a) ** 2 + ((P[..., 2] - c) / b) ** 2) - 1) * np.minimum(a, b)
    d = np.maximum(d, P[..., 1] - neck - 0.03)
    ends = {}
    for s in "LR":
        A, B, C = H[f"upperarm01.{s}"], H[f"lowerarm01.{s}"], H[f"wrist.{s}"]
        d1, t1 = segdist(P, A, B); d2, t2 = segdist(P, B, C + (C - B) * 0.3)
        d = smin(d, np.minimum(d1 - (0.088 + (sleeve - 0.088) * 0.4 * t1), d2 - (0.088 + (sleeve - 0.088) * (0.4 + 0.6 * t2))), 0.05)
        ends[s] = (B, C)
    v2, f, _, _ = marching_cubes(d, 0, spacing=(res,) * 3)
    v2 = v2 + lo
    f = f[:, ::-1] if ((normals(v2, f) * (v2 - v2.mean(0))).sum() < 0) else f
    c = v2[f].mean(1)
    keep = ~((c[:, 1] > neck - 0.045 + 0.35 * np.hypot(c[:, 0], 0) - 0.12 * np.maximum(c[:, 2] - H["neck01"][2], 0) * 3) & (np.hypot(c[:, 0], c[:, 2] - H["neck01"][2]) < 0.095))
    for s, (B, C) in ends.items():
        # Opens the cuff. Only near the arm: the same plane also crosses the skirt.
        keep &= (((c - B) @ (C - B)) / ((C - B) @ (C - B)) < 0.97) | (segdist(c, B, C + (C - B) * 0.3)[0] > sleeve + 0.05)
    return tidy(v2, f, keep)


def veil(rig, res):
    v, H = rig.v, rig.head
    top = v[BODY, 1].max(); hd = v[BODY[v[BODY, 1] > top - 0.2]]
    c0 = (hd.max(0) + hd.min(0)) / 2
    sh = H["upperarm01.L"][1]
    lo, hi = np.array([-0.36, sh - 0.13, -0.4]), np.array([0.36, top + 0.1, 0.4])
    n = np.ceil((hi - lo) / res).astype(int)
    P = np.stack(np.meshgrid(*[lo[i] + np.arange(n[i]) * res for i in range(3)], indexing="ij"), -1)
    r = np.array([np.ptp(hd[:, 0]) / 2 + .022, 0.155, np.ptp(hd[:, 2]) / 2 + .02])
    q = (P - [0, top - 0.128, c0[2]]) / r
    d = (np.linalg.norm(q, axis=-1) - 1) * r.min()
    y = P[..., 1]
    k = np.clip((H["neck03"][1] + 0.05 - y) / (H["neck03"][1] + 0.05 - sh + 0.13), 0, 1)
    a, b = 0.098 + 0.18 * k ** 0.75, 0.102 + 0.085 * k ** 0.8
    body_d = np.maximum((np.sqrt((P[..., 0] / a) ** 2 + ((P[..., 2] - H["neck02"][2] - 0.01) / b) ** 2) - 1) * np.minimum(a, b), y - H["neck03"][1] - 0.06)
    d = smin(d, body_d, 0.05)
    v2, f, _, _ = marching_cubes(d, 0, spacing=(res,) * 3)
    v2 = v2 + lo
    f = f[:, ::-1] if ((normals(v2, f) * (v2 - v2.mean(0))).sum() < 0) else f
    c = v2[f].mean(1)
    chin, brow = H["jaw"][1] - 0.056, top - 0.052
    fy = (chin + brow) / 2
    ax, ay = 0.066, (brow - chin) / 2
    keep = ~((c[:, 2] > c0[2] + 0.02) & ((c[:, 0] / ax) ** 2 + ((c[:, 1] - fy) / ay) ** 2 < 1))
    def outline(p):
        g = (p[:, 0] / ax) ** 2 + ((p[:, 1] - fy) / ay) ** 2 - 1
        g[p[:, 2] < c0[2]] = 9
        return g, np.stack([2 * p[:, 0] / ax ** 2, 2 * (p[:, 1] - fy) / ay ** 2, np.zeros(len(p))], 1)
    return tidy(v2, f, keep, outline)


@nb.njit(cache=True, fastmath=True)
def relax(p, e, rest, w, k, iters):
    for _ in range(iters):
        for i in range(len(e)):
            a, b = e[i, 0], e[i, 1]
            dx, dy, dz = p[b, 0] - p[a, 0], p[b, 1] - p[a, 1], p[b, 2] - p[a, 2]
            l = (dx * dx + dy * dy + dz * dz) ** 0.5 + 1e-9
            s = w[a] + w[b]
            if s == 0: continue
            c = (l - rest[i]) / l / s * k[i]
            p[a, 0] += dx * c * w[a]; p[a, 1] += dy * c * w[a]; p[a, 2] += dz * c * w[a]
            p[b, 0] -= dx * c * w[b]; p[b, 1] -= dy * c * w[b]; p[b, 2] -= dz * c * w[b]


class Garment:
    def __init__(self, v, f, border, margin, belt=None, pin=None, yoke=None, legs=None):
        self.legs = legs  # body points of the legs and trunk, and the height of the waist
        self.f, self.p, self.old, self.margin, self.rest_v = f, v.copy(), v.copy(), margin, v.copy()
        e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
        o = np.concatenate([f[:, 2], f[:, 0], f[:, 1]])
        s = np.sort(e, 1)
        k = s[:, 0].astype(np.int64) * len(v) + s[:, 1]
        idx = np.argsort(k, kind="stable"); ks = k[idx]
        first = np.concatenate([[True], ks[1:] != ks[:-1]])
        edges = s[idx][first]
        twin = np.nonzero(~first)[0]
        bend = np.stack([o[idx][twin], o[idx][twin - 1]], 1)
        L = lambda q: np.linalg.norm(v[q[:, 0]] - v[q[:, 1]], axis=1)
        rest = L(edges)
        if belt is not None:  # a sash gathers the waist
            m = np.abs(v[edges].mean(1)[:, 1] - belt[0]) < 0.018
            m &= np.abs(v[edges].mean(1)[:, 0]) < 0.24
            rest = np.where(m, rest * belt[1], rest)
        self.e = np.concatenate([edges, bend]).astype(np.int64)
        self.rest = np.concatenate([rest, L(bend)])
        self.k = np.concatenate([np.full(len(edges), 0.9), np.full(len(bend), 0.10)])
        rng = np.random.default_rng(3)
        q = rng.permutation(len(self.e))
        self.e, self.rest, self.k = self.e[q], self.rest[q], self.k[q]
        self.w = np.ones(len(v))
        self.skirt = np.zeros(len(v), bool) if legs is None else v[:, 1] < legs[1]
        self.pin = np.zeros(len(v), bool) if pin is None else pin
        self.w[self.pin] = 0
        # The yoke hangs from the shoulders: its points keep their place over the skin below them.
        self.yoke = np.zeros(0, int)
        if yoke is not None:
            self.yoke, B, Bn = yoke
            d, self.near = cKDTree(B).query(v[self.yoke], k=6)
            self.near_w = 1 / (d + 1e-3); self.near_w /= self.near_w.sum(1, keepdims=True)
            q = (B[self.near] * self.near_w[..., None]).sum(1); n = (Bn[self.near] * self.near_w[..., None]).sum(1)
            self.lift = np.maximum(((v[self.yoke] - q) * n).sum(1), margin); self.w[self.yoke] = 0

    def step(self, dt, B, Bn, Bold, tree, pinned):
        p = self.p
        vel = (p - self.old) * 0.985
        lim = np.linalg.norm(vel, axis=1, keepdims=True)
        vel *= np.minimum(1, 0.03 / (lim + 1e-9))
        self.old = p.copy()
        p = p + vel; p[:, 1] -= 9.8 * dt * dt
        if self.pin.any(): p[self.pin] = pinned[self.pin]
        if len(self.yoke):
            q = (B[self.near] * self.near_w[..., None]).sum(1); n = (Bn[self.near] * self.near_w[..., None]).sum(1)
            p[self.yoke] = q + n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-9) * self.lift[:, None]
        for _ in range(3):
            relax(p, self.e, self.rest, self.w, self.k, 5)
            d, i = tree.query(p, k=3, workers=1)
            wt = 1 / (d + 1e-4); wt /= wt.sum(1, keepdims=True)
            q = (B[i] * wt[..., None]).sum(1); n = (Bn[i] * wt[..., None]).sum(1); n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-9
            s = ((p - q) * n).sum(1)
            hit = (s < self.margin) & (d[:, 0] < 0.09) & (self.w > 0)
            p[hit] += n[hit] * (self.margin - s[hit])[:, None]
            # Cloth that rests on the body moves with it.
            mv = ((B - Bold)[i] * wt[..., None]).sum(1)
            self.old[hit] += (p[hit] - mv[hit] - self.old[hit]) * 0.35
            if self.legs is not None: self.outside(p, B)
            low = p[:, 1] < 0.008
            p[low, 1] = 0.008
            self.old[low] = self.old[low] * 0.3 + p[low] * 0.7
        self.p = p


def _dirs(n=40):
    a = np.arange(n) / n * 2 * np.pi
    return np.stack([np.sin(a), np.cos(a)])


DIRS, BAND = _dirs(), 0.035


def outside(self, p, B):
    """A robe hangs around both legs at once, so it never crosses the outline that wraps them."""
    who, waist = self.legs
    q = B[who]; n = int(waist / BAND) + 2
    k = np.clip((q[:, 1] / BAND).astype(int), 0, n - 1)
    order = np.argsort(k); s = (q[:, [0, 2]] @ DIRS)[order]
    first = np.searchsorted(k[order], np.arange(n)); full = np.diff(np.append(first, len(k))) > 0
    H = np.full((n, DIRS.shape[1]), -1.0); H[full] = np.maximum.reduceat(s, first[full])
    H[1:-1] = np.maximum(H[1:-1], (H[:-2] + H[2:]) / 2)
    m = np.nonzero((p[:, 1] > 0.10) & (p[:, 1] < waist) & (np.abs(p[:, 0]) < .5) & self.skirt)[0]
    f = p[m, 1] / BAND - .5; i = np.clip(f.astype(int), 0, n - 2); f = np.clip(f - i, 0, 1)[:, None]
    gap = p[m][:, [0, 2]] @ DIRS - (H[i] * (1 - f) + H[i + 1] * f)
    j = gap.argmax(1); g = gap[np.arange(len(m)), j]
    hit = g < self.margin; m, j, g = m[hit], j[hit], self.margin - g[hit]
    move = DIRS[:, j].T * g[:, None]
    p[m, 0] += move[:, 0]; p[m, 2] += move[:, 1]
    self.old[m, 0] += move[:, 0] * .8; self.old[m, 2] += move[:, 1] * .8


Garment.outside = outside


# ---------------------------------------------------------------- loops of daily life
S = lambda x: np.sin(2 * np.pi * x)
C = lambda x: np.cos(2 * np.pi * x)


def walk(ph, r, arms=True, stride=0.30, lift=0.11, lean=3):
    H = r.head; h = (H["upperleg01.L"][1]); an = H["foot.L"][1]
    k = h / 0.9
    p = dict(hip=(0.012 * S(ph), h - 0.028 * k + 0.014 * C(2 * ph), 0), root=(lean, 5 * S(ph + .25), 1.5 * S(ph)), spine=(1, -9 * S(ph + .25), -2 * S(ph)), neck=(-2, 3 * S(ph + .25), 0))
    for s, o in (("L", 0.0), ("R", 0.5)):
        t = (ph + o) % 1; sx = 1 if s == "L" else -1
        if t < 0.6:
            z = stride * (1 - 2 * t / 0.6); y = 0.0; pitch = -0.25 * max(0, 1 - t / 0.12) + 0.75 * max(0, (t - 0.42) / 0.18)
            y = 0.055 * max(0, (t - 0.42) / 0.18) ** 1.3
        else:
            u = (t - 0.6) / 0.4; e = u * u * (3 - 2 * u)
            z = -stride + 2 * stride * e; y = lift * np.sin(np.pi * u) * (1 - 0.35 * u) + 0.055 * (1 - u) ** 2; pitch = 0.75 * (1 - u) ** 1.5 - 0.25 * u ** 3
        p["foot" + s] = ((sx * 0.075 * k, an + y * k, z * k - 0.03), (sx * 0.12, 0, 1))
        p["toe" + s] = (sx * 0.12, -0.45 - pitch, 1)
        sh = H[f"upperarm01.{s}"]
        sw = 0.21 * S(ph + (0.25 if s == "R" else 0.75)) if arms else 0
        p["hand" + s] = ((sx * (sh[0] * sx + 0.085), sh[1] - 0.485 * k + 0.05 * abs(sw), 0.05 + sw), (sx * 0.5, -0.2, -1))
    return p


def cross(r, y=0.115):
    p = dict(hip=(0, y, -0.02), root=(-8, 0, 0))
    k = r.head["upperleg01.L"][1] / 0.9
    p["footL"] = ((-0.10 * k, 0.065, 0.30 * k), (1, 0.42, 0.35)); p["footR"] = ((0.13 * k, 0.075, 0.24 * k), (-1, 0.42, 0.35))
    p["toeL"] = (-1, -0.25, 0.25); p["toeR"] = (1, -0.25, 0.25)
    return p


def kneel(r, up=0.0):
    k = r.head["upperleg01.L"][1] / 0.9
    p = dict(hip=(0, 0.27 * k + up, -0.17), root=(4, 0, 0))
    for s, sx in (("L", 1), ("R", -1)):
        p["foot" + s] = ((sx * 0.085, 0.075, -0.27 * k), (sx * 0.25, 0.15, 1)); p["toe" + s] = (-sx * 0.2, -0.35, -1)
    return p


def stand(ph, r, sway=0.008):
    h, an = r.head["upperleg01.L"][1], r.head["foot.L"][1]
    p = dict(hip=(sway * S(ph), h - 0.012, 0), root=(0, 0, -1.2 * S(ph)), spine=(1.2 * S(2 * ph), 3 * S(ph), 1.2 * S(ph)))
    p["footL"] = ((0.10, an, 0.03), (0.2, 0, 1)); p["footR"] = ((-0.11, an, -0.05), (-0.25, 0, 1))
    p["toeL"] = (0.25, -.45, 1); p["toeR"] = (-0.3, -.45, 1)
    return p


def wait(ph, r):  # standing still, arms loose
    p = stand(ph, r); k = r.head["upperleg01.L"][1] / 0.9; p["neck"] = (2 * S(2 * ph), 12 * S(ph), 0)
    for s, sx in (("L", 1), ("R", -1)):
        sh = r.head[f"upperarm01.{s}"]
        p["hand" + s] = ((sh[0] + sx * 0.08, sh[1] - 0.485 * k, 0.05 + .01 * S(ph)), (sx * 0.5, -0.2, -1))
    return p


def talk(ph, r):
    p = stand(ph, r); s = r.head["upperarm01.L"]
    p["neck"] = (3 + 4 * S(ph * 2), 7 * S(ph), 2 * S(ph + .3))
    p["handL"] = ((0.17, s[1] - 0.36, 0.20), (1, -0.4, -.5)); p["palmL"] = (-1, 0.05, .35)
    p["handR"] = ((-0.24 - 0.05 * S(ph), s[1] - 0.30 + 0.07 * S(2 * ph), 0.30 + 0.05 * C(ph)), (-1, -0.7, -.3)); p["palmR"] = (-.25, .45 + .3 * S(2 * ph), 1)
    p["curlR"], p["curlL"] = 0.7, 1.1
    return p


def braid(ph, r):  # working esparto grass on the lap
    p = cross(r); p["spine"] = (24, 0, 1.5 * S(ph)); p["neck"] = (4, 2 * S(ph), 0)
    a = 0.045 * S(2 * ph)
    p["handL"] = ((0.075 + abs(a) * .8, 0.36 + a * .5, 0.34), (1, -.5, -.3)); p["handR"] = ((-0.075 - abs(a) * .8, 0.36 - a * .5, 0.35), (-1, -.5, -.3))
    p["palmL"] = (-.7, -.1, .7); p["palmR"] = (.7, -.1, .7); p["curlL"] = p["curlR"] = 1.7
    return p


def pray(ph, r):
    # Sits back, bows to the ground, stays, and rises.
    b = np.interp(ph, [0, .22, .42, .68, .9, 1], [0, 0, 1, 1, 0, 0]); b = b * b * (3 - 2 * b)
    p = kneel(r, 0.12 * b); p["hip"] = (0, p["hip"][1], -0.17 + 0.08 * b)
    p["root"] = (4 + 38 * b, 0, 0); p["spine"] = (4 + 46 * b, 0, 0); p["neck"] = (14 - 8 * b, 0, 0)
    for s, sx in (("L", 1), ("R", -1)):
        a, c = np.array([sx * 0.13, 0.31, 0.16]), np.array([sx * 0.22, 0.055, 0.50])
        p["hand" + s] = (a * (1 - b) + c * b + [0, 0.10 * np.sin(np.pi * b), 0], (sx * 1, 0.35 * b - .2, -.6)); p["palm" + s] = (0, -.35 + .3 * b, 1)
        p["curl" + s] = 0.35
    return p


def grind(ph, r):  # turning a hand quern
    p = kneel(r); p["spine"] = (30 + 2.5 * C(ph), 3 * S(ph), 0); p["neck"] = (-14, 0, 0)
    p["handR"] = ((-0.02 - 0.12 * C(ph), 0.33, 0.47 + 0.12 * S(ph)), (-1, .1, -.4)); p["palmR"] = (.2, -.8, .6); p["curlR"] = 2.2
    p["handL"] = ((0.21, 0.26, 0.33), (1, 0, -.6)); p["palmL"] = (-.2, -.4, 1); p["curlL"] = .9
    return p


def squat(r):
    k = r.head["upperleg01.L"][1] / 0.9
    p = dict(hip=(0, 0.27 * k, -0.14), root=(8, 0, 0))
    for s, sx in (("L", 1), ("R", -1)):
        p["foot" + s] = ((sx * 0.13 * k, 0.07, 0.16 * k), (sx * 0.35, 1, 0.8)); p["toe" + s] = (sx * .3, -.42, 1)
    return p


def cook(ph, r):
    p = squat(r); p["spine"] = (26, 4 * S(ph), 0); p["neck"] = (-12, 3 * S(ph), 0)
    p["handR"] = ((-0.06 - 0.05 * C(ph), 0.50, 0.50 + 0.05 * S(ph)), (-1, .1, -.3)); p["palmR"] = (.1, -.7, .7); p["curlR"] = 2.3
    p["handL"] = ((0.20, 0.50, 0.20), (1, 0, -.4)); p["palmL"] = (-.3, -.5, 1)
    return p


def spin(ph, r):  # distaff in the left hand, spindle in the right
    p = cross(r); p["spine"] = (8, 3 * S(ph), 0); p["neck"] = (4, -8 + 4 * S(ph), 0)
    p["handL"] = ((0.22, 0.66, 0.25), (1, -.8, -.2)); p["palmL"] = (-.3, .6, .6); p["curlL"] = 2.2
    p["handR"] = ((-0.12, 0.50 - 0.12 * S(ph), 0.32), (-1, -.5, -.2)); p["palmR"] = (.5, -.3, .8); p["curlR"] = 1.7
    return p


def sweep(ph, r):
    p = stand(ph, r, 0.02); p["hip"] = (0.02 * S(ph), p["hip"][1] - 0.03, -0.06); p["root"] = (14, 8 * S(ph), 0); p["spine"] = (30, 10 * S(ph), 0); p["neck"] = (-22, 0, 0)
    x = 0.11 * S(ph)
    p["handR"] = ((-0.06 + x, 0.92, 0.40), (-1, .3, -.3)); p["handL"] = ((0.05 + x * 1.8, 0.72, 0.46), (1, .2, -.3))
    p["palmR"] = (.4, -.6, .5); p["palmL"] = (-.4, -.6, .5); p["curlR"] = p["curlL"] = 2.2
    return p


def jar(ph, r):  # carrying water on the head
    p = walk(ph, r, stride=0.24, lean=0); top = r.v[BODY, 1].max()
    p["spine"] = (-1, -4 * S(ph + .25), 0); p["neck"] = (0, 0, 0); p["root"] = (0, 3 * S(ph + .25), 0)
    p["handR"] = ((-0.135, top + 0.10, 0.03), (-1, .1, .15)); p["palmR"] = (.25, 1, 0.1); p["curlR"] = .5
    return p


def keys(t, T, V, loop=True):
    """A smooth curve through a few key poses."""
    return float((CubicSpline(T, V, bc_type="periodic") if loop else PchipInterpolator(T, V))(t))


def run(ph, r):  # a child's sprint: a short push, both feet off the ground twice a turn, heels up behind
    H = r.head; h, an = H["upperleg01.L"][1], H["foot.L"][1]; k = h / 0.9; m = k / .7
    p = dict(hip=(0.010 * S(ph), h - 0.060 * k + 0.034 * k * C(2 * (ph - .38)), 0.02), root=(12 + 2 * C(2 * (ph - .30)), 9 * S(ph + .30), 3 * S(ph + .05)), spine=(3, -19 * S(ph + .30), -4 * S(ph + .05)), neck=(-9, 9 * S(ph + .30), 0))
    T = [0, .14, .28, .42, .56, .70, .84, .93, 1]
    for s, o, sx in (("L", 0.0, 1), ("R", 0.5, -1)):
        t = (ph + o) % 1
        z = keys(t, T, [.20, -.08, -.36, -.45, -.27, .05, .27, .28, .20]) * m
        y = max(0, keys(t, T, [.01, 0, .11, .33, .43, .35, .19, .08, .01])) * k
        q = keys(t, T, [-.15, .05, .95, 1.9, 1.5, .55, -.05, -.25, -.15])
        p["foot" + s] = ((sx * (0.055 + .02 * (y / k)) * k, an + y, z), (sx * 0.10, .1, 1)); p["toe" + s] = (sx * 0.10, -0.45 - q, 1)
        w = S(t + .83); sh = H[f"upperarm01.{s}"]  # each arm swings with the other leg
        p["hand" + s] = ((sh[0] + sx * (.075 - .085 * max(0, w)), sh[1] - (.30 - .15 * w) * k, .06 + .24 * w * m), (sx * .45, -.35, -1)); p["curl" + s] = 1.9
    return p


VY, FALL = 3.5, 11.5  # how the page makes him jump: speed upwards and gravity
FLIGHT = 2 * VY / FALL
def flying(u, a, b):
    t = min(max((u - a) / (b - a), 0), 1) * FLIGHT
    return VY * t - FALL * t * t / 2


def leap(u, r):  # from standing: he sinks, throws up his arms, tucks his knees and lands on bent legs. In the air from .16 to .70
    H = r.head; h, an = H["upperleg01.L"][1], H["foot.L"][1]; k = h / 0.9; u = u % 1; air = flying(u, .16, .70)
    f = lambda *V: keys(u, [0, .10, .16, .26, .43, .60, .70, .79, .89, 1], V, False)
    p = dict(air=air, hip=(0, h - .012 + air - f(0, .21, .05, .0, .02, .0, .04, .25, .13, 0) * k, -f(0, .07, .01, 0, .03, 0, .02, .08, .04, 0)),
             root=(f(0, 20, 6, -3, 9, 3, 6, 22, 10, 0), 0, 0), spine=(f(0, 18, 4, -5, 14, 3, 6, 20, 9, 0), 0, 0), neck=(f(0, -20, -14, -6, -4, 8, 4, -18, -8, 0), 0, 0))
    for s, sx, up in (("L", 1, 1.0), ("R", -1, .72)):
        tuck = f(0, 0, 0, .07, .30, .10, 0, 0, 0, 0) * k * up; q = f(0, 0, 1.0, 1.4, .8, .1, -.1, 0, 0, 0)
        p["foot" + s] = ((sx * (.085 + .02 * (tuck > 0)), an + air + tuck + max(0, q) * .055 * k * (tuck < .02), (.03 if s == "L" else -.03) - f(0, 0, 0, .05, .10 if s == "R" else -.04, -.02, -.03, 0, 0, 0)), (sx * .28, .1, 1)); p["toe" + s] = (sx * .2, -.45 - q, 1)
        sh = H[f"upperarm01.{s}"]; low = air - f(0, .24, .07, 0, .04, 0, .05, .30, .15, 0) * k
        p["hand" + s] = ((sh[0] + sx * f(.08, .10, .12, .16, .22, .26, .24, .12, .09, .08), sh[1] + low + f(-.485, -.36, -.26, .10, .02, -.10, -.18, -.33, -.44, -.485) * k, f(.05, -.27, .10, .28, .22, .14, .16, .26, .14, .05)), (sx * .7, f(-.2, .3, -.5, -.6, -.5, -.5, -.5, -.3, -.2, -.2), -1)); p["curl" + s] = 1.2
    return p


def bound(u, r):  # on the run: one long stride through the air, from 0 to .75
    H = r.head; h, an = H["upperleg01.L"][1], H["foot.L"][1]; k = h / 0.9; m = k / .7; u = u % 1; air = flying(u, 0, .75)
    f = lambda *V: keys(u, [0, .14, .38, .58, .75, .88, 1], V, False)
    p = dict(air=air, hip=(0, h + air - f(.02, .0, .01, .02, .07, .06, .02) * k, .02), root=(f(10, 6, 8, 11, 15, 13, 10), f(-8, -10, -10, -6, 4, 8, -8), 0), spine=(f(0, 0, 6, 5, 6, 3, 0), f(14, 17, 16, 9, -8, -12, 14), 0), neck=(f(-8, -8, -8, -4, -10, -9, -8), 0, 0))
    lead, trail = ([.16, .30, .40, .31, .16, -.14, .16], [.30, .36, .30, .10, .0, .03, .30], [.3, .2, -.05, -.2, -.1, .2, .3]), ([-.38, -.42, -.40, -.33, -.16, .12, -.38], [.10, .26, .38, .40, .38, .33, .10], [1.2, 1.7, 1.6, 1.4, 1.2, .5, 1.2])
    for s, sx, (z, y, q), arm in (("R", -1, lead, -1), ("L", 1, trail, 1)):
        p["foot" + s] = ((sx * .06, an + air + f(*y) * k, f(*z) * m), (sx * .12, .1, 1)); p["toe" + s] = (sx * .1, -.45 - f(*q), 1)
        w = arm * f(.9, 1, .85, .5, -.4, -.9, .9); sh = H[f"upperarm01.{s}"]; wide = f(.10, .16, .24, .22, .13, .09, .10)
        p["hand" + s] = ((sh[0] + sx * wide, sh[1] + air + (-.24 + .17 * w) * k, .05 + .25 * w * m), (sx * .6, -.4, -1)); p["curl" + s] = 1.5
    return p


def play(ph, r):
    p = squat(r); p["spine"] = (34, 6 * S(ph), 0); p["neck"] = (-16, 6 * S(ph), 0)
    p["handR"] = ((-0.10 + 0.06 * S(ph), 0.075 + 0.04 * max(0, C(2 * ph)), 0.38), (-1, .4, -.3)); p["palmR"] = (.2, -.6, .8); p["curlR"] = 1.6
    p["handL"] = ((0.15, 0.24, 0.24), (1, .1, -.3)); p["palmL"] = (-.3, -.5, 1)
    return p


def sit(ph, r):  # sitting on the ground, telling something with one hand
    p = cross(r); p["spine"] = (7, 4 * S(ph), 0); p["neck"] = (2 + 3 * S(2 * ph), 12 * S(ph), 2 * S(ph + .3))
    p["handL"] = ((0.24, 0.27, 0.27), (1, -.3, -.3)); p["palmL"] = (-.2, -.5, 1); p["curlL"] = .7
    p["handR"] = ((-0.22 - 0.06 * S(ph), 0.48 + 0.07 * S(2 * ph), 0.33 + 0.05 * C(ph)), (-1, -.6, -.3)); p["palmR"] = (-.2, .4 + .3 * S(2 * ph), 1); p["curlR"] = .6
    return p


def knead(ph, r):  # leaning on the dough with both hands
    p = kneel(r); a = .5 - .5 * C(ph); p["root"] = (6 + 5 * a, 0, 0); p["spine"] = (26 + 9 * a, 2 * S(ph), 0); p["neck"] = (-10, 3 * S(ph), 0)
    for s, sx in (("L", 1), ("R", -1)):
        p["hand" + s] = ((sx * (0.085 - .02 * a), 0.29 - 0.07 * a, 0.40 + 0.10 * a), (sx, .1, -.4)); p["palm" + s] = (-sx * .2, -.8, .7); p["curl" + s] = 1.1
    return p


def hammer(ph, r):  # beating soaked esparto on a stone
    p = squat(r); u = np.interp(ph, [0, .45, .62, .7, 1], [0, 1, .0, .06, 0]); p["spine"] = (28 - 8 * u, -4 * u, 0); p["neck"] = (-10 + 4 * u, 0, 0)
    p["handR"] = ((-0.13 - .04 * u, 0.27 + 0.40 * u, 0.44 - 0.10 * u), (-1, .1, -.4)); p["palmR"] = (.1, -.5 + .9 * u, .9); p["curlR"] = 2.4
    p["handL"] = ((0.17, 0.17, 0.42), (1, .2, -.4)); p["palmL"] = (-.5, -.4, .8); p["curlL"] = 1.4
    return p


def sell(ph, r):  # behind a stall, pointing out the goods
    p = stand(ph, r); s = r.head["upperarm01.L"]; p["spine"] = (9, 8 * S(ph), 0); p["neck"] = (4 + 4 * S(2 * ph), 14 * S(ph + .1), 0)
    p["handR"] = ((-0.16 + .16 * S(ph), s[1] - 0.44 + .03 * S(2 * ph), 0.40), (-1, -.5, -.3)); p["palmR"] = (.1, -.1 + .3 * S(2 * ph), 1); p["curlR"] = .5
    p["handL"] = ((0.24, s[1] - 0.50, 0.30), (1, -.4, -.4)); p["palmL"] = (-.1, -.4, 1); p["curlL"] = .9
    return p


FACE_M = [("nose/nose-hump-incr", .35), ("head/head-oval", .3)]
BODIES = dict(
    man=dict(sex="male", ages={"young": .72, "old": .28}, muscle=-.05, weight=-.35, african=.18, extra=FACE_M),
    old=dict(sex="male", ages={"old": .9, "young": .1}, muscle=-.4, weight=-.45, african=.1, extra=FACE_M),
    woman=dict(sex="female", ages={"young": .85, "old": .15}, muscle=-.2, weight=-.1, african=.18, extra=[("head/head-oval", .4)]),
    child=dict(sex="male", ages={"child": 1}, muscle=-.1, weight=-.2, african=.2),
)
PEOPLE = [  # name, body, loop, frames, seconds, dress
    ("anda", "man", walk, 16, 1.08), ("habla", "man", talk, 14, 5.0), ("esparto", "old", braid, 12, 2.6), ("reza", "man", pray, 18, 11.0), ("anciano", "old", walk, 16, 1.4),
    ("cantaro", "woman", jar, 16, 1.12), ("muele", "woman", grind, 14, 1.9), ("cocina", "woman", cook, 12, 2.4), ("hila", "woman", spin, 12, 2.8), ("barre", "woman", sweep, 14, 1.8),
    ("nino_anda", "child", walk, 14, 0.86), ("nino", "child", wait, 10, 4.0),
    ("corre", "child", run, 18, 0.60), ("salta", "child", leap, 26, FLIGHT / .54), ("brinca", "child", bound, 20, FLIGHT / .75), ("juega", "child", play, 12, 2.6),
    ("charla", "woman", talk, 14, 5.0), ("sentado", "old", sit, 14, 5.4), ("amasa", "woman", knead, 12, 1.7), ("golpea", "man", hammer, 14, 1.3), ("vende", "man", sell, 14, 4.6),
]


def p_hip(loop, rig):
    return loop(0, rig)["hip"][1]


def turban(rig, big):
    """Bands of cloth wound over a cap."""
    v = rig.v; top = v[BODY, 1].max(); hd = v[BODY[v[BODY, 1] > top - 0.13]]
    c = (hd.max(0) + hd.min(0)) / 2; rx, rz = np.ptp(hd[:, 0]) / 2, np.ptp(hd[:, 2]) / 2
    out_v, out_f, n = [], [], 0
    base = top - 0.072
    cap, cf = lathe([(1.0, 0), (1.0, .03), (.93, .06), (.72, .093), (.4, .112), (.01, .118)], 24)
    out_v.append(cap * [rx + .012, 1, rz + .012] + [0, base, c[2]]); out_f.append(cf); n = len(cap)
    turns = 7 if big else 4
    rng = np.random.default_rng(4)
    for i in range(turns):
        t = np.linspace(0, 2 * np.pi, 40, endpoint=False); s = np.linspace(0, 2 * np.pi, 9)[:-1]
        tilt, roll = rng.uniform(-.15, .15), rng.uniform(-.08, .08) + .12  # higher on the brow than on the nape
        h = (i / max(turns - 1, 1)) * (0.062 if big else .035)
        rad = 0.019 + 0.005 * rng.random(); grow = 1 + (0.10 if big else .05) * np.sin(np.pi * (i + .6) / turns)
        T, U = np.meshgrid(t, s, indexing="ij")
        wv = 1 + 0.10 * np.sin(T * 3 + i) + 0.05 * np.sin(T * 7 + U * 2 + i * 2)
        x = (rx + 0.012 + rad * .55 + rad * np.cos(U) * wv) * grow * np.cos(T); z = (rz + 0.012 + rad * .55 + rad * np.cos(U) * wv) * grow * np.sin(T)
        y = h + rad * 1.25 * np.sin(U) * wv + x * tilt + z * roll
        q = np.stack([x, y + base, z + c[2]], -1).reshape(-1, 3)
        f = []
        for a in range(40):
            for b in range(8):
                p0, p1, p2, p3 = a * 8 + b, ((a + 1) % 40) * 8 + b, ((a + 1) % 40) * 8 + (b + 1) % 8, a * 8 + (b + 1) % 8
                f += [[p0, p2, p1], [p0, p3, p2]]
        out_v.append(q); out_f.append(np.array(f) + n); n += len(q)
    return np.concatenate(out_v), np.concatenate(out_f)


def build(job):
    name, who, loop, frames, secs = job
    rig = Rig(body(**BODIES[who]))
    v = rig.v; H = rig.head
    top, hip = v[BODY, 1].max(), H["upperleg01.L"][1]
    bone = lambda *keys: sum(W[:, i] for i, b in enumerate(order) if any(b.startswith(k) for k in keys))
    arm, leg = bone("wrist", "metacarpal", "finger"), bone("foot", "toe")
    fore, shin = bone("lowerarm02"), bone("lowerleg02")
    neckish = v[:, 1] > H["neck01"][1] - 0.05
    vis = (arm > .25) | (leg > .2) | (fore > .55) | (shin > .4) | (neckish & (np.abs(v[:, 0]) < 0.13))
    if who == "child": vis |= bone("lowerleg") > .4
    bf, bft = F[vis[F].all(1)], FT[vis[F].all(1)]
    # Under a veil or cap the scalp is never seen, but keep it: it is cheap.
    key = np.stack([bf.ravel(), bft.ravel()], 1)
    uq, inv = np.unique(key, axis=0, return_inverse=True)
    skin_uv = VT[uq[:, 1]]
    female = who == "woman"
    res = 0.027 if who != "child" else 0.021
    hem = {"man": .27, "old": .22, "woman": .085, "child": .33}[who] * (hip / 0.9 if who == "child" else 1)
    tv, tf, tb = tunic(rig, hem, {"man": .13, "old": .14, "woman": .17, "child": .10}[who], {"man": .10, "old": .115, "woman": .115, "child": .08}[who], res)
    waist = hip + (H["neck01"][1] - hip) * .36
    k = hip / 0.9
    standing = p_hip(loop, rig) > hip * .8
    over = np.nonzero((tv[:, 1] > H["neck01"][1] - 0.075 * k) & (np.abs(tv[:, 0]) < 0.155 * k))[0]
    cloths = [Garment(tv, tf, tb, 0.010, yoke=(over, v[BODY], normals(v, F)[BODY]), legs=(np.nonzero(bone("upperarm", "lowerarm", "wrist", "metacarpal", "finger", "shoulder", "clavicle")[BODY] < .1)[0], waist - .06) if standing else None, belt=(waist, .80) if who in ("man", "child") else (waist + .03, .86) if female else None)]
    if female:
        hv, hf, hb = veil(rig, 0.021)
        c = (v[BODY[v[BODY, 1] > top - .2]].max(0) + v[BODY[v[BODY, 1] > top - .2]].min(0)) / 2
        pin = (hv[:, 1] > top - 0.10) | (hb & (hv[:, 1] > H["jaw"][1] - .075))
        cloths.append(Garment(hv, hf, hb, 0.022, pin=pin))
    pose = [rig.pose(loop(i / frames, rig)) for i in range(frames)]
    # From the rest pose into the first frame, then round the loop until the cloth settles.
    p0 = loop(0, rig)
    prev, prevG = v.copy(), (np.eye(3), np.zeros(3))
    dt = 1 / 120
    def drive(target_v, headG, sub):
        nonlocal prev, prevG
        for s in range(1, sub + 1):
            a = s / sub
            cur = prev + (target_v - prev) * a; last = prev + (target_v - prev) * (a - 1 / sub)
            n = normals(cur, F)
            tree = cKDTree(cur[BODY])
            for g in cloths:
                pinned = None
                if g.pin.any():
                    A, b = prevG[0] + (headG[0] - prevG[0]) * a, prevG[1] + (headG[1] - prevG[1]) * a
                    pinned = g.rest_v @ A.T + b
                g.step(dt, cur[BODY], n[BODY], last[BODY], tree, pinned)
        prev, prevG = target_v, headG
    # Blend joint targets rather than vertices, so that limbs swing and do not shrink.
    rest = dict(hip=tuple((H["upperleg01.L"] + H["upperleg01.R"]) / 2))
    for s, sx in (("L", 1), ("R", -1)):
        rest["hand" + s] = (H[f"wrist.{s}"], (sx * .3, 0, -1)); rest["foot" + s] = (H[f"foot.{s}"], (sx * .1, 0, 1))
    def mix(a):
        q = dict(hip=np.array(rest["hip"]) * (1 - a) + np.array(p0["hip"]) * a)
        for k in ("root", "spine", "neck"): q[k] = np.array(p0.get(k, (0, 0, 0)), float) * a
        for s in "LR":
            for k in ("hand", "foot"):
                q[k + s] = tuple(np.array(rest[k + s][i]) * (1 - a) + np.array(p0[k + s][i], float) * a for i in (0, 1))
            for k in ("toe", "palm"):
                if k + s in p0 and a > .5: q[k + s] = p0[k + s]
            q["curl" + s] = p0.get("curl" + s, 1.0) * a
        return q
    for i in range(1, 41):
        a = i / 40; a = a * a * (3 - 2 * a)
        bv, G = rig.pose(mix(a)); drive(bv, G["head"], 4)
    for _ in range(10): drive(pose[0][0], pose[0][1]["head"], 4)
    sub = max(3, min(12, round(secs / frames / dt)))
    rec = [np.zeros((frames, len(g.p), 3)) for g in cloths]
    for cyc in range(3 if secs < 3 else 2):
        for i in range(frames):
            j = (i + 1) % frames
            drive(pose[j][0], pose[j][1]["head"], sub)
            for k, g in enumerate(cloths):
                rec[k][j] = g.p
    # Close the loop: lean the end of the recording towards where it began.
    for k in range(len(cloths)):
        if secs < 3:  # the first frame meets both ends of the turn
            rec[k][0] = (rec[k][0] + (rec[k][-1] + rec[k][1]) / 2) / 2
        # light smoothing over time and surface
        rec[k] = rec[k] * .7 + np.roll(rec[k], 1, 0) * .15 + np.roll(rec[k], -1, 0) * .15
    if female:  # the dress must not show through the veil
        for i in range(frames):
            t, h = rec[0][i], rec[1][i]
            tn, tree = normals(t, tf), cKDTree(t)
            for _ in range(5):
                d, j = tree.query(h, k=4)
                w = 1 / (d + 1e-3); w /= w.sum(1, keepdims=True)
                n = (tn[j] * w[..., None]).sum(1); out = ((h[:, None] - t[j]) * tn[j]).sum(-1) @ np.ones(4) / 4
                h += n * (np.clip(.018 - out, 0, .04) * (d[:, 0] < .10) * ~cloths[1].pin)[:, None]
    # He jumps while the cloth is worked out, so that it lags and billows. The page moves him, so the height itself is taken out again.
    up = [loop(i / frames, rig).get("air", 0) for i in range(frames)]
    if any(up):
        for i, y in enumerate(up):
            pose[i][0][:, 1] -= y
            for k, (a, b) in pose[i][1].items(): pose[i][1][k] = (a, b - [0, y, 0])
            for q in rec: q[i, :, 1] -= y
    P = [[] for _ in range(frames)]
    faces, mat, uv, aux, weld, marks, at = [], [], [], [], [], [], 0

    def push(get, f, m, u, extra=None, same=None, mark=None):
        nonlocal at
        for i in range(frames):
            P[i].append(get(i))
        n = len(P[0][-1])
        faces.append(f + at); mat.append(np.full(n, m)); uv.append(np.asarray(u, float)); aux.append(np.zeros(n) if extra is None else extra)
        weld.append((np.arange(n) if same is None else same) + at); marks.append(np.zeros((n, 2)) if mark is None else mark); at += n

    # Vertices split by a texture seam point at the first of their kind, so that shading stays smooth.
    push(lambda i: pose[i][0][uq[:, 0]], inv.reshape(-1, 3), SKIN, skin_uv, same=np.unique(uq[:, 0], return_index=True)[1][np.unique(uq[:, 0], return_inverse=True)[1]])
    for k, g in enumerate(cloths):
        f, r = g.f, g.rest_v
        if k == 0 and female:  # what the veil always covers is left out
            f = f[~((r[f][:, :, 1] > H["upperarm01.L"][1] - .03).all(1) & (np.abs(r[f][:, :, 0]) < .2).all(1))]
        # Sleeves are woven along the arm. Points on the shoulder seam are doubled, one for each piece.
        arm_f = (np.abs(r[f][:, :, 0]) > .26).any(1) & (k == 0)
        ids, back = np.unique(f * 2 + arm_f[:, None], return_inverse=True); at_v, arm_v = ids // 2, ids % 2 == 1
        q = r[at_v]
        u = np.where(arm_v[:, None], np.stack([q[:, 2] * 1.4, np.abs(q[:, 0])], 1), np.stack([np.abs(np.arctan2(q[:, 0], q[:, 2])) * .22, q[:, 1]], 1))
        edge = np.clip((q[:, 1] - hem) / .25, 0, 1) if k == 0 else np.ones(len(q))
        _, first, twin = np.unique(at_v, return_index=True, return_inverse=True)
        push(lambda i, k=k, at_v=at_v: rec[k][i][at_v], back.reshape(-1, 3), CLOTH if k == 0 else VEIL, u, edge, same=first[twin],
             mark=None if k else np.stack([np.where(arm_v, 0, np.clip(.5 + (q[:, 1] - waist) / .4, 0, 1)), np.where(arm_v, 1, np.clip((H["neck01"][1] - q[:, 1]) / .2, 0, 1))], 1))  # where the sash and the collar go
    def rigid(q, b):
        return lambda i: q @ pose[i][1][b][0].T + pose[i][1][b][1]
    # Leather slippers: the outline of each foot, a little larger.
    from scipy.spatial import ConvexHull
    for s in "LR":
        w = sum(W[:, i] for i, b in enumerate(order) if b.endswith("." + s) and (b.startswith("foot") or b.startswith("toe")))
        q = v[BODY[(w[BODY] > .5) & (v[BODY, 1] < .068 * hip / .9)]]; h = ConvexHull(q); used, f = np.unique(h.simplices, return_inverse=True); f = f.reshape(-1, 3); q = q[used]
        c = q.mean(0); f = np.where((np.einsum("ij,ij->i", np.cross(q[f[:, 1]] - q[f[:, 0]], q[f[:, 2]] - q[f[:, 0]]), q[f].mean(1) - c) < 0)[:, None], f[:, ::-1], f)
        q = c + (q - c) * [1.09, 1.0, 1.05]
        push(rigid(q, f"foot.{s}"), f, LEATHER, q[:, [0, 2]], np.clip(q[:, 1] / .068, 0, 1))
    for s in "lr":
        idx = np.array(sorted(eyes[s])); q = v[idx]; c = (q.max(0) + q.min(0)) / 2; rad = np.ptp(q[:, 0]) / 2
        a, b = np.meshgrid(np.linspace(0, np.pi * .62, 9), np.linspace(0, 2 * np.pi, 17)[:-1], indexing="ij")
        e = np.stack([np.sin(a) * np.cos(b), np.sin(a) * np.sin(b), np.cos(a)], -1).reshape(-1, 3)
        f = np.array([[i * 16 + j, (i + 1) * 16 + j, (i + 1) * 16 + (j + 1) % 16, i * 16 + j, (i + 1) * 16 + (j + 1) % 16, i * 16 + (j + 1) % 16] for i in range(8) for j in range(16)]).reshape(-1, 3)
        push(rigid(e * rad * .985 + c, "head"), f, EYE, e[:, :2] * .5 + .5)
    if who in ("man", "old"):
        q, f = turban(rig, who == "old" or name in ("habla", "reza"))
        push(rigid(q, "head"), f, VEIL, np.stack([np.arctan2(q[:, 0], q[:, 2]) * .1, q[:, 1]], 1), np.ones(len(q)))
        # A beard of short shells over the jaw.
        n0 = normals(v, F)
        my = top - .183
        front = v[BODY[v[BODY, 1] > top - .22], 2].max()
        x, y, z = v[:, 0], v[:, 1], v[:, 2]
        low = np.clip((my + .012 + np.clip((np.abs(x) - .02) / .05, 0, 1) * .055 - y) / .012, 0, 1)
        lips = ((x / .026) ** 2 + ((y - my) / .0095) ** 2 < 1)
        under = np.clip((y - (top - .262)) / .02, 0, 1)
        dens = low * under * np.clip((z - (front - .125)) / .025, 0, 1) * ~lips
        mus = (np.abs(x) < .034) & (y > my + .006) & (y < my + .021) & (z > front - .05)
        dens = np.maximum(dens, mus * .9)
        bfc = F[(dens[F] > .05).all(1) & (F < len(v)).all(1)]
        u, iv = np.unique(bfc, return_inverse=True)
        if len(u):
            length = .024 if who == "old" else .015
            for sh in range(1, 6):
                a = sh / 5
                q = v[u] + n0[u] * (length * a * (dens[u, None] ** .5)) + np.array([0, -1, 0.1]) * (length * .7 * a * a)
                blend = q - v[u]
                push(lambda i, blend=blend: pose[i][0][u] + blend @ pose[i][1]["head"][0].T, iv.reshape(-1, 3), HAIR, np.stack([v[u, 0] * 1 + v[u, 2], v[u, 1]], 1), np.full(len(u), a))
    if who == "child":
        # A rolled scarf hides the raw edge of the neck.
        a, b = np.meshgrid(np.linspace(0, 2 * np.pi, 33)[:-1], np.linspace(0, 2 * np.pi, 11)[:-1], indexing="ij")
        ring = v[BODY[np.abs(v[BODY, 1] - H["neck01"][1] - .01) < .012]]; ring = ring[np.abs(ring[:, 0]) < .07]
        c = (ring.max(0) + ring.min(0)) / 2; rx, rz = np.ptp(ring[:, 0]) / 2, np.ptp(ring[:, 2]) / 2
        tube = .019 + .004 * np.sin(3 * a + 1) + .003 * np.sin(7 * a + b)
        q = np.stack([c[0] + (rx + .012 + tube * np.cos(b)) * np.sin(a), H["neck01"][1] - .006 + tube * 1.25 * np.sin(b) - .016 * np.cos(a), c[2] + (rz + .012 + tube * np.cos(b)) * np.cos(a)], -1).reshape(-1, 3)
        f = np.array([[i * 10 + j, ((i + 1) % 32) * 10 + j, ((i + 1) % 32) * 10 + (j + 1) % 10, i * 10 + j, ((i + 1) % 32) * 10 + (j + 1) % 10, i * 10 + (j + 1) % 10] for i in range(32) for j in range(10)]).reshape(-1, 3)
        push(rigid(q, "neck01"), f, VEIL, np.stack([a.ravel() * .07, b.ravel() * .02], 1), np.ones(len(q)))
        hd = v[BODY[v[BODY, 1] > top - .13]]; c = (hd.max(0) + hd.min(0)) / 2
        q, f = lathe([(1.0, 0), (1.03, .02), (1.02, .05), (.93, .078), (.68, .097), (.35, .105), (.01, .107)], 28)  # an embroidered cap
        push(rigid(q * [np.ptp(hd[:, 0]) / 2 + .019, 1, np.ptp(hd[:, 2]) / 2 + .019] + [0, top - .078, c[2]], "head"), f, VEIL, np.stack([np.arctan2(q[:, 0], q[:, 2]) * .1, q[:, 1]], 1), np.ones(len(q)))
        n0 = normals(v, F); hy = top - .10
        sel = (v[:, 1] > hy + np.clip((v[:, 2] - v[BODY[v[BODY, 1] > top - .2], 2].mean()) / .08, -1, 1) * .035) & neckish
        bfc = F[sel[F].all(1)]; u, iv = np.unique(bfc, return_inverse=True)
        for sh in range(1, 6):
            a = sh / 5; off = n0[u] * (.013 * a)
            push(lambda i, off=off: pose[i][0][u] + off @ pose[i][1]["head"][0].T, iv.reshape(-1, 3), HAIR, np.stack([v[u, 0] + v[u, 2], v[u, 1]], 1), np.full(len(u), a))
    if name == "cantaro":
        q, f = lathe([(.01, 0), (.075, .0), (.085, .02), (.125, .12), (.128, .18), (.10, .25), (.055, .30), (.05, .33), (.062, .39), (.055, .39), (.043, .33)], 28)
        zc = (v[BODY[v[BODY, 1] > top - .1], 2].max() + v[BODY[v[BODY, 1] > top - .1], 2].min()) / 2
        push(rigid(q + [0, top + .012, zc], "head"), f, CLAY, np.stack([np.arctan2(q[:, 0], q[:, 2]) * .12, q[:, 1]], 1), np.ones(len(q)))
    # Tools held in the hand: a broom, a distaff with its wool, a wooden spoon.
    grip = lambda i, s: pose[i][1][f"wrist.{s}"][0] @ H[f"finger3-1.{s}"] + pose[i][1][f"wrist.{s}"][1]
    def held(profile, a, b, n=10):
        q, f = lathe(profile, n)
        def get(i):
            A, D = np.asarray(a(i)), np.asarray(b(i)) - np.asarray(a(i)); r = align(Y, D)
            return q @ r.T + A
        push(get, f, CLAY + 1, np.stack([np.arctan2(q[:, 0], q[:, 2]) * .1, q[:, 1]], 1), np.full(len(q), 1.0))
    if name == "barre":
        held([(.001, -.12), (.013, -.12), (.013, 1.0), (.03, 1.02), (.045, 1.1), (.10, 1.36), (.001, 1.36)], lambda i: grip(i, "R"), lambda i: grip(i, "L"), 14)
    if name == "hila":
        held([(.001, -.30), (.008, -.30), (.008, .10), (.035, .14), (.05, .24), (.035, .36), (.008, .42), (.001, .43)], lambda i: grip(i, "L"), lambda i: grip(i, "L") + [.05, 1, .06])
        held([(.001, -.02), (.005, -.02), (.018, -.07), (.021, -.12), (.006, -.17), (.001, -.21)], lambda i: grip(i, "R"), lambda i: grip(i, "R") + [0, 1, 0])
    if name == "golpea":  # a wooden mallet
        held([(.001, -.09), (.014, -.09), (.012, .15), (.045, .16), (.05, .20), (.05, .30), (.04, .32), (.001, .32)], lambda i: grip(i, "R"), lambda i: grip(i, "R") + pose[i][1]["wrist.R"][0] @ (H["finger3-1.R"] - H["wrist.R"]) * 6 + [.0, .12, 0], 12)
    if name == "cocina":
        held([(.001, -.10), (.008, -.10), (.007, .20), (.02, .24), (.018, .28), (.001, .29)], lambda i: grip(i, "R"), lambda i: [-.02, .22, .56])
    P = np.stack([np.concatenate(p) for p in P])
    faces = np.concatenate(faces); mat = np.concatenate(mat); uv = np.concatenate(uv); aux = np.concatenate(aux)
    print(name, P.shape, len(faces), "faces", P.reshape(-1, 3).min(0).round(2), P.reshape(-1, 3).max(0).round(2), flush=True)
    return dict(name=name, body=who, secs=secs, P=P, S=np.concatenate(weld), F=faces, M=mat, U=uv, A=aux, K=np.concatenate(marks))


def skins():
    for who, file in dict(man="middleage_caucasian_male/middleage_lightskinned_male_diffuse.png", old="old_caucasian_male/old_lightskinned_male_diffuse.png",
                          woman="young_caucasian_female/young_lightskinned_female_diffuse.png", child="young_caucasian_male/young_lightskinned_male_diffuse.png").items():
        im = Image.open(SYS / "skins" / file).convert("RGB")
        im = im.resize((2048,) * 2, Image.LANCZOS)
        im.save(OUT / f"piel-{who}.webp", quality=90, method=6)


if __name__ == "__main__":
    skins()
    only = sys.argv[4].split(",") if len(sys.argv) > 4 else None
    jobs = [j for j in PEOPLE if not only or j[0] in only]
    with mp.get_context("fork").Pool(min(len(jobs), 12)) as pool:
        done = pool.map(build, jobs, chunksize=1)
    done += herd()
    blob, heads, at = [], [], 0

    def put(a):
        global at
        b = np.ascontiguousarray(a).tobytes(); b += b"\0" * (-len(b) % 4)
        blob.append(b); at += len(b)
        return at - len(b)

    for d in done:
        lo, hi = d["P"].reshape(-1, 3).min(0), d["P"].reshape(-1, 3).max(0); s = hi - lo
        # Cloth is stored to about half a millimetre and skin finer, which packs a third smaller.
        grain = np.where(np.isin(d["M"], (CLOTH, VEIL)) & (not d.get("animal", False)), 16, 4)[None, :, None]
        q = np.minimum(((d["P"] - lo) / s * 65535 / grain).round() * grain, 65535 // grain * grain).astype(np.uint16)
        # Differences between frames, with high and low bytes apart, compress far better.
        q = np.concatenate([q[:1], (q[1:] - q[:-1]).astype(np.uint16)])
        z = np.stack([(q >> 8).astype(np.uint8), (q & 255).astype(np.uint8)])
        heads.append(dict(name=d["name"], body=d["body"], animal=d.get("animal", False), secs=d["secs"], frames=len(q), n=q.shape[1], i=d["F"].size, lo=lo.round(4).tolist(), s=s.round(4).tolist(),
                          anim=put(z.transpose(0, 1, 3, 2)), weld=put(d["S"].astype(np.uint16)), idx=put(d["F"].astype(np.uint16 if q.shape[1] < 65536 else np.uint32)),
                          uv=put(d["U"].astype(np.float32)), mat=put(np.column_stack([d["M"], np.clip(d["A"], 0, 1) * 255, np.clip(d.get("K", np.zeros((len(d["M"]), 2))), 0, 1) * 255]).astype(np.uint8))))
    data = json.dumps(heads, separators=(",", ":")).encode(); data += b" " * (-len(data) % 4)
    raw = np.array([len(data)], np.uint32).tobytes() + data + b"".join(blob)
    open(OUT / "gente.bin.gz", "wb").write(gzip.compress(raw, 9))
    print("written", len(raw) / 1e6, "MB raw", (OUT / "gente.bin.gz").stat().st_size / 1e6, "MB")
