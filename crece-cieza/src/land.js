// Shape of the ground. Metres, x east, y up, z south, origin at the centre of the 4 km map.
export const HALF = 2000 // half the side of the real map
export const REACH = 4000 // half the side of the area you can draw on
const GROUND = 170 // altitude of y = 0
export const EDGE = 1024
const RIM = 24 // how far new land reaches past the brush

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }
export const mix = (a, b, t) => a + (b - a) * t

/** Repeatable number in [0, 1) for a lattice cell. */
export function hash(x, y, seed = 0) {
	let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1)
	h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
	h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
	return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

export function noise(x, y, seed = 0) {
	const i = Math.floor(x), j = Math.floor(y), u = smooth(0, 1, x - i), v = smooth(0, 1, y - j)
	return mix(mix(hash(i, j, seed), hash(i + 1, j, seed), u), mix(hash(i, j + 1, seed), hash(i + 1, j + 1, seed), u), v)
}

/** Distance from p to the segment ab. */
export function segment(px, pz, ax, az, bx, bz) {
	const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz
	const t = l ? clamp(((px - ax) * dx + (pz - az) * dz) / l) : 0
	return Math.hypot(px - ax - dx * t, pz - az - dz * t)
}

async function gunzip(res) {
	let buf = await res.arrayBuffer()
	// Some servers already undo the gzip as a content encoding.
	if (new Uint8Array(buf, 0, 2).join() === '31,139')
		buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
	return buf
}

export async function loadLand(maskImage) {
	const res = await fetch('mapa.bin.gz')
	if (!res.ok) throw new Error('mapa.bin.gz: ' + res.status)
	const buf = await gunzip(res)
	const len = new DataView(buf).getUint32(0, true)
	const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len)))
	const map = {}
	let at = 4 + len
	for (const [name, [type, size]] of Object.entries(meta)) {
		const T = type === 'uint8' ? Uint8Array : Uint16Array
		map[name] = new T(buf, at, size)
		at = (at + size * T.BYTES_PER_ELEMENT + 3) & ~3
	}
	const canvas = Object.assign(document.createElement('canvas'), { width: maskImage.width, height: maskImage.height })
	const ctx = canvas.getContext('2d', { willReadFrequently: true })
	ctx.drawImage(maskImage, 0, 0)
	return new Land(map, ctx.getImageData(0, 0, maskImage.width, maskImage.height))
}

const N = 401 // terrain samples per side, 10 m apart
export const CELL = 16, SIDE = (REACH * 2) / CELL + 1 // grid of the land you add
export const PAINT = 1024 // texels per side of the ground paint

