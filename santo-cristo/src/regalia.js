import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { smoothstep } from './figure.js'
import { random } from './hair.js'

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
const M = (x, y, z, rx = 0, ry = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), typeof s === 'number' ? V(s, s, s) : s)
export const merge = (list) => mergeGeometries(list.map((g) => { const h = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(h.attributes)) if (!['position', 'normal', 'uv'].includes(k)) h.deleteAttribute(k); return h }))
// Profiles may be written either way; faces point outwards when they run upwards.
const lathe = (pts, seg = 32) => new THREE.LatheGeometry((pts[0][1] > pts[pts.length - 1][1] ? [...pts].reverse() : pts).map((p) => new THREE.Vector2(...p)), seg)

// ------------------------------------------------------------------ tonelete

export function skirt(fig, { length, flare, postZ }) {
	const cx = 0, cz = fig.midZ(fig.lm.waist[1]), top = fig.lm.waist[1] - 0.005, bottom = top - 0.50 * length
	const rows = 72, cols = 220, raw = fig.outline(top + 0.02, bottom, rows, cols, cx, cz)
	// Smooth the outline around the body, then let the cloth only ever move outwards as it falls.
	for (let pass = 0; pass < 14; pass++) for (const r of raw) { const c = r.slice(); for (let j = 0; j < cols; j++) r[j] = Math.max(c[j], (c[(j + cols - 1) % cols] + c[j] + c[(j + 1) % cols] + c[(j + 2) % cols] + c[(j + cols - 2) % cols]) / 5) }
	// The hem and waistline are not level, so each ring clears its neighbours too.
	const R = raw.map((_, i) => raw[0].map((_, j) => Math.max(...[-4, -3, -2, -1, 0, 1, 2, 3, 4].map((d) => raw[Math.min(rows - 1, Math.max(0, i + d))][j]))))
	for (let i = 1; i < rows; i++) for (let j = 0; j < cols; j++) R[i][j] = Math.max(R[i][j], R[i - 1][j] - 0.0006)
	for (let pass = 0; pass < 10; pass++) for (let i = 1; i < rows - 1; i++) for (let j = 0; j < cols; j++) R[i][j] = Math.max(R[i][j], (R[i - 1][j] + R[i][j] * 2 + R[i + 1][j]) / 4)
	const pos = [], uv = [], idx = [], hem = []
	const point = (i, j) => {
		const v = i / (rows - 1), a = ((j / cols) - 0.5) * Math.PI * 2, jj = ((j % cols) + cols) % cols, k = (jj + cols / 2) % cols
		const front = 0.5 + 0.5 * Math.cos(a)
		const folds = (Math.sin(a * 7 + 0.6) * 0.5 + Math.sin(a * 11 + 2) * 0.3 + Math.sin(a * 17) * 0.2) * (0.0015 + 0.017 * flare * v * v) * (1 - 0.55 * front)
		const gather = Math.sin(a * 46) * 0.0016 * (1 - smoothstep(0, 0.14, v))
		const r = R[i][k] + 0.007 + 0.012 * smoothstep(0, 0.25, v) + 0.085 * flare * v * (0.55 + 0.45 * Math.abs(Math.sin(a))) + folds + gather
		const y = top + 0.012 * front - (top - bottom) * v * (1 + 0.035 * front) + 0.012 * Math.sin(a) ** 2 * v
		return V(cx + Math.sin(a) * r, y, Math.max(cz + Math.cos(a) * r, postZ + 0.004))
	}
	for (let i = 0; i < rows; i++) for (let j = 0; j <= cols; j++) {
		const p = point(i, j)
		pos.push(p.x, p.y, p.z); uv.push(Math.abs(j / cols - 0.5) * 2, 1 - i / (rows - 1))
		if (i === rows - 1 && j < cols) hem.push(p)
		if (i < rows - 1 && j < cols) { const a = i * (cols + 1) + j; idx.push(a, a + cols + 1, a + 1, a + 1, a + cols + 1, a + cols + 2) }
	}
	const g = new THREE.BufferGeometry()
	g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals()
	const waist = []; for (let j = 0; j < cols; j += 4) waist.push(point(0, j))
	return { geometry: g, hem, belt: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(waist, true), 220, 0.0055, 8, true) }
}

