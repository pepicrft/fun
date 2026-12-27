"""Builds public/body.bin.gz and skin.webp and lips.webp from the CC0 MakeHuman base mesh.

Usage: python build_body.py <makehuman checkout>/makehuman/data <output dir>
Output space: metres, Y up, Z towards the viewer, +X is the figure's left.
"""
import gzip, json, struct, sys
import numpy as np
from pathlib import Path
from PIL import Image, ImageFilter
from scipy.spatial import cKDTree

DATA, OUT = Path(sys.argv[1]), Path(sys.argv[2])
TEX = 2048
rng = np.random.default_rng(1612)

# ---------------------------------------------------------------- base mesh
V, VT, F, FT = [], [], [], []
eyes = {"l": set(), "r": set()}
group = ""
for line in open(DATA / "3dobjs/base.obj"):
    t = line.split()
    if not t: continue
    if t[0] == "v": V.append([float(x) for x in t[1:4]])
    elif t[0] == "vt": VT.append([float(x) for x in t[1:3]])
    elif t[0] == "g": group = t[1]
    elif t[0] == "f":
        c = [p.split("/") for p in t[1:]]
        if group == "body":
            if len(c) == 3: c.append(c[-1])
            F.append([int(p[0]) - 1 for p in c]); FT.append([int(p[1]) - 1 for p in c])
        elif group in ("helper-l-eye", "helper-r-eye"):
            eyes[group[7]].update(int(p[0]) - 1 for p in c)
V, VT, F, FT = np.array(V), np.array(VT), np.array(F), np.array(FT)


def target(name, w, out):
    for line in open(DATA / "targets" / (name + ".target")):
        if line.startswith("#") or not line.strip(): continue
        t = line.split()
        out[int(t[0])] += w * np.array([float(x) for x in t[1:4]])


def shape(muscle, weight):
    """muscle, weight in [-1, 1] around the MakeHuman average."""
    v = V.copy()
    target("macrodetails/caucasian-male-young", 1, v)
    m = {"min": max(-muscle, 0), "average": 1 - abs(muscle), "max": max(muscle, 0)}
    k = {"min": max(-weight, 0), "average": 1 - abs(weight), "max": max(weight, 0)}
    for mn, mw in m.items():
        for kn, kw in k.items():
            if mw * kw:
                target(f"macrodetails/universal-male-young-{mn}muscle-{kn}weight", mw * kw, v)
                target(f"macrodetails/proportions/male-young-{mn}muscle-{kn}weight-idealproportions", .35 * mw * kw, v)
    # The carving's long, narrow face with a straight nose.
    for n, w in {"head/head-oval": .5, "head/head-scale-vert-incr": .25, "head/head-fat-decr": .5,
                 "nose/nose-scale-vert-incr": .35, "nose/nose-width2-decr": .3, "nose/nose-hump-incr": .15}.items():
        target(n, w, v)
    return v


BASE = shape(.38, -.62)
THIN = shape(-.25, -1)
STRONG = shape(.95, -.25)

# ---------------------------------------------------------------- pose
skel = json.load(open(DATA / "rigs/default.mhskel"))
weights = json.load(open(DATA / "rigs/default_weights.mhw"))["weights"]
bones = skel["bones"]
J = {k: BASE[idx].mean(0) for k, idx in skel["joints"].items()}
order, seen = [], set()
def visit(b):
    if b in seen: return
    if bones[b]["parent"]: visit(bones[b]["parent"])
    seen.add(b); order.append(b)
for b in bones: visit(b)
head = {b: J[bones[b]["head"]] for b in bones}
tail = {b: J[bones[b]["tail"]] for b in bones}


def rot(axis, deg):
    a = np.asarray(axis, float); a /= np.linalg.norm(a); t = np.radians(deg)
    K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + np.sin(t) * K + (1 - np.cos(t)) * K @ K


def align(a, b):
    a = a / np.linalg.norm(a); b = np.asarray(b, float); b = b / np.linalg.norm(b)
    ax = np.cross(a, b); s = np.linalg.norm(ax)
    return np.eye(3) if s < 1e-8 else rot(ax, np.degrees(np.arctan2(s, a @ b)))