class Land {
	constructor(map, mask) {
		this.map = map
		this.mask = mask
		this.edge = new Float32Array(EDGE)
		for (let i = 0; i < EDGE; i++) {
			const a = (i / EDGE) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a)
			const ragged = noise(c * 3 + 9, s * 3 + 9, 1) * 0.6 + noise(c * 14 + 20, s * 14 + 20, 2) * 0.28 + noise(c * 50 + 70, s * 50 + 70, 3) * 0.12
			this.edge[i] = 1965 * (Math.abs(c) ** 3.4 + Math.abs(s) ** 3.4) ** (-1 / 3.4) * (1 - 0.13 * ragged)
		}
		const rim = this.edge.map((r, i) => this.real(r * Math.cos((i / EDGE) * Math.PI * 2), r * Math.sin((i / EDGE) * Math.PI * 2)))
		const blur = (k) => rim.map((_, i) => { let s = 0; for (let j = -k; j <= k; j++) s += rim[(i + j + EDGE) % EDGE]; return s / (2 * k + 1) })
		this.rims = [rim, blur(12), blur(60)]
		this.field = new Float32Array(SIDE * SIDE)
		this.paint = new Uint8Array(PAINT * PAINT * 4)
		this.clear()
	}

	clear() { this.field.fill(-1e3); this.paint.fill(0) }

	ring(values, x, z) {
		const a = ((Math.atan2(z, x) / (Math.PI * 2) + 1) % 1) * EDGE, i = Math.floor(a)
		return mix(values[i % EDGE], values[(i + 1) % EDGE], a - i)
	}

	/** Metres past the edge of the real island; negative inside. */
	outside(x, z) { return Math.hypot(x, z) - this.ring(this.edge, x, z) }

	real(x, z) {
		const u = clamp((x + HALF) / 10, 0, N - 1.001), v = clamp((z + HALF) / 10, 0, N - 1.001), i = Math.floor(u), j = Math.floor(v)
		const h = this.map.height, k = j * N + i
		return mix(mix(h[k], h[k + 1], u - i), mix(h[k + N], h[k + N + 1], u - i), v - j) / 50 - GROUND
	}

	/** Ground height anywhere: the real terrain, then a landscape that settles down away from it. */
	height(x, z) {
		const d = this.outside(x, z)
		if (d <= 0) return this.real(x, z)
		const [near, mid, far] = this.rims
		const h = mix(mix(this.ring(near, x, z), this.ring(mid, x, z), smooth(0, 140, d)), this.ring(far, x, z) * 0.8, smooth(120, 1100, d))
		return h + (noise(x / 170, z / 170, 5) - 0.5) * 26 * smooth(0, 260, d)
	}

	/** Bit set of what already stands there: 1 water, 2 road, 4 building. */
	taken(x, z) {
		if (Math.abs(x) >= HALF || Math.abs(z) >= HALF) return 0
		const { width, data } = this.mask, k = width / (HALF * 2)
		const i = (Math.floor((z + HALF) * k) * width + Math.floor((x + HALF) * k)) * 4
		return (data[i] > 90 ? 1 : 0) | (data[i + 1] > 90 ? 2 : 0) | (data[i + 2] > 90 ? 4 : 0)
	}

	added(x, z) {
		const i = Math.round((x + REACH) / CELL), j = Math.round((z + REACH) / CELL)
		return i >= 0 && j >= 0 && i < SIDE && j < SIDE ? this.field[j * SIDE + i] : -1e3
	}

	/** Adds or removes ground along a segment, and paints it. style is -1 to erase. Returns the touched box. */
	brush(ax, az, bx, bz, r, style) {
		const pad = r + RIM + CELL * 3
		const box = [Math.min(ax, bx) - pad, Math.min(az, bz) - pad, Math.max(ax, bx) + pad, Math.max(az, bz) + pad]
		const cells = (size, step) => box.map((v, k) => clamp(k < 2 ? Math.floor((v + REACH) / step) : Math.ceil((v + REACH) / step), 0, size - 1))
		const [i0, j0, i1, j1] = cells(SIDE, CELL)
		for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
			const x = i * CELL - REACH, z = j * CELL - REACH, d = segment(x, z, ax, az, bx, bz), k = j * SIDE + i
			if (style < 0) this.field[k] = Math.min(this.field[k], d - r)
			else this.field[k] = Math.max(this.field[k], r + RIM - d - (noise(x / 45, z / 45, 6) - 0.3) * 26)
		}
		const step = (REACH * 2) / PAINT, [p0, q0, p1, q1] = cells(PAINT, step)
		for (let q = q0; q <= q1; q++) for (let p = p0; p <= p1; p++) {
			const x = (p + 0.5) * step - REACH, z = (q + 0.5) * step - REACH
			const cover = clamp((r + 4 - segment(x, z, ax, az, bx, bz) - noise(x / 22, z / 22, 8) * 10) / 12)
			if (!cover) continue
			const k = (q * PAINT + p) * 4
			for (let s = 0; s < 4; s++) this.paint[k + s] = s === style ? Math.max(this.paint[k + s], cover * 255) : this.paint[k + s] * (1 - cover)
		}
		return box
	}

	/** First point where a ray meets the ground, whether or not there is land yet. */
	hit(o, d) {
		let a = 0
		const reach = REACH - 60
		for (let t = 0; t < 16000; t += 18 + t * 0.002) {
			const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t
			if (y < 460 && y < this.height(x, z)) {
				if (t === 0) return null
				let b = t
				for (let k = 0; k < 12; k++) { const m = (a + b) / 2; if (o.y + d.y * m < this.height(o.x + d.x * m, o.z + d.z * m)) b = m; else a = m }
				const p = { x: o.x + d.x * b, z: o.z + d.z * b, t: b }
				return Math.abs(p.x) < reach && Math.abs(p.z) < reach ? p : null
			}
			a = t
		}
		return null
	}
}