/** Twisted bullion fringe sewn under the hem. */
export function fringe(hem) {
	const curve = new THREE.CatmullRomCurve3(hem, true), n = 620, L = 0.044
	const strand = new THREE.CylinderGeometry(0.0017, 0.0021, L, 5, 5)
	strand.translate(0, -L / 2, 0)
	const mesh = new THREE.InstancedMesh(strand, null, n), rnd = random(3), c = hem.reduce((s, p) => s.add(p), V()).divideScalar(hem.length)
	for (let i = 0; i < n; i++) {
		const p = curve.getPointAt(i / n), o = p.clone().sub(c).setY(0).normalize()
		mesh.setMatrixAt(i, M(p.x, p.y + 0.003, p.z, (rnd() - 0.5) * 0.14 - o.z * 0.07, rnd() * 6, (rnd() - 0.5) * 0.14 + o.x * 0.07, V(1, 0.9 + rnd() * 0.2, 1)))
	}
	return { strands: mesh, braid: new THREE.TubeGeometry(curve, 420, 0.0052, 8, true) }
}

// ------------------------------------------------------------------ lace over the arms of the cross

export function laceCloth(beam) {
	const parts = []
	for (const s of [-1, 1]) {
		const w = 0.52, cols = 110, rows = 54, pos = [], uv = [], idx = []
		for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
			const u = j / cols, v = i / rows, x0 = 0.05 + w * u
			const drop = 0.46 + 0.26 * smoothstep(0.55, 0.05, u) - 0.13 * smoothstep(0.62, 1, u) + 0.03 * Math.sin(u * 9)
			const wrap = Math.min(1, v / 0.12), fall = Math.max(0, (v - 0.12) / 0.88)
			const a = (1 - wrap) * Math.PI * 0.62, r = beam.r + 0.005
			const fold = (Math.sin(u * 30 + 1) + 0.6 * Math.sin(u * 47 + s)) * 0.013 * smoothstep(0, 0.5, fall)
			const x = s * (x0 + 0.07 * fall * (u - 0.35) + fold * 0.4)
			pos.push(x, beam.y + Math.sin(a) * r - fall * drop, beam.z + Math.cos(a) * r + fold * 0.9 - 0.02 * fall)
			uv.push(u * 1.5, 0.09 + (1 - v) * drop * 1.9)
			if (i < rows && j < cols) { const q = i * (cols + 1) + j; s > 0 ? idx.push(q, q + cols + 1, q + 1, q + 1, q + cols + 1, q + cols + 2) : idx.push(q, q + 1, q + cols + 1, q + 1, q + cols + 2, q + cols + 1) }
		}
		const g = new THREE.BufferGeometry()
		g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); parts.push(g)
	}
	return merge(parts)
}

// ------------------------------------------------------------------ cross

export function cross(beam, postZ, baseY) {
	const r = beam.r, half = 0.86, topY = beam.y + 0.34
	const post = new THREE.CylinderGeometry(r, r, topY - baseY, 40, 1).applyMatrix4(M(0, (topY + baseY) / 2, postZ - r))
	const arm = new THREE.CylinderGeometry(r, r, half * 2, 40, 1).applyMatrix4(M(0, beam.y, beam.z, 0, 0, Math.PI / 2))
	const ring = (d) => lathe([[r, -d], [r + 0.006, -d * 0.7], [r + 0.009, 0], [r + 0.006, d * 0.7], [r, d]], 40)
	const cap = lathe([[r, 0], [r + 0.012, 0.004], [r + 0.013, 0.016], [r - 0.004, 0.026], [0.016, 0.040], [0.010, 0.052], [0.020, 0.064], [0.024, 0.078], [0.018, 0.094], [0.006, 0.106], [0.0001, 0.112]], 40)
	const trim = [cap.clone().applyMatrix4(M(0, topY, postZ - r)), cap.clone().applyMatrix4(M(half, beam.y, beam.z, 0, 0, -Math.PI / 2)), cap.clone().applyMatrix4(M(-half, beam.y, beam.z, 0, 0, Math.PI / 2))]
	for (const x of [0.60, 0.80]) for (const s of [-1, 1]) trim.push(ring(0.012).applyMatrix4(M(s * x, beam.y, beam.z, 0, 0, Math.PI / 2)))
	for (const y of [0.22, 0.31]) trim.push(ring(0.012).applyMatrix4(M(0, beam.y + y, postZ - r)))
	trim.push(ring(0.014).applyMatrix4(M(0, baseY + 0.12, postZ - r)))
	const joint = new THREE.CylinderGeometry(r * 0.9, r * 0.9, Math.abs(beam.z - postZ + r) + 0.001, 32).applyMatrix4(M(0, beam.y, (beam.z + postZ - r) / 2, Math.PI / 2))
	return { shaft: merge([post, arm, joint]), trim: merge(trim), topY, half }
}

