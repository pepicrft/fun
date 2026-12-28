"""Global illumination for the static world, traced once and stored per vertex.

Five numbers per vertex: light from the sky, light bounced from the sun at three times of day, and
light from the oil lamps. Direct sunlight is left out, because the page draws it with real shadows.
"""
import multiprocessing as mp

import numpy as np
from embreex import rtcore_scene as rts
from embreex.mesh_construction import TriangleMesh

ALBEDO = {0: .5, 1: .74, 2: .55, 3: .36, 4: .4, 5: .22, 6: .32, 7: .34, 8: .74, 9: .03, 10: .36, 11: .72, 12: .2, "terrain": .33}
BOUNCES, SAMPLES = 4, 240
S = {}


def weld(P, N, H):
    key = np.column_stack([np.round(P * 500), np.round(N * 40), np.round(H * 20)]).astype(np.int64)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    return first, inv.ravel()


def frame(n):
    s = np.where(np.abs(n[:, 1:2]) < 0.9, [[0, 1.0, 0]], [[1.0, 0, 0]])
    t = np.cross(s, n); t /= np.linalg.norm(t, axis=1, keepdims=True)
    return t, np.cross(n, t)


def scatter(n, rng):
    u, v = rng.random(len(n)), rng.random(len(n)) * 2 * np.pi
    t, b = frame(n)
    r = np.sqrt(u)[:, None]
    return t * r * np.cos(v)[:, None] + b * r * np.sin(v)[:, None] + n * np.sqrt(1 - u)[:, None]


def trace(o, d):
    r = S["scene"].run(o.astype(np.float32), d.astype(np.float32), query="INTERSECT", output=True)
    return r["primID"], r["tfar"]


def blocked(o, d, far=1e4):
    prim, t = trace(o, d)
    return (prim >= 0) & (t < far)


def lamp_light(p, n):
    """Direct light of the three nearest lamps."""
    out = np.zeros(len(p))
    L = S["lamps"]
    if not len(L):
        return out
    d2 = ((p[:, None] - L[None, :, :3]) ** 2).sum(-1)
    for i in np.argsort(d2, 1)[:, :3].T:
        l = L[i]
        v = l[:, :3] - p
        dist = np.linalg.norm(v, axis=1)
        v /= dist[:, None]
        c = (v * n).sum(1) if n is not None else np.full(len(p), 0.5)
        ok = (c > 0) & (dist < 9)
        if ok.any():
            k = np.nonzero(ok)[0]
            hit = blocked(p[k], v[k], dist[k] - 0.05)
            out[k] += np.where(hit, 0, c[k] * l[k, 3] / (dist[k] ** 2 + 0.25))
    return out


def light(args):
    p, n, seed = args
    rng = np.random.default_rng(seed)
    N = len(p)
    out = np.zeros((N, 5))
    ambient = n is None
    lam = lamp_light(p, n)
    for _ in range(SAMPLES if not ambient else 64):
        if ambient:
            d = rng.normal(size=(N, 3)); d /= np.linalg.norm(d, axis=1, keepdims=True)
        else:
            d = scatter(n, rng)
        o, w, at = p.copy(), np.ones(N), np.arange(N)
        for b in range(BOUNCES):
            prim, t = trace(o, d)
            miss = prim < 0
            out[at[miss], 0] += w[miss] * np.where(d[miss, 1] > -0.03, 1, 0.3)
            k = ~miss
            if not k.any():
                break
            prim, t, o, d, w, at = prim[k], t[k], o[k], d[k], w[k], at[k]
            m = S["norm"][prim]
            m = np.where(((m * d).sum(1) > 0)[:, None], -m, m)
            o = o + d * t[:, None] + m * 0.004
            w = w * S["alb"][prim]
            for i, s in enumerate(S["suns"]):
                c = m @ s
                q = np.nonzero(c > 0.01)[0]
                if len(q):
                    lit = ~blocked(o[q], np.repeat(s[None], len(q), 0))
                    out[at[q], 1 + i] += w[q] * c[q] * lit
            if b < 2:
                out[at, 4] += w * lamp_light(o, m)
            d = scatter(m, rng)
    out /= SAMPLES if not ambient else 64
    out[:, 4] += lam
    return out


def encode(v):
    """Square-root bytes. Lamps are divided by 2 first."""
    v = v * [1, 1, 1, 1, .5]
    return (np.sqrt(np.clip(v, 0, 1)) * 255).round().astype(np.uint8)


def run(p, n, batch=1500):
    jobs = [(p[i:i + batch], None if n is None else n[i:i + batch], i) for i in range(0, len(p), batch)]
    with mp.get_context("fork").Pool() as pool:
        return np.concatenate(pool.map(light, jobs, chunksize=1))


def probe(p):
    v = encode(run(p, None))
    return np.column_stack([v[:, :4], v[:, 4:], np.zeros((len(v), 3), np.uint8)]).astype(np.uint8)


