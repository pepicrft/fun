import * as THREE from 'three'
import { smoothstep } from './figure.js'

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
const SKULL = V(0, 0.012, -0.082) // centre of the cranium in head space

export function random(seed) {
	let s = seed >>> 0
	return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

/** Collects tapered, grooved locks into one geometry, like strands cut by a gouge. */
class Locks {
	constructor() { this.p = []; this.uv = []; this.c = []; this.i = [] }

	add(points, normals, width, thick, shade, grooves = 3) {
		const S = 10, n = points.length, base = this.p.length / 3
		const T = V(), B = V(), N = V()
		for (let k = 0; k < n; k++) {
			T.subVectors(points[Math.min(n - 1, k + 1)], points[Math.max(0, k - 1)]).normalize()
			N.copy(normals[k]).addScaledVector(T, -normals[k].dot(T)).normalize()
			B.crossVectors(T, N)
			const u = k / (n - 1), prof = Math.pow(Math.min(1, u * 7 + 0.25), 0.7) * Math.pow(1 - Math.pow(u, 3.2), 0.75) + 0.02
			for (let s = 0; s < S; s++) {
				const a = (s / S) * Math.PI * 2, cx = Math.cos(a), sy = Math.sin(a)
				const g = 1 - 0.24 * (0.5 + 0.5 * Math.cos(cx * Math.PI * grooves)) * Math.max(0, sy)
				const w = width * prof * cx, t = thick * prof * sy * g
				this.p.push(points[k].x + B.x * w + N.x * t, points[k].y + B.y * w + N.y * t, points[k].z + B.z * w + N.z * t)
				const f = (0.62 + 0.38 * Math.max(0, sy) * g) * shade * (0.82 + 0.18 * u)
				this.c.push(f, f, f); this.uv.push((s / S) * 2, u * n * 0.05 + base * 0.137)
			}
		}
		for (let k = 0; k < n - 1; k++) for (let s = 0; s < S; s++) {
			const a = base + k * S + s, b = base + k * S + ((s + 1) % S)
			this.i.push(a, b, a + S, b, b + S, a + S)
		}
	}

	build() {
		const g = new THREE.BufferGeometry()
		g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3))
		g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3))
		g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
		g.setIndex(this.i)
		g.computeVertexNormals()
		return g
	}
}

/** Walks a lock over the carving: keeps a clearance from the surface and lets gravity win as it leaves the skull. */
function comb(fig, start, dir, o) {
	const { length, wave, freq, phase, lift, gravity, pull, stiff = 0.9 } = o
	const steps = Math.max(9, Math.round(length / (freq > 90 ? 0.0055 : 0.0095))), step = length / steps
	const p = start.clone(), d = dir.clone().normalize(), n = V(), pts = [], nrm = [], side = V(), out = V()
	fig.grad(p, n)
	for (let k = 0; k <= steps; k++) {
		const u = k / steps
		const dist = fig.dist(p.x, p.y, p.z)
		if (dist < 0.055) { fig.grad(p, out); n.lerp(out, 0.55).normalize() }
		const clear = lift * (0.55 + 0.45 * Math.sin(Math.min(1, u * 2.2) * Math.PI * 0.5))
		if (dist < clear) p.addScaledVector(n, (clear - dist) * (k < 2 ? 0.6 : 0.95))
		side.crossVectors(d, n).normalize()
		const amp = wave * smoothstep(0.06, 0.45, u)
		const w = Math.sin(phase + u * length * freq) * amp
		pts.push(p.clone().addScaledVector(side, w).addScaledVector(n, Math.cos(phase * 1.3 + u * length * freq) * amp * 0.45 + amp * 0.3))
		nrm.push(n.clone())
		if (pull) d.lerp(pull(p, u), 0.24)
		d.y -= gravity * (0.10 + 0.5 * u)
		const into = d.dot(n)
		if (dist < clear * 1.8 && into < 0) d.addScaledVector(n, -into * stiff)
		d.normalize()
		p.addScaledVector(d, step)
	}
	return [pts, nrm]
}

const STYLES = {
	talla: { len: 0.27, right: 1.15, left: 0.62, tuck: true },
	larga: { len: 0.36, right: 1, left: 1, tuck: false },
	recogido: { len: 0.17, right: 1, left: 1, tie: true },
	corto: { len: 0.062, right: 1, left: 1, short: true },
	rizado: { len: 0.17, right: 1, left: 1, curly: true }
}

