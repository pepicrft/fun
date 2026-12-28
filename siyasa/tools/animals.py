"""Donkeys, goats and hens, modelled as blended capsules and played like the people."""
import numpy as np
from skimage.measure import marching_cubes

CLAY, PELT = 6, 7


def rot(axis, deg):
    a = np.eye(3)["xyz".index(axis)]; t = np.radians(deg)
    K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + np.sin(t) * K + (1 - np.cos(t)) * K @ K


def lathe(profile, n=20):
    pr = np.array(profile, float); a = np.linspace(0, 2 * np.pi, n, endpoint=False)
    v = np.stack([pr[:, None, 0] * np.sin(a), np.repeat(pr[:, 1:2], n, 1), pr[:, None, 0] * np.cos(a)], -1).reshape(-1, 3)
    f = []
    for i in range(len(pr) - 1):
        for j in range(n):
            k = (j + 1) % n
            f += [[i * n + j, i * n + k, (i + 1) * n + k], [i * n + j, (i + 1) * n + k, (i + 1) * n + j]]
    return v, np.array(f)


def both(parts):
    out = []
    for name, a, b, ra, rb, tint in parts:
        for s, l in ((1, "L"), (-1, "R")):
            out.append((name + l, (a[0] * s, a[1], a[2]), (b[0] * s, b[1], b[2]), ra, rb, tint))
    return out


DONKEY = [
    ("body", (0, .90, -.40), (0, .91, .36), .225, .215, 0), ("body", (0, .83, -.18), (0, .82, .16), .235, .235, .35), ("body", (0, .95, -.44), (0, .90, -.52), .20, .17, 0), ("body", (0, .84, .42), (0, .92, .46), .17, .15, 0),
    ("neck", (0, .98, .42), (0, 1.27, .72), .15, .098, 0), ("head", (0, 1.32, .76), (0, 1.13, 1.02), .098, .066, 0), ("head", (0, 1.24, .84), (0, 1.17, .93), .088, .07, 0), ("head", (0, 1.11, 1.05), (0, 1.075, 1.09), .062, .056, 1),
    ("tail", (0, .99, -.64), (0, .62, -.72), .026, .018, 0), ("tail", (0, .62, -.72), (0, .44, -.72), .03, .022, .2),
] + both([("ear", (.055, 1.39, .74), (.105, 1.64, .70), .034, .013, .15), ("eye", (.082, 1.27, .84), (.084, 1.268, .842), .014, .014, -1),
          ("fore", (.13, .80, .34), (.115, .46, .36), .098, .050, 0), ("foreshin", (.115, .46, .36), (.115, .12, .345), .042, .032, .3), ("foreshin", (.115, .055, .355), (.115, .035, .37), .044, .05, -1),
          ("hind", (.13, .84, -.42), (.125, .54, -.36), .145, .072, 0), ("hind", (.125, .54, -.36), (.12, .43, -.50), .06, .042, 0), ("hindshin", (.12, .43, -.50), (.12, .12, -.465), .038, .031, .3), ("hindshin", (.12, .055, -.455), (.12, .035, -.44), .044, .05, -1)])
GOAT = [
    ("body", (0, .52, -.24), (0, .53, .20), .135, .135, 0), ("body", (0, .47, -.12), (0, .47, .10), .145, .14, .3), ("body", (0, .56, -.28), (0, .52, -.32), .11, .10, 0),
    ("neck", (0, .57, .22), (0, .78, .36), .085, .058, 0), ("head", (0, .81, .37), (0, .725, .52), .058, .036, 0), ("head", (0, .72, .52), (0, .715, .535), .036, .032, .8), ("head", (0, .70, .47), (0, .615, .47), .016, .006, .6),
    ("tail", (0, .62, -.38), (0, .66, -.46), .024, .014, 0),
] + both([("horn", (.028, .86, .35), (.045, .97, .27), .015, .010, -1), ("horn", (.045, .97, .27), (.075, .98, .18), .010, .005, -1), ("ear", (.05, .82, .36), (.13, .77, .35), .019, .010, 0), ("eye", (.046, .80, .43), (.047, .80, .43), .008, .008, -1),
          ("fore", (.075, .47, .19), (.07, .27, .20), .055, .028, 0), ("foreshin", (.07, .27, .20), (.07, .055, .19), .024, .018, 0), ("foreshin", (.07, .025, .20), (.07, .018, .21), .024, .026, -1),
          ("hind", (.08, .50, -.25), (.075, .32, -.21), .080, .040, 0), ("hind", (.075, .32, -.21), (.07, .25, -.30), .034, .023, 0), ("hindshin", (.07, .25, -.30), (.07, .055, -.275), .021, .017, 0), ("hindshin", (.07, .025, -.27), (.07, .018, -.26), .024, .026, -1)])