X, Y, Z = np.eye(3)
local, aim, twist = {}, {}, {}
# Head dropped onto the figure's right shoulder.
for b, s in {"neck01": .2, "neck02": .25, "neck03": .2, "head": .35}.items():
    local[b] = rot(Z, 25 * s) @ rot(Y, -20 * s) @ rot(X, 40 * s)
for b in ("spine03", "spine02"): local[b] = rot(X, -2.5)
for side, s in (("L", 1), ("R", -1)):
    local[f"clavicle.{side}"] = rot(Z, 11 * s)
    local[f"shoulder01.{side}"] = rot(Z, 10 * s)
    for b in ("upperarm01", "upperarm02"): aim[f"{b}.{side}"] = (s * .87, .47, -.21)
    for b in ("lowerarm01", "lowerarm02"): aim[f"{b}.{side}"] = (s * .85, .52, -.20)
    twist[f"upperarm02.{side}"] = -20 * s
    twist[f"lowerarm01.{side}"] = -25 * s
    twist[f"lowerarm02.{side}"] = -25 * s
    for f in range(1, 6):
        for k in range(1, 4):
            local[f"finger{f}-{k}.{side}"] = ("curl", [14, 24, 20][k - 1] * (.35 if f == 1 else 1 + .12 * (f - 2)))
    local[f"orbicularis03.{side}"] = rot(X, 27)
    local[f"orbicularis04.{side}"] = rot(X, -5)
# Legs together, right foot over left on a single nail.
aim["upperleg01.L"] = aim["upperleg02.L"] = (-.085, -1, .13)
aim["lowerleg01.L"] = aim["lowerleg02.L"] = (-.10, -1, -.27)
aim["upperleg01.R"] = aim["upperleg02.R"] = (.075, -1, .22)
aim["lowerleg01.R"] = aim["lowerleg02.R"] = (.155, -1, -.24)
aim["foot.L"] = (.10, -1, .62)
aim["foot.R"] = (-.02, -1, .60)

G = {}
for b in order:
    p = bones[b]["parent"]
    Rp, tp = G[p] if p else (np.eye(3), np.zeros(3))
    if b in aim:
        d = tail[b] - head[b]
        cur = Rp @ d
        R = align(cur, aim[b]) @ Rp
        if b in twist: R = rot(aim[b], twist[b]) @ R
    elif isinstance(local.get(b), tuple):
        side = b[-1]; s = 1 if side == "L" else -1
        across = head[f"finger2-1.{side}"] - head[f"finger5-1.{side}"]
        R = Rp @ rot(across, -s * local[b][1])
    else:
        R = Rp @ local.get(b, np.eye(3))
    origin = Rp @ head[b] + tp
    G[b] = (R, origin - R @ head[b])

W = np.zeros((len(V), len(order)))
for i, b in enumerate(order):
    for v, w in weights.get(b, []): W[v, i] = w
W[W.sum(1) == 0, order.index("head")] = 1
W /= W.sum(1, keepdims=True)
Rs = np.stack([G[b][0] for b in order]); Ts = np.stack([G[b][1] for b in order])
MR = np.einsum("vb,bij->vij", W, Rs); MT = W @ Ts
def pose(v): return np.einsum("vij,vj->vi", MR, v) + MT
def posed(b, which=head): return G[b][0] @ which[b] + G[b][1]


def pt(name):
    b, end = name.split("____")
    return posed(b, head if end == "head" else tail)