export function buildHair(fig, { style, length, wave, volume }) {
	const st = STYLES[style], rnd = random(1612), L = new Locks()
	const toW = (v) => v.applyMatrix4(fig.headM), dirW = (v) => v.transformDirection(fig.headM)
	const knot = toW(V(0, 0.005, -0.195))
	const rows = 21, skull = toW(SKULL.clone())
	const knotPull = (p) => V().subVectors(knot, p).normalize()
	for (let layer = 0; layer < 2; layer++) for (let r = 0; r < rows; r++) for (const s of [-1, 1]) {
		// Rows run from the forehead to the nape along the central parting.
		const v = (r + layer * 0.5) / (rows - 1)
		const across = layer ? 4 : 6
		for (let c = 0; c < across; c++) {
			const pitch = THREE.MathUtils.lerp(-0.95, 2.55, v), roll = s * (0.012 + ((c + rnd() * 0.5) / across) * (layer ? 0.75 : 1.32))
			const root = V(Math.sin(roll), Math.cos(roll) * Math.cos(pitch), -Math.cos(roll) * Math.sin(pitch))
			const hl = root.clone().multiplyScalar(0.1).add(SKULL)
			const ear = Math.abs(hl.x) > 0.058 && hl.z > -0.09
			// Keep the forehead, temples and ears clear.
			if (hl.z > -0.03 && hl.y < 0.067 + Math.abs(hl.x) * 0.12) continue
			if (ear && hl.y < 0.045) continue
			if (hl.y < -0.075) continue
			const start = V(), wd = root.clone()
			dirW(wd)
			// March to the scalp along the ray from the centre of the skull.
			start.copy(toW(SKULL.clone())).addScaledVector(wd, 0.075)
			for (let k = 0; k < 24; k++) { const dd = fig.dist(start.x, start.y, start.z); start.addScaledVector(wd, -dd * 0.8 + 0.0002); if (Math.abs(dd) < 0.0008) break }
			const back = smoothstep(0.1, 0.6, v), brow = smoothstep(0.02, 0.32, v)
			let dir = V(s * (1 - back * 0.85), -0.15 - 0.35 * back, st.short ? -0.35 : -0.05 - 0.5 * brow - 0.2 * back)
			if (st.tie) dir = V(s * 0.15, -0.05, -1)
			if (st.short) dir = V(s * 0.8, -0.1, 0.25 - 0.8 * back)
			dirW(dir)
			const sideLen = s < 0 ? st.right : st.left
			let len = st.len * length * sideLen * (0.82 + 0.3 * rnd()) * (1 - 0.18 * layer)
			if (!st.short && !st.tie) len += 0.10 * smoothstep(0.75, 0.1, Math.abs(roll)) * (1 - v * 0.6)
			const pull = st.tie ? knotPull : st.tuck && s > 0 ? (p, u) => dirW(V(0.1, -0.55, u < 0.45 ? -0.95 : -0.2)) : !st.short ? (p, u) => u < 0.3 ? dirW(V(s * 0.75 * (1 - back * 0.85), -0.5, -0.38 * (1 - v))) : V(s * 0.04, -1, s < 0 && st.tuck ? 0.22 : 0.05) : (p) => dirW(V(s * 0.35, -0.9, 0.15 - 0.9 * back)).addScaledVector(V().subVectors(skull, p).normalize(), 0.75).normalize()
			if (st.tie) len = Math.max(0.05, start.distanceTo(knot) * 1.04)
			const curl = st.curly ? 2.1 : 1
			const [pts, nrm] = comb(fig, start, dir, {
				length: len, wave: 0.0055 * wave * curl * (0.7 + 0.6 * rnd()) * (st.tie || st.short ? 0.45 : 1), freq: (st.curly ? 105 : 52) * (0.9 + 0.2 * rnd()), phase: c * 0.9 + r * 0.45 + rnd() * 1.2 + s,
				lift: (0.0045 + layer * 0.0055 + (st.curly ? 0.004 : 0)) * volume + 0.0012, gravity: st.tie ? 0.01 : st.short ? 0.06 : 0.42, pull
			})
			L.add(pts, nrm, (0.0088 + 0.0035 * rnd()) * (0.75 + 0.25 * volume), 0.0050 * volume + 0.0008, 0.78 + 0.34 * rnd(), 2 + ((rnd() * 2) | 0))
		}
	}
	// Loose locks that fall over the right shoulder and chest, the mark of the carving.
	if (style === 'talla' || style === 'larga') for (const s of style === 'talla' ? [-1] : [-1, 1]) for (let k = 0; k < 13; k++) {
		const start = toW(V(s * (0.071 + 0.008 * rnd()), 0.035 - 0.010 * (k % 7), -0.072 - 0.008 * (k % 6)))
		const [pts, nrm] = comb(fig, start, dirW(V(s * 0.55, -1, 0.12)), {
			length: (0.17 + 0.075 * rnd()) * length, wave: 0.0085 * wave, freq: 60 + 10 * rnd(), phase: k * 0.8, lift: 0.010 * volume, gravity: 0.5,
			pull: (p, u) => V(-s * 0.05 + (k % 3 - 1) * 0.1, -1, 0.25 - 0.2 * u)
		})
		L.add(pts, nrm, 0.0088 + 0.004 * rnd(), 0.0062 * volume, 0.8 + 0.3 * rnd(), 3)
	}
	if (st.tie) {
		const back = dirW(V(0, -0.2, -1)), right = dirW(V(1, 0, 0)), up = V().crossVectors(back, right)
		for (let k = 0; k < 46; k++) {
			const a = k * 2.4, y = 1 - (k / 45) * 1.75, rr = Math.sqrt(Math.max(0, 1 - y * y)), pts = [], nrm = []
			for (let t = 0; t <= 12; t++) {
				const b = a + (t / 12) * 2.3, yy = y - (t / 12) * 0.22, r2 = Math.sqrt(Math.max(0.02, 1 - yy * yy))
				const n = V().addScaledVector(right, Math.cos(b) * r2).addScaledVector(up, Math.sin(b) * r2).addScaledVector(back, yy).normalize()
				pts.push(knot.clone().addScaledVector(back, 0.012).addScaledVector(n, 0.030 * volume + rr * 0.004)); nrm.push(n)
			}
			L.add(pts, nrm, 0.0088, 0.0062, 0.8 + 0.3 * rnd(), 3)
		}
	}
	return L.build()
}