def bake(geo, suns, lamps, settle):
    rings = geo.pop("terrain")
    tri, alb, meshes = [], [], []
    for mat, items in geo.items():
        P = np.concatenate([i[0] for i in items]); N = np.concatenate([i[1] for i in items]); H = np.concatenate([i[2] for i in items])
        tri.append(P); alb.append(np.full(len(P), ALBEDO[mat]))
        # Far geometry goes in larger chunks.
        c = P.mean(1)
        far = np.hypot(c[:, 0], c[:, 2]) > 48
        key = np.where(far, 100000 + np.floor(c[:, 0] / 70).astype(int) * 100 + np.floor(c[:, 2] / 70).astype(int), np.floor(c[:, 0] / 16).astype(int) * 100 + np.floor(c[:, 2] / 16).astype(int))
        for k in np.unique(key):
            s = key == k
            p, n, h = P[s].reshape(-1, 3), N[s].reshape(-1, 3), H[s].reshape(-1)
            f, inv = weld(p, n, h)
            idx = inv.reshape(-1, 3)
            idx = idx[(idx[:, 0] != idx[:, 1]) & (idx[:, 1] != idx[:, 2]) & (idx[:, 0] != idx[:, 2])]
            if not len(idx):
                continue
            centre = np.zeros((len(f), 3)); np.add.at(centre, inv, np.repeat(P[s].mean(1), 3, 0)); centre /= np.bincount(inv, minlength=len(f))[:, None]
            v = p[f]
            aux = np.column_stack([np.clip(h[f] / 5, 0, 1) * 255, np.zeros((len(f), 3))]).round().astype(np.uint8)
            at = v + (centre - v) * 0.12 + n[f] * 0.04
            if mat in (2, 3, 4):
                up = n[f][:, 1] > 0.9
                at[up] = settle(at[up])
            else:  # the foot of a wall goes below the floor, where it would be black
                at[:, 1] += np.clip(0.07 - h[f], 0, 1.3)
            meshes.append(dict(mat=mat, pos=v, nor=n[f], idx=idx.ravel(), aux=aux, at=at))
    for r in rings:
        tri.append(r["P"][r["F"]]); alb.append(np.full(len(r["F"]), ALBEDO["terrain"]))
        size = r["step"] * 50
        c = r["P"][r["F"]].mean(1)
        key = np.floor(c[:, 0] / size).astype(int) * 1000 + np.floor(c[:, 2] / size).astype(int)
        for k in np.unique(key):
            f = r["F"][key == k]
            u, inv = np.unique(f, return_inverse=True)
            meshes.append(dict(mat=20, step=r["step"], pos=r["P"][u], nor=r["N"][u], idx=inv.reshape(-1), aux=(r["S"][u] * 255).round().astype(np.uint8), at=r["P"][u] + r["N"][u] * 0.08))
    tri = np.concatenate(tri)
    n = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]); n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
    S.update(norm=n, alb=np.concatenate(alb), suns=np.array(suns), lamps=np.array(lamps))
    S["scene"] = rts.EmbreeScene()
    S["mesh"] = TriangleMesh(S["scene"], tri.astype(np.float32))
    p, nn = np.concatenate([m["at"] for m in meshes]), np.concatenate([m["nor"] for m in meshes])
    print("baking", len(p), "vertices against", len(tri), "triangles", flush=True)
    raw = run(p, nn)
    at = 0
    for m in meshes:  # ground buried under a house is black, and would darken the lane beside it
        k, e = len(m["pos"]), m["idx"].reshape(-1, 3)
        q = raw[at:at + k]; at += k
        if m["mat"] != 20:
            continue
        dark = q[:, 0] < 0.035
        for _ in range(8):
            own, n = np.zeros((k, 5)), np.zeros(k)
            for i, j in ((0, 1), (1, 2), (2, 0), (1, 0), (2, 1), (0, 2)):
                ok = ~dark[e[:, j]]
                np.add.at(own, e[ok, i], q[e[ok, j]]); np.add.at(n, e[ok, i], 1)
            fill = dark & (n > 0)
            q[fill] = own[fill] / n[fill, None]; dark &= ~fill
    at = 0
    for m in meshes:  # shares a little light between neighbours, to take out the grain
        k, e = len(m["pos"]), m["idx"].reshape(-1, 3)
        q, own = raw[at:at + k], np.zeros((k, 5)); n = np.zeros(k)
        for i, j in ((0, 1), (1, 2), (2, 0), (1, 0), (2, 1), (0, 2)):
            np.add.at(own, e[:, i], q[e[:, j]]); np.add.at(n, e[:, i], 1)
        raw[at:at + k] = np.where(n[:, None] > 0, q * .5 + own / np.maximum(n, 1)[:, None] * .5, q)
        at += k
    v = encode(raw)
    at = 0
    for m in meshes:
        k = len(m["pos"])
        m["light"] = v[at:at + k, :4]
        if m["mat"] != 20:
            m["aux"][:, 1] = v[at:at + k, 4]
        at += k
    return meshes