# ---------------------------------------------------------------- subdivision
def subdivide(shapes, uv, F, FT):
    """One Catmull-Clark step on positions, linear on UVs."""
    n = len(shapes[0])
    E = np.sort(np.stack([F, np.roll(F, -1, 1)], -1).reshape(-1, 2), 1)
    eu, einv, ecount = np.unique(E, axis=0, return_inverse=True, return_counts=True)
    einv = einv.reshape(-1); nf = len(F); ne = len(eu); eq = einv.reshape(nf, 4)
    out = []
    for P in shapes:
        fp = P[F].mean(1)
        fs = np.zeros((ne, 3)); np.add.at(fs, einv, np.repeat(fp, 4, 0))
        mid = P[eu].mean(1)
        border = (ecount != 2)[:, None]
        ep = np.where(border, mid, (P[eu].sum(1) + fs) / 4)
        val = np.zeros(n); np.add.at(val, eu.ravel(), 1); val = np.maximum(val, 1)[:, None]
        R = np.zeros((n, 3)); np.add.at(R, eu[:, 0], mid); np.add.at(R, eu[:, 1], mid); R /= val
        fc = np.zeros(n); np.add.at(fc, F.ravel(), 1); fc = np.maximum(fc, 1)[:, None]
        Q = np.zeros((n, 3)); np.add.at(Q, F.ravel(), np.repeat(fp, 4, 0)); Q /= fc
        vp = (Q + 2 * R + (val - 3) * P) / val
        bv = np.zeros(n, bool); bv[eu[ecount != 2].ravel()] = True
        vp[bv] = P[bv]
        out.append(np.vstack([vp, ep, fp]))
    e, f = n + eq, n + ne + np.arange(nf)
    F2 = np.concatenate([np.stack([F[:, i], e[:, i], f, e[:, i - 1]], 1) for i in range(4)])
    nt = len(uv)
    TE = np.sort(np.stack([FT, np.roll(FT, -1, 1)], -1).reshape(-1, 2), 1)
    tu, tinv = np.unique(TE, axis=0, return_inverse=True); tq = tinv.reshape(-1).reshape(nf, 4)
    uv2 = np.vstack([uv, uv[tu].mean(1), uv[FT].mean(1)])
    te, tf = nt + tq, nt + len(tu) + np.arange(nf)
    FT2 = np.concatenate([np.stack([FT[:, i], te[:, i], tf, te[:, i - 1]], 1) for i in range(4)])
    return out, uv2, F2, FT2


used = np.unique(F); remap = -np.ones(len(V), int); remap[used] = np.arange(len(used))
F = remap[F]
# Rest positions ride along so that rib relief can be placed in an unposed frame.
(P, Pt, Ps, REST), UV, F, FT = subdivide([pose(BASE)[used], pose(THIN)[used], pose(STRONG)[used], BASE[used]], VT, F, FT)


def normals(P):
    a = P[F[:, 2]] - P[F[:, 0]]; b = P[F[:, 3]] - P[F[:, 1]]
    fn = np.cross(a, b); N = np.zeros_like(P)
    for i in range(4): np.add.at(N, F[:, i], fn)
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)


# Rib relief, following the emaciated flanks of the carving.
chest = J["spine01____tail"]; waist = J["spine04____head"]
x, y, z = REST.T
ax = np.abs(x)
isarm = W[used][:, [i for i, b in enumerate(order) if "arm" in b or "finger" in b or "wrist" in b or "metac" in b]].sum(1)
isarm = np.concatenate([isarm, np.zeros(len(P) - len(used))])
arch = y + .55 * ax - .10 * z
top = J["upperarm01.L____head"][1] - .9
lo = waist[1] + .6
band = smooth(lo, lo + .7, y) * (1 - smooth(top - .3, top + .35, y))
flank = smooth(.45, .85, ax) * (1 - smooth(1.75, 1.95, ax))
ribs = np.sin(arch * 2 * np.pi / .50) * band * flank
for S, amp in ((P, .034), (Pt, .062), (Ps, .014)):
    S += normals(S) * (ribs * amp)[:, None]

# ---------------------------------------------------------------- landmarks, metres
floor = P[:, 1].min()
centre = np.array([0, floor, pt("spine02____head")[2]])
def metres(p): return (p - centre) * .1
P, Pt, Ps = metres(P), metres(Pt), metres(Ps)
N = normals(P)
headR = G["head"][0]
lm = {k: metres(pt(v)).tolist() for k, v in {
    "headBase": "head____head", "headTop": "head____tail", "jaw": "jaw____tail",
    "wristL": "wrist.L____head", "wristR": "wrist.R____head",
    "handL": "finger3-1.L____head", "handR": "finger3-1.R____head",
    "footL": "foot.L____tail", "footR": "foot.R____tail", "ankleL": "foot.L____head",
    "kneeL": "lowerleg01.L____head", "kneeR": "lowerleg01.R____head",
    "pelvis": "root____head", "waist": "spine04____head", "chest": "spine02____head",
    "neck": "neck01____head", "mouth": "oris05____tail", "shoulderL": "upperarm01.L____head", "shoulderR": "upperarm01.R____head",
    "hipL": "upperleg01.L____head", "hipR": "upperleg01.R____head"}.items()}