export function inri(y, z) {
	const plate = new THREE.BoxGeometry(0.225, 0.082, 0.010, 1, 1, 1).applyMatrix4(M(0, y, z))
	const beads = []
	for (let i = 0; i < 40; i++) { const t = (i / 40) * 4, s = Math.floor(t), f = t - s, w = 0.119, h = 0.047; const [x, yy] = s === 0 ? [-w + 2 * w * f, h] : s === 1 ? [w, h - 2 * h * f] : s === 2 ? [w - 2 * w * f, -h] : [-w, -h + 2 * h * f]; beads.push(new THREE.SphereGeometry(0.0072, 10, 8).applyMatrix4(M(x, y + yy, z))) }
	return { plate, beads: merge(beads) }
}

/** Stepped bundles of rays around an embossed disc. */
export function burst(c) {
	const rays = []
	const bar = (a, r0, r1, w, z, off = 0) => {
		const L = r1 - r0, g = new THREE.CylinderGeometry(w * 0.92, w * 0.62, L, 4, 1).applyMatrix4(new THREE.Matrix4().makeScale(1, 1, 0.8))
		g.translate(off, r0 + L / 2, 0); g.applyMatrix4(new THREE.Matrix4().makeRotationZ(-a)); g.translate(c.x, c.y, c.z + z)
		rays.push(g.toNonIndexed()); rays[rays.length - 1].computeVertexNormals()
	}
	const D = Math.PI / 180
	for (const [deg, len] of [[33, 0.50], [57, 0.52], [80, 0.50], [105, 0.48], [128, 0.52], [151, 0.86], [170, 0.62]]) for (const s of [-1, 1]) for (let k = -3; k <= 3; k++) bar(s * deg * D, 0.09, len - Math.abs(k) * 0.034 - (k > 0 ? 0.012 : 0), 0.0072, 0.006 - Math.abs(k) * 0.0013, k * 0.0118)
	const n = 88
	for (let k = 0; k < n; k++) { const step = k % 8, l = 0.225 - Math.abs(step - 4) * 0.017; bar((k / n) * Math.PI * 2, 0.085, l, 0.0050, 0.016 + (k % 2) * 0.002) }
	const disc = lathe([[0.0001, 0.030], [0.05, 0.027], [0.088, 0.018], [0.100, 0.010], [0.106, 0.012], [0.109, 0.004], [0.108, 0]], 72)
	const p = disc.attributes.position, uv = disc.attributes.uv
	for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 + p.getX(i) / 0.22, 0.5 - p.getZ(i) / 0.22)
	disc.applyMatrix4(M(c.x, c.y, c.z + 0.016, Math.PI / 2))
	return { rays: merge(rays), disc }
}

/** Two-ply cord hanging from the ends of the cross, with tassels. */
export function cords(beam, endY) {
	const a = [], b = []
	for (const s of [-1, 1]) {
		const x = s * 0.73, z = beam.z + beam.r + 0.008, L = beam.y - endY
		for (const ph of [0, Math.PI]) {
			const pts = []; for (let i = 0; i <= 420; i++) { const t = i / 420, q = t * L * 260 + ph; pts.push(V(x + s * 0.05 * t * t + Math.cos(q) * 0.0032, beam.y + 0.03 - t * L, z + 0.05 * Math.sin(t * Math.PI) + Math.sin(q) * 0.0032)) }
			;(ph ? b : a).push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 1500, 0.0034, 6))
		}
		b.push(new THREE.TorusGeometry(beam.r + 0.007, 0.006, 8, 40).applyMatrix4(M(x, beam.y, beam.z, 0, Math.PI / 2)))
		for (const dx of [-0.018, 0.02]) {
			const y = beam.y - 0.12 - dx, t = lathe([[0.0001, 0.032], [0.008, 0.028], [0.013, 0.016], [0.009, 0.004], [0.012, 0]], 20); b.push(t.applyMatrix4(M(x + dx, y, z + 0.01)))
			for (let k = 0; k < 26; k++) { const q = (k / 26) * Math.PI * 2; (k % 2 ? a : b).push(new THREE.CylinderGeometry(0.0016, 0.0018, 0.075, 5).applyMatrix4(M(x + dx + Math.cos(q) * 0.011, y - 0.037, z + 0.01 + Math.sin(q) * 0.011, 0.06 * Math.sin(q), 0, 0.06 * Math.cos(q)))) }
		}
	}
	return [merge(a), merge(b)]
}