HEN = [
    ("body", (0, .175, -.05), (0, .185, .055), .066, .062, 0), ("body", (0, .20, -.09), (0, .285, -.165), .042, .020, 1), ("body", (0, .22, -.10), (0, .31, -.13), .03, .015, 1),
    ("neck", (0, .205, .075), (0, .29, .105), .037, .021, .2), ("head", (0, .305, .11), (0, .305, .125), .021, .018, .1), ("head", (0, .302, .14), (0, .296, .163), .008, .003, -1), ("comb", (0, .328, .10), (0, .334, .125), .006, .008, 2), ("comb", (0, .283, .135), (0, .272, .135), .007, .006, 2),
] + both([("body", (.045, .185, -.045), (.055, .18, .03), .036, .034, .5), ("legs", (.028, .13, .0), (.028, .03, .005), .010, .0055, -1), ("legs", (.028, .008, -.01), (.03, .006, .045), .005, .004, -1)])


def blend(parts, res, k):
    A = np.array([p[1] for p in parts]); B = np.array([p[2] for p in parts]); ra = np.array([p[3] for p in parts]); rb = np.array([p[4] for p in parts])
    lo = np.minimum(A, B).min(0) - ra.max() - .02; hi = np.maximum(A, B).max(0) + ra.max() + .02
    n = np.ceil((hi - lo) / res).astype(int)
    P = np.stack(np.meshgrid(*[lo[i] + np.arange(n[i]) * res for i in range(3)], indexing="ij"), -1)

    def dists(p):
        out = []
        for a, b, r, s in zip(A, B, ra, rb):
            u = b - a; t = np.clip(((p - a) @ u) / (u @ u + 1e-12), 0, 1)
            out.append(np.linalg.norm(p - a - t[..., None] * u, axis=-1) - (r + (s - r) * t))
        return np.stack(out)
    d = dists(P)
    f = -k * np.log(np.exp(-np.clip(d / k, -40, 40)).sum(0))
    v, F, _, _ = marching_cubes(f, 0, spacing=(res,) * 3)
    v = v + lo
    dv = dists(v)
    w = np.exp(-np.clip(dv / (k * 1.6), -30, 30)); w /= w.sum(0)
    return v, F, w


def animal(name, parts, res, k, frames, secs, move, axis=2, load=False):
    v, F, w = blend(parts, res, k)
    c = np.cross(v[F[:, 1]] - v[F[:, 0]], v[F[:, 2]] - v[F[:, 0]])
    if (c * (v[F].mean(1) - v.mean(0))).sum() < 0: F = F[:, ::-1]
    names = [p[0] for p in parts]; tint = np.array([p[5] for p in parts], float)
    P = np.zeros((frames, len(v), 3))
    for i in range(frames):
        M = move(i / frames)
        q = np.zeros_like(v)
        for j, n in enumerate(names):
            R, t = M.get(n, (np.eye(3), np.zeros(3)))
            q += w[j][:, None] * (v @ R.T + t)
        P[i] = q
    owner = w.argmax(0)
    a = (w * np.clip(tint, 0, 1)[:, None]).sum(0)
    mat = np.full(len(v), PELT)
    uv = np.stack([np.arctan2(v[:, 0], v[:, 1] - np.median(v[:, 1])) * .12, v[:, 2] * .9 + v[:, 1] * .3], 1)
    special = tint[owner]
    # Hooves, eyes, horns and beaks reuse the clay look, which is hard and plain; combs too.
    mat[special < 0] = CLAY
    faces, U, A, Mt, W = [F], [uv], [a], [mat], [np.arange(len(v))]
    if load:  # esparto panniers with two water jars a side
        at = len(v)
        for s in (1, -1):
            for q, f, m, aa in [(*lathe([(.02, 0), (.15, .0), (.19, .12), (.205, .30), (.215, .34), (.19, .335), (.17, .1), (.01, .06)], 18), PELT, 1.0)] + [
                    (*lathe([(.01, .1), (.08, .1), (.10, .2), (.095, .30), (.045, .38), (.05, .44), (.04, .44), (.02, .36)], 14), CLAY, 1.0)] * 1:
                for dz in ((-.17, .17) if m == PELT else (-.17, .17)):
                    qq = q * [.86, 1, 1] + [s * .36, .60, dz + .0]
                    P = np.concatenate([P, np.stack([qq + move(i / frames).get("body", (0, np.zeros(3)))[1] for i in range(frames)])], 1)
                    faces.append(f + at); Mt.append(np.full(len(q), m)); A.append(np.full(len(q), aa)); U.append(np.stack([np.arctan2(q[:, 0], q[:, 2]) * .2, q[:, 1]], 1)); W.append(np.arange(len(q)) + at); at += len(q)
        th = np.linspace(-1.9, 1.9, 15); zz = np.linspace(-.36, .36, 5)
        T, Z = np.meshgrid(th, zz, indexing="ij")
        q = np.stack([np.sin(T) * .262, .90 + np.cos(T) * .262, Z], -1).reshape(-1, 3)
        f = np.array([[i * 5 + j, i * 5 + j + 1, (i + 1) * 5 + j + 1, i * 5 + j, (i + 1) * 5 + j + 1, (i + 1) * 5 + j] for i in range(14) for j in range(4)]).reshape(-1, 3)
        P = np.concatenate([P, np.stack([q + move(i / frames).get("body", (0, np.zeros(3)))[1] for i in range(frames)])], 1)
        faces.append(f + at); Mt.append(np.full(len(q), PELT)); A.append(np.full(len(q), 1.0)); U.append(np.stack([T.ravel() * .2, Z.ravel()], 1)); W.append(np.arange(len(q)) + at)
    print(name, P.shape, sum(len(f) for f in faces), "faces", flush=True)
    return dict(name=name, body="animal", animal=True, secs=secs, P=P, F=np.concatenate(faces), M=np.concatenate(Mt), U=np.concatenate(U), A=np.concatenate(A), S=np.concatenate(W))