lm["headR"] = headR.tolist()
eye = {}
for s, idx in eyes.items():
    ev = BASE[sorted(idx)]
    c = (ev.max(0) + ev.min(0)) / 2; r = (ev[:, 1].max() - ev[:, 1].min()) / 2
    eye[s] = (metres(headR @ c + G["head"][1]), r * .1)
lm["eyes"] = [[*eye[s][0].tolist(), eye[s][1]] for s in "lr"]
# Head-local frame: origin between the eyes, axes of the tilted head.
E0 = (eye["l"][0] + eye["r"][0]) / 2
lm["eyeMid"] = E0.tolist()
HL = (P - E0) @ headR
isheadv = np.linalg.norm(HL + [0, .0, .08], axis=1) < .17
print("height", P[:, 1].max(), "verts", len(P), "arm span", P[:, 0].min(), P[:, 0].max())
print({k: np.round(v, 3).tolist() for k, v in lm.items() if k != "headR"})

tree = cKDTree(P)
def surf(p):
    d, i = tree.query(p); return P[i], N[i], d

# ---------------------------------------------------------------- polychromy bake
def trace(start, length, wobble=.25, step=.0012):
    """A drop of paint running down the carved surface."""
    p, n, _ = surf(np.asarray(start)); pts = [p.copy()]; side = 0.
    p = p.copy()
    for _ in range(int(length / step)):
        d, i = tree.query(p, k=6); w = 1 / (d + 1e-4); w /= w.sum()
        n = w @ N[i]; n /= np.linalg.norm(n); q = w @ P[i]
        p = p - n * ((p - q) @ n)
        side = side * .92 + rng.normal() * wobble * .3
        g = np.array([side, -1, 0.]); g -= n * (g @ n); L = np.linalg.norm(g)
        if L < .15: break
        p = p + g / L * step; pts.append(p.copy())
    return np.array(pts)


drips = []  # (points, radii)
def drip(start, length, r, **k):
    t = trace(start, length, **k); u = np.linspace(0, 1, len(t))
    drips.append((t, r * (.75 - .35 * u + .55 * np.exp(-((u - .97) / .05) ** 2))))
def blot(p, r, n=26):
    c, _, _ = surf(np.asarray(p))
    q = c + rng.normal(size=(n, 3)) * r * .55
    drips.append((q, r * rng.uniform(.25, .6, n)))
def face(x, y, z=.06): return E0 + headR @ np.array([x, y, z])


pel, sh = np.array(lm["pelvis"]), np.array(lm["chest"])
side0 = np.array([-.092, sh[1] + .045, .30])
for dx in np.linspace(-.013, .015, 11): drip(side0 + [dx, rng.uniform(-.012, .012), 0], rng.uniform(.12, .30), rng.uniform(.0036, .0062), wobble=.12)
blot(side0, .015, 50)
for s, name in ((1, "shoulderL"), (-1, "shoulderR")):
    c = np.array(lm[name])
    for k in range(6): drip(c + [-s * (.045 - .013 * k) + rng.normal() * .003, .05, .05], rng.uniform(.025, .065), .0017)
    w = np.array(lm["wristL" if s > 0 else "wristR"]); h = np.array(lm["handL" if s > 0 else "handR"])
    palm = w * .45 + h * .55
    blot(palm + [0, 0, .03], .012, 40)
    for k in range(5): drip(palm + [rng.normal() * .008, 0, .03], rng.uniform(.03, .07), .0024)
    arm = w * .55 + c * .45
    for k in range(4): drip(arm + [s * rng.normal() * .02, .02, .04], rng.uniform(.03, .06), .0017)
for x0, y0, l in ((-.030, .064, .05), (-.012, .070, .035), (.014, .068, .055), (.036, .060, .045), (.052, .045, .075), (-.052, .045, .07), (.004, .073, .02), (.044, .055, .03)):
    drip(face(x0, y0), l, .0012, wobble=.1)
for x0 in (-.03, -.015, .03): drip(sh + [x0 - .06, .235, .3], rng.uniform(.02, .045), .0014)
for k, s in (("kneeL", 1), ("kneeR", -1)):
    c = np.array(lm[k]); blot(c + [0, .0, .06], .014, 30); blot(c + [s * .02, .025, .06], .009, 20)
    for i in range(9): drip(c + [rng.normal() * .022, rng.uniform(-.01, .13), .07], rng.uniform(.04, .15), .0021)