export function nails(fig) {
	const list = []
	for (const s of ['L', 'R']) {
		const w = V(...fig.lm['wrist' + s]), h = V(...fig.lm['hand' + s]), p = w.lerp(h, 0.55)
		list.push(nail().applyMatrix4(M(p.x, p.y, p.z + 0.026, Math.PI / 2 - 0.1)))
	}
	const f = V(...fig.lm.footR).lerp(V(...fig.lm.ankleL), 0.42)
	list.push(nail().applyMatrix4(M(f.x, f.y + 0.014, f.z + 0.052, Math.PI / 2 - 0.35)))
	return merge(list)
}
/** Wedge between the post and the soles, so the nailed feet bear on the cross. */
export function footrest(fig, postZ) {
	const f = V(...fig.lm.footL), g = new THREE.BoxGeometry(0.13, 0.05, 1), p = g.attributes.position
	for (let i = 0; i < p.count; i++) { const front = p.getZ(i) > 0; p.setXYZ(i, p.getX(i) + f.x * 0.4, p.getY(i) + (front ? 0.040 : 0.062), front ? f.z : postZ - 0.02) }
	g.computeVertexNormals(); return g
}

const nail = () => lathe([[0.0001, 0.017], [0.005, 0.016], [0.0092, 0.011], [0.0098, 0.007], [0.0045, 0.004], [0.004, -0.02]], 12)

// ------------------------------------------------------------------ float

export function base(y) {
	const tier = (w, d, prof, h) => {
		// Sweeps a moulding profile around a rounded rectangle.
		const pos = [], uv = [], idx = [], N = 160, per = 2 * (w + d)
		for (let i = 0; i < prof.length; i++) for (let j = 0; j <= N; j++) {
			const a = (j / N) * Math.PI * 2, e = 0.30, c = Math.cos(a), s = Math.sin(a), o = prof[i][0]
			pos.push(Math.sign(c) * Math.pow(Math.abs(c), e) * (w / 2 + o), prof[i][1] * h, Math.sign(s) * Math.pow(Math.abs(s), e) * (d / 2 + o)); uv.push((j / N) * per * 1.6, prof[i][1])
			if (i < prof.length - 1 && j < N) { const q = i * (N + 1) + j; idx.push(q, q + N + 1, q + 1, q + 1, q + N + 1, q + N + 2) }
		}
		const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g
	}
	const P = [[-0.4, 0], [0.07, 0], [0.085, 0.06], [0.06, 0.12], [0.03, 0.17], [0.0, 0.24], [-0.012, 0.40], [0, 0.58], [0.035, 0.70], [0.028, 0.75], [0.055, 0.82], [0.072, 0.90], [0.060, 0.97], [0.03, 1], [-0.4, 1]]
	return merge([tier(1.30, 0.92, P, 0.30).translate(0, y - 0.30, 0), tier(0.80, 0.52, P, 0.17).translate(0, y, 0)])
}

export function candelabra(y) {
	const metal = [], glass = [], seats = [], seat = (x, yy, z) => {
		metal.push(lathe([[0.004, -0.12], [0.011, -0.115], [0.016, -0.095], [0.009, -0.075], [0.014, -0.055], [0.010, -0.045], [0.018, -0.02], [0.030, -0.008], [0.031, 0], [0.0001, 0.001]], 18).applyMatrix4(M(x, yy, z)))
		glass.push(lathe([[0.024, 0], [0.036, 0.018], [0.044, 0.045], [0.045, 0.072], [0.038, 0.105], [0.030, 0.126], [0.033, 0.136]], 28).applyMatrix4(M(x, yy, z)))
		seats.push(V(x, yy + 0.06, z))
	}
	for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
		const x = sx * 0.57, z = sz * 0.36, H = sz > 0 ? 0.42 : 0.66
		metal.push(lathe([[0.06, 0], [0.062, 0.012], [0.035, 0.03], [0.018, 0.05], [0.028, 0.08], [0.015, 0.11], [0.012, H * 0.45], [0.026, H * 0.5], [0.013, H * 0.56], [0.010, H]], 24).applyMatrix4(M(x, y, z)))
		seat(x, y + H + 0.12, z)
		for (const [n, h0, reach, rise, off] of [[3, 0.50, 0.165, 0.13, 0.4], [4, 0.24, 0.20, 0.10, 0]]) for (let k = 0; k < n; k++) {
			const a = (k / n) * Math.PI * 2 + off + (sx > 0 ? Math.PI : 0), dx = Math.cos(a), dz = Math.sin(a) * 0.8, y0 = y + H * h0, P = (r, h) => V(x + dx * r, y0 + h, z + dz * r)
			metal.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([P(0.01, 0), P(reach * 0.35, -0.045), P(reach * 0.8, -0.03), P(reach, rise * 0.35), P(reach, rise)]), 28, 0.0062, 8))
			const c = []; for (let t = 0; t <= 16; t++) { const q = t * 0.42; c.push(P(reach * 0.45 + Math.cos(q) * 0.030 * (1 - t / 19), 0.004 + Math.sin(q) * 0.030 * (1 - t / 19))) }
			metal.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(c), 26, 0.0036, 6)); seat(x + dx * reach, y0 + rise + 0.115, z + dz * reach)
		}
	}
	return { metal: merge(metal), glass: merge(glass), seats }
}