const BEARDS = { talla: { len: 0.058, fork: 1 }, corta: { len: 0.02, fork: 0 }, larga: { len: 0.115, fork: 0.35 } }

export function buildBeard(fig, { style, wave }) {
	const st = BEARDS[style]
	if (!st) return null
	const L = new Locks(), rnd = random(33), M = V(...fig.lm.mouth).applyMatrix4(fig.headInv)
	const project = (hl) => { const p = hl.clone().applyMatrix4(fig.headM), n = V(); for (let k = 0; k < 14; k++) { const d = fig.dist(p.x, p.y, p.z); fig.grad(p, n); p.addScaledVector(n, -d) } return p }
	const dirW = (v) => v.transformDirection(fig.headM)
	const emit = (hl, dir, len, w, t, k, tip) => {
		const [pts, nrm] = comb(fig, project(hl), dirW(dir), {
			length: len, wave: 0.0036 * wave * Math.min(1, len / 0.03), freq: 120, phase: k, lift: 0.0026 + 0.0018 * rnd(), gravity: 0.03,
			pull: tip && ((p, u) => { const g = tip.clone().sub(p); return g.lengthSq() < 4e-4 ? dirW(V(0, -1, 0.1)) : g.normalize() })
		})
		L.add(pts, nrm, w, t, 0.8 + 0.32 * rnd(), 2)
	}
	const chin = M.y - 0.052
	for (let row = 0; row < 7; row++) {
		const v = row / 6, n = 22
		for (let k = 0; k <= n; k++) {
			const a = ((k + (row % 2) * 0.5) / n - 0.5) * 2, s = Math.sign(a) || 1, aa = Math.abs(a)
			// Jaw line: high on the cheeks by the ears, below the lip in the middle.
			const jawY = THREE.MathUtils.lerp(chin, M.y + 0.040, Math.pow(aa, 2.0)), topY = THREE.MathUtils.lerp(M.y - 0.014, M.y + 0.066, Math.pow(aa, 1.25))
			const y = THREE.MathUtils.lerp(topY, jawY, v) + (rnd() - 0.5) * 0.003
			const x = s * Math.pow(aa, 0.85) * 0.068, z = M.z - 0.004 - 0.098 * Math.pow(aa, 1.9)
			if (aa < 0.34 && y > M.y - 0.0125) continue
			const front = 1 - smoothstep(0.1, 0.75, aa)
			const len = THREE.MathUtils.lerp(0.024, 0.030 + st.len * (0.55 + 0.45 * v), front) * (0.88 + 0.25 * rnd())
			// Short beards follow the tilted head; a long one hangs straight down.
			const tip = V(st.fork ? s * 0.0135 * st.fork : x * 0.3, chin - Math.min(st.len, 0.06) * 1.05, M.z - 0.004).applyMatrix4(fig.headM)
			tip.y -= Math.max(0, st.len - 0.06)
			emit(V(x, y, z), V(s * 0.05 - x * 2, -1, 0.10), len, 0.0052 + 0.002 * rnd(), 0.0036, k * 0.7 + row, front > 0.25 ? tip : null)
		}
	}
	// Moustache, parted under the nose and swept over the corners of the lips.
	for (const s of [-1, 1]) for (let k = 0; k < 9; k++) {
		const q = k / 8
		emit(V(s * (0.003 + 0.021 * q), M.y + 0.0135 - 0.0035 * q * q + 0.002 * rnd(), M.z + 0.004 - 0.005 * q), V(s, -0.30 - 0.55 * q, -0.15), 0.030 - 0.007 * q, 0.0036, 0.0027, k)
	}
	return L.build()
}