def about(R, p, t=(0, 0, 0)):
    p = np.asarray(p, float)
    return R, p - R @ p + np.asarray(t, float)


def chain(outer, inner):
    return outer[0] @ inner[0], outer[0] @ inner[1] + outer[1]


S = lambda x: np.sin(2 * np.pi * x)


def quad_walk(h, shoulder, elbow, hip, hock, neck, tail, amp=20, sx=1.0):
    def move(ph):
        M = {"body": (np.eye(3), np.array([0, .008 * S(2 * ph), 0]))}
        for leg, o in (("foreL", 0), ("hindR", .25), ("foreR", .5), ("hindL", .75)):
            up, side = leg[:-1], leg[-1]; s = 1 if side == "L" else -1
            t = (ph + o) % 1
            sw = amp * np.cos(2 * np.pi * t); lift = max(0, -S(t))
            piv, low = (shoulder, elbow) if up == "fore" else (hip, hock)
            a = about(rot("x", -sw), (s * piv[0], piv[1], piv[2]))
            b = about(rot("x", lift * (42 if up == "fore" else 34)), (s * low[0], low[1], low[2]))
            M[leg] = a; M[f"{up}shin{side}"] = chain(a, b)
        n = about(rot("x", 4 * S(2 * ph)), neck)
        for k in ("neck", "head", "earL", "earR", "eyeL", "eyeR", "hornL", "hornR"): M[k] = n
        M["tail"] = about(rot("z", 9 * S(ph)), tail)
        return M
    return move


def quad_idle(neck, tail, down=0.0):
    def move(ph):
        M = {"body": (np.eye(3), np.array([0, .003 * S(ph * 2), 0]))}
        n = about(rot("x", down + 3 * S(ph)) @ rot("y", 7 * S(ph + .2)), neck)
        for k in ("neck", "head", "eyeL", "eyeR", "hornL", "hornR"): M[k] = n
        flick = max(0, S(ph * 3)) ** 6
        for s, l in ((1, "L"), (-1, "R")): M["ear" + l] = chain(n, about(rot("z", -14 * flick * s), (s * .055 * neck[1], neck[1] + .4 * neck[1], neck[2] + .3)))
        M["tail"] = about(rot("z", 18 * S(ph * 2)), tail)
        return M
    return move


def peck(ph):
    d = np.interp(ph, [0, .3, .36, .42, .48, .54, .62, 1], [0, 0, 1, .55, 1, .6, 0, 0])
    b = about(rot("x", 34 * d), (0, .15, 0))
    n = chain(b, about(rot("x", 62 * d) @ rot("y", 16 * S(ph) * (1 - d)), (0, .205, .075)))
    M = {"body": b}
    for k in ("neck", "head", "comb"): M[k] = n
    return M


def herd():
    dn = dict(h=1.15, shoulder=(.13, .80, .34), elbow=(.115, .46, .36), hip=(.13, .84, -.42), hock=(.12, .43, -.50), neck=(0, .98, .42), tail=(0, .99, -.64))
    return [
        animal("asno", DONKEY, .024, .022, 16, 1.25, quad_walk(**dn, amp=17), load=True),
        animal("asno_quieto", DONKEY, .024, .022, 12, 6.0, quad_idle((0, .98, .42), (0, .99, -.64), 12)),
        animal("cabra", GOAT, .0165, .014, 12, 5.0, quad_idle((0, .57, .22), (0, .62, -.38), 16)),
        animal("gallina", HEN, .0075, .008, 16, 3.4, peck),
    ]