function petal(w, l, cup, curl, blunt) {
	const g = new THREE.PlaneGeometry(w, l, 6, 8), p = g.attributes.position
	for (let i = 0; i < p.count; i++) { const x = p.getX(i) / (w / 2), v = Math.min(1, Math.max(0, p.getY(i) / l + 0.5)), wd = blunt ? Math.sqrt(1 - ((v - 0.62) / (v < 0.62 ? 0.78 : 0.42)) ** 2) : Math.sin(Math.pow(v, 0.75) * Math.PI * 0.93 + 0.16); p.setXYZ(i, x * (w / 2) * wd, v * l * Math.cos(curl * v), cup * x * x * w * wd + Math.sin(curl * v * v) * l * 0.7) }
	g.computeVertexNormals(); return g
}

export function rose() {
	const out = []
	for (let k = 0; k < 19; k++) { const u = k / 18, a = k * 2.39996, r = 0.003 + 0.010 * u, s = 0.55 + 0.6 * u; out.push(petal(0.036 * s, 0.030 * s, -0.7, 0.10 + 1.15 * u * u, true).applyMatrix4(M(0, 0, r, -0.12 + 0.62 * u)).applyMatrix4(new THREE.Matrix4().makeRotationY(a))) }
	return merge(out)
}
export function lily() {
	const out = []
	for (let k = 0; k < 6; k++) out.push(petal(0.026, 0.066, -0.3, 1.25).applyMatrix4(M(0, 0, 0.004, 0.42 + (k % 2) * 0.1)).applyMatrix4(new THREE.Matrix4().makeRotationY((k * Math.PI) / 3)))
	return merge(out)
}
export const leafGeo = () => merge([0, 1, 2].map((k) => petal(0.030, 0.085, -0.25, 0.8).applyMatrix4(M(0, 0, 0, 0.7)).applyMatrix4(new THREE.Matrix4().makeRotationY(k * 2.1))))

/** Scatters flowers over mounds on the float; returns matrices for blooms and leaves. */
export function bouquet(y) {
	const rnd = random(21), blooms = [], leaves = [], up = V(0, 1, 0)
	const mounds = [[0, y - 0.01, 0.12, 0.26, 0.10, 0.16], [0, y - 0.01, -0.16, 0.24, 0.10, 0.10], [-0.29, y - 0.01, 0, 0.17, 0.20, 0.25], [0.29, y - 0.01, 0, 0.17, 0.20, 0.25], [-0.33, y - 0.17, 0.36, 0.19, 0.17, 0.11], [0.33, y - 0.17, 0.36, 0.19, 0.17, 0.11], [0, y - 0.17, 0.37, 0.24, 0.12, 0.10]]
	for (const [x, yy, z, rx, ry, rz] of mounds) {
		const n = Math.round(1500 * (rx * rz + rx * ry))
		for (let i = 0; i < n; i++) {
			const t = (i + 0.5) / n, el = Math.acos(1 - t * 0.98), a = i * 2.39996, d = V(Math.sin(el) * Math.cos(a), Math.cos(el), Math.sin(el) * Math.sin(a))
			const p = V(x + d.x * rx, yy + d.y * ry, z + d.z * rz), o = V(d.x / rx, d.y / ry, d.z / rz).normalize().add(V(rnd() - 0.5, rnd() - 0.2, rnd() - 0.5).multiplyScalar(0.5)).normalize(), q = new THREE.Quaternion().setFromUnitVectors(up, o)
			q.multiply(new THREE.Quaternion().setFromAxisAngle(up, rnd() * 6))
			blooms.push(new THREE.Matrix4().compose(p, q, V(1, 1, 1).multiplyScalar(1.0 + rnd() * 0.4)))
			if (i % 2) leaves.push(new THREE.Matrix4().compose(p.addScaledVector(o, -0.022), q, V(1, 1, 1).multiplyScalar(0.9 + rnd() * 0.5)))
		}
	}
	return { blooms, leaves }
}