export function hairMaterial() {
	// Fine gouge marks running along each lock.
	const c = document.createElement('canvas'), g = c.getContext('2d'), rnd = random(4); c.width = 256; c.height = 128
	g.fillStyle = '#888'; g.fillRect(0, 0, 256, 128)
	for (let k = 0; k < 150; k++) { const x = rnd() * 256, v = rnd() * 255 | 0; g.strokeStyle = `rgba(${v},${v},${v},.5)`; g.lineWidth = 0.8 + rnd() * 2.2; g.beginPath(); for (let y = 0; y <= 128; y += 8) g.lineTo(x + Math.sin((y / 128) * Math.PI * 2 + k) * 2, y); g.stroke() }
	const bump = new THREE.CanvasTexture(c); bump.wrapS = bump.wrapT = THREE.RepeatWrapping; bump.anisotropy = 8
	return new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.46, specularIntensity: 0.75, specularColor: '#ffc8a0', clearcoat: 0.07, clearcoatRoughness: 0.3, bumpMap: bump, bumpScale: 2.2, side: THREE.DoubleSide })
}

/** Woven crown of thorns laid over the hair. */
export function buildCrown(fig) {
	const parts = [], rnd = random(7)
	const at = (a, h, r) => V(Math.sin(a) * 0.092 * r, 0.074 + h - Math.cos(a) * -0.012, -0.075 + Math.cos(a) * 0.112 * r)
	for (let k = 0; k < 7; k++) {
		const pts = [], ph = (k / 7) * Math.PI * 2, f = 5 + (k % 3)
		for (let t = 0; t < 72; t++) {
			const a = (t / 72) * Math.PI * 2, p = at(a, Math.sin(a * f + ph) * 0.0135 + (rnd() - 0.5) * 0.002, 1.09 + Math.cos(a * f + ph) * 0.07)
			pts.push(p.applyMatrix4(fig.headM))
		}
		parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 220, 0.00215 + 0.0007 * rnd(), 6, true))
	}
	const up = V(0, 1, 0), q = new THREE.Quaternion()
	for (let k = 0; k < 84; k++) {
		const a = rnd() * Math.PI * 2, p = at(a, (rnd() - 0.5) * 0.026, 1.10 + rnd() * 0.05)
		const d = V(Math.sin(a) + (rnd() - 0.5) * 1.5, (rnd() - 0.4) * 1.5, Math.cos(a) + (rnd() - 0.5) * 1.5).normalize()
		const l = 0.016 + rnd() * 0.012, g = new THREE.ConeGeometry(0.0015, l, 5, 1)
		g.translate(0, l / 2, 0); g.applyQuaternion(q.setFromUnitVectors(up, d)); g.translate(p.x, p.y, p.z); g.applyMatrix4(fig.headM)
		parts.push(g)
	}
	return parts
}