for k in ("footL", "footR"):
    c = np.array(lm[k]) * .55 + np.array(lm["ankleL"]) * .45
    blot(c + [0, .01, .06], .014, 36)
    for i in range(6): drip(c + [rng.normal() * .012, .005, .06], rng.uniform(.03, .08), .0022)

D = np.vstack([d for d, _ in drips]); DR = np.concatenate([r for _, r in drips])
dtree = cKDTree(D)

# Texel → surface
tri = np.vstack([FT[:, [0, 1, 2]], FT[:, [0, 2, 3]]]); trip = np.vstack([F[:, [0, 1, 2]], F[:, [0, 2, 3]]])
posT = np.zeros((TEX, TEX, 3), np.float32); norT = np.zeros((TEX, TEX, 3), np.float32); hit = np.zeros((TEX, TEX), bool)
px = UV * [TEX, -TEX] + [0, TEX] - .5
for (a, b, c), (i, j, k) in zip(px[tri], trip):
    x0, y0 = np.floor(np.minimum(np.minimum(a, b), c)).astype(int); x1, y1 = np.ceil(np.maximum(np.maximum(a, b), c)).astype(int)
    x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, TEX - 1), min(y1, TEX - 1)
    det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
    if abs(det) < 1e-9 or x1 < x0 or y1 < y0: continue
    yy, xx = np.mgrid[y0:y1 + 1, x0:x1 + 1]
    u = ((xx - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (yy - a[1])) / det
    v = ((b[0] - a[0]) * (yy - a[1]) - (xx - a[0]) * (b[1] - a[1])) / det
    m = (u >= -.06) & (v >= -.06) & (u + v <= 1.06)
    if not m.any(): continue
    u, v, yy, xx = u[m][:, None], v[m][:, None], yy[m], xx[m]
    posT[yy, xx] = P[i] * (1 - u - v) + P[j] * u + P[k] * v
    norT[yy, xx] = N[i] * (1 - u - v) + N[j] * u + N[k] * v
    hit[yy, xx] = True
print("texels", hit.mean())
q = posT[hit].astype(float)


def noise(p, scale, seed=0):
    r = np.random.default_rng(seed); g = r.random((32, 32, 32)); s = p * scale
    i = np.floor(s).astype(int); f = s - i; f = f * f * (3 - 2 * f); out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1]) * (f[:, 2] if dz else 1 - f[:, 2])
                out = out + w * g[(i[:, 0] + dx) % 32, (i[:, 1] + dy) % 32, (i[:, 2] + dz) % 32]
    return out


dd, di = dtree.query(q, k=8, distance_upper_bound=.03)
DRp = np.append(DR, 1e-9)
field = np.max(1 - dd / DRp[di], 1)
blood = smooth(-.15, .35, np.where(np.isfinite(field), field, -9) + (noise(q, 420) - .5) * .5)

# Painted hair: brows, lashes, beard shadow and scalp under the carved locks.
hl = (q - E0) @ headR
nearhead = np.linalg.norm(hl + [0, 0, .08], axis=1) < .20
hx, hy, hz = hl.T; ahx = np.abs(hx)
strand = noise(hl * [1, .35, 1], 900, 3)
brow_y = .0185 + .0085 * smooth(.008, .036, ahx) - .016 * smooth(.040, .062, ahx)
brow = (1 - smooth(.0016, .0044, np.abs(hy - brow_y))) * smooth(.009, .014, ahx) * (1 - smooth(.050, .058, ahx)) * (hz > -.03)
mouth = headR.T @ (np.array(lm["mouth"]) - E0); my = mouth[1]
lipd = np.sqrt((hx / .027) ** 2 + ((hy - my) / .0095) ** 2)
beard = smooth(my + .050, my + .012, hy + 0 * hx + .9 * np.maximum(.050 - ahx, 0) - .002)
beard *= smooth(-.085, -.055, hz)
beard = beard * smooth(1.0, 1.45, lipd)
beard *= smooth(my - .085, my - .055, hy)
hairline = .078 - .5 * np.maximum(ahx - .045, 0) - np.maximum(-(hz + .035), 0) * 1.6
scalp = smooth(-.004, .006, hy - hairline)
hair = np.where(nearhead, np.clip(np.maximum(np.maximum(brow * (.62 + .38 * strand), beard * (.7 + .3 * strand)), scalp), 0, 1), 0)
lids = np.zeros(len(q))
for s in "lr":
    c, r = eye[s]; l = (q - c) @ headR; d = np.linalg.norm(l, axis=1)
lips = np.where(nearhead & (hz > -.03), 1 - smooth(.8, 1.15, lipd), 0)

# Occlusion from the distance field along the normal, plus carved cavities.
nn = norT[hit].astype(float); nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9)
def dist(p):
    d, i = tree.query(p, workers=-1); s = np.einsum("ij,ij->i", p - P[i], N[i]); return np.where(s < 0, -d, d)
occ = np.zeros(len(q))
for h, w in ((.012, .5), (.03, .32), (.07, .25), (.13, .15)): occ += w * np.clip((h - dist(q + nn * h)) / h, 0, 1.4)
ao = np.clip(1 - occ, 0, 1)

img = np.zeros((TEX, TEX, 3), np.float32); img[..., 2] = 1
img[hit, 0] = blood; img[hit, 1] = hair; img[hit, 2] = ao
# Bleed islands outwards so mip-mapping never samples the background.
from scipy.ndimage import distance_transform_edt
idx = distance_transform_edt(~hit, return_distances=False, return_indices=True)
img = img[idx[0], idx[1]]
OUT.mkdir(parents=True, exist_ok=True)
Image.fromarray((img * 255).astype(np.uint8)).save(OUT / "skin.webp", quality=88, method=6)
lip = np.zeros((TEX, TEX), np.float32); lip[hit] = lips; lip = lip[idx[0], idx[1]]
Image.fromarray((lip * 255).astype(np.uint8)).resize((1024, 1024), Image.LANCZOS).save(OUT / "lips.webp", quality=80, method=6)

# ---------------------------------------------------------------- signed distance grid for hair
gmin = E0 + [-.34, -.62, -.30]; gmax = E0 + [.40, .22, .22]; h = .0085
dims = np.ceil((gmax - gmin) / h).astype(int) + 1
gz, gy, gx = np.meshgrid(*[np.arange(dims[k]) for k in (2, 1, 0)], indexing="ij")
gp = np.stack([gx, gy, gz], -1).reshape(-1, 3) * h + gmin
sd = np.clip(dist(gp) / .06, -1, 1)
sdf = np.round(sd * 127).astype(np.int8)

# ---------------------------------------------------------------- pack
key = (F.astype(np.int64) << 32 | FT).ravel()
uk, first, inv = np.unique(key, return_index=True, return_inverse=True)
pi, ti = F.ravel()[first], FT.ravel()[first]; quad = inv.reshape(-1, 4)
ind = np.vstack([quad[:, [0, 1, 2]], quad[:, [0, 2, 3]]])
ind = ind[(ind[:, 0] != ind[:, 1]) & (ind[:, 1] != ind[:, 2]) & (ind[:, 0] != ind[:, 2])]
Q = 16000.
chunks = [("position", (P * Q).round().astype("<i2")), ("thin", ((Pt - P) * Q * 8).round().clip(-32767, 32767).astype("<i2")),
          ("strong", ((Ps - P) * Q * 8).round().clip(-32767, 32767).astype("<i2")), ("uv", (UV[ti] * 65535).round().clip(0, 65535).astype("<u2")),
          ("map", pi.astype("<u4")), ("index", ind.astype("<u4")), ("sdf", sdf)]
meta = {"q": Q, "landmarks": lm, "sdf": {"min": gmin.tolist(), "dims": dims.tolist(), "h": h, "range": .06}, "chunks": []}
blob = b""
for name, arr in chunks:
    b = arr.tobytes(); meta["chunks"].append([name, arr.dtype.name, len(blob), arr.size]); blob += b + b"\0" * (-len(b) % 4)
m = json.dumps(meta).encode(); m += b" " * (-len(m) % 4)
raw = struct.pack("<I", len(m)) + m + blob
(OUT / "body.bin.gz").write_bytes(gzip.compress(raw, 9, mtime=0))
print("raw", len(raw), "gz", (OUT / "body.bin.gz").stat().st_size, "sdf", dims, "render verts", len(pi), "tris", len(ind))
