// What grows under the brush. Every style is an endless, repeatable town plan hidden under the map,
// and drawing reveals the lots it touches. The same strokes always give the same city.
import { hash, noise, segment, smooth, mix } from './land.js'

export const STYLES = [
	{ id: 'casco', name: 'Casco viejo' },
	{ id: 'ensanche', name: 'Ensanche' },
	{ id: 'floracion', name: 'Floración' },
	{ id: 'siyasa', name: 'Siyâsa' },
]
export const FLOOR = 3.1
export const MAX_HOUSES = 60000, MAX_TREES = 60000
// Wall looks, shared with the facade shader.
export const WALL = { plaster: 0, block: 1, adobe: 2, stone: 3 }
export const TREE = { wild: 0, pine: 1, blossom: 2, street: 3, cypress: 4 }

/** Rotation of each plan and how much its streets wander: [angle, metres, wavelength]. */
const PLAN = [[-0.52, 15, 130], [-0.62, 0, 1], [0.35, 7, 260], [0.2, 9, 90]]
const PITCH = [[66, 27], [76, 60], [8, 7], [15.5, 15.5]]
const STEEP = [6, 9, 3, 9] // height difference a building of each style can absorb

export class City {
	constructor(land) { this.land = land; this.seed = 1; this.clear() }

	clear() { this.lots = new Map(); this.houses = 0; this.trees = 0 }

	/** Street-plan coordinates to map coordinates. */
	place(style, u, v) {
		const [angle, amount, wave] = PLAN[style], a = angle + (hash(style, 0, this.seed) - 0.5) * (this.seed === 1 ? 0 : 3)
		const c = Math.cos(a), s = Math.sin(a), x = u * c - v * s, z = u * s + v * c
		if (!amount) return [x, z]
		return [x + (noise(x / wave, z / wave, this.seed + 11) - 0.5) * 2 * amount, z + (noise(x / wave, z / wave, this.seed + 12) - 0.5) * 2 * amount]
	}

	/** Grows everything within r of a segment. born(distance) gives the moment each lot appears. Returns the new lots. */
	grow(ax, az, bx, bz, r, style, level, born) {
		const [angle, amount] = PLAN[style], a = angle + (hash(style, 0, this.seed) - 0.5) * (this.seed === 1 ? 0 : 3)
		const c = Math.cos(a), s = Math.sin(a), [pu, pv] = PITCH[style], pad = r + amount + 4
		const us = [ax * c + az * s, bx * c + bz * s], vs = [-ax * s + az * c, -bx * s + bz * c]
		const made = []
		for (let j = Math.floor((Math.min(...vs) - pad) / pv); j <= (Math.max(...vs) + pad) / pv; j++)
			for (let i = Math.floor((Math.min(...us) - pad) / pu); i <= (Math.max(...us) + pad) / pu; i++)
				for (const lot of this.plan(style, i, j)) {
					const [x, z] = this.place(style, lot.u, lot.v), d = segment(x, z, ax, az, bx, bz)
					if (d > r - noise(x / 22, z / 22, 8) * 8) continue
					const key = `${style}:${i}:${j}:${lot.k}`, old = this.lots.get(key)
					if (old && old.level === level) continue
					if (this.houses >= MAX_HOUSES || this.trees >= MAX_TREES) return made
					const next = { x, z, style, level, houses: [], trees: [], born: old ? old.born : born(d) }
					lot.build(new Builder(this, next, style, level, lot, i, j))
					if (old) this.drop(key, old)
					this.lots.set(key, next)
					this.houses += next.houses.length
					this.trees += next.trees.length
					made.push(next)
					if (old) made.replaced = true
				}
		return made
	}

	drop(key, lot) { this.lots.delete(key); this.houses -= lot.houses.length; this.trees -= lot.trees.length }

	/** Clears the lots within r of a segment, except those of one style. Returns whether any went. */
	remove(ax, az, bx, bz, r, keep = -1) {
		let any = false
		for (const [key, lot] of this.lots)
			if (lot.style !== keep && segment(lot.x, lot.z, ax, az, bx, bz) < r) { this.drop(key, lot); any = true }
		return any
	}

	plan(style, i, j) {
		const kind = hash(i, j, this.seed + style * 7 + 3)
		return [oldTown, grid, orchard, medina][style](kind, i, j, this.seed)
	}
}

/** Turns one lot into walls, roofs and trees, or into a tree when nothing can stand there. */
class Builder {
	constructor(city, out, style, level, lot, i, j) {
		Object.assign(this, { city, out, style, lot, level: level / 15 })
		this.rnd = (n) => hash(i * 64 + lot.k, j * 64 + n, city.seed + 40 + style)
	}

	/** A block between plan coordinates. roof > 0 is a ridge along u, roof < 0 a pyramid, 0 flat. */
	block(u0, v0, u1, v1, floors, { roof = 0, wall = WALL.plaster, seed = this.rnd(9), lift = 0 } = {}) {
		const { city, style } = this, { land } = city
		const quad = [[u0, v0], [u0, v1], [u1, v1], [u1, v0]].map(([u, v]) => city.place(style, u, v))
		let low = Infinity, high = -Infinity
		for (let k = 0; k < 4; k++) {
			const [x, z] = quad[k], [x2, z2] = quad[(k + 1) % 4], [x3, z3] = quad[(k + 2) % 4]
			for (const [px, pz] of [[x, z], [(x + x2) / 2, (z + z2) / 2], [mix(x, x3, 0.3), mix(z, z3, 0.3)]]) if (land.taken(px, pz)) return false
			const h = land.height(x, z)
			low = Math.min(low, h); high = Math.max(high, h)
		}
		if (high - low > STEEP[style]) return false
		const base = low - 2, ground = (low + high) / 2 + lift
		this.out.houses.push([...quad.flat(), base, ground + floors * FLOOR, roof, wall + Math.min(0.999, seed), floors, ground])
		return true
	}

	tree(u, v, size, kind) {
		const [x, z] = this.city.place(this.style, u, v), { land } = this.city
		if (land.taken(x, z)) return
		this.out.trees.push([x, land.height(x, z) - 0.3, z, size * (0.8 + 0.4 * this.rnd(this.out.trees.length + 20)), kind + this.rnd(this.out.trees.length + 50) * 0.99])
	}

	pine() { if (this.rnd(1) < 0.5) this.tree(this.lot.u, this.lot.v, 7, TREE.pine) }
}

/** Crooked rows of narrow houses with tiled roofs. Now and then, a square with its church. */
function oldTown(kind, i, j, seed) {
	const u = i * 66, v = j * 27
	if (kind < 0.06) return [{ k: 0, u: u + 30, v: v + 11, build(b) {
		const tall = 1 + b.level * 0.8
		const ok = b.block(u + 20, v + 5, u + 50, v + 18, 4 * tall, { roof: 4.5, wall: WALL.stone, seed: 0.3 })
		if (!ok) return b.pine()
		b.block(u + 12, v + 7, u + 20, v + 15, 8.5 * tall, { roof: -5, wall: WALL.stone, seed: 0.3 })
		b.block(u + 32, v + 1.5, u + 41, v + 21.5, 3 * tall, { roof: -3.5, wall: WALL.stone, seed: 0.3 })
		for (let n = 0; n < 6; n++) b.tree(u + 4 + (n % 2) * 54, v + 2 + (n >> 1) * 8, 6, TREE.street)
	} }]
	const at = (n) => u + n * 7.5 + (n % 8 ? (hash(i * 9 + n, j, seed + 21) - 0.5) * 2.6 : 0), lots = []
	for (let k = 0; k < 16; k++) {
		const n = k >> 1, back = k & 1, a = at(n), b = at(n + 1), v0 = v + back * 11, v1 = v0 + 11
		lots.push({ k, u: (a + b) / 2, v: v0 + 5.5, build(t) {
			const patio = t.rnd(2) < 0.3 ? 3.5 : 0, floors = 1 + Math.floor(t.rnd(3) * (2.1 + t.level * 5))
			t.block(a, v0 + (back ? patio : 0), b, v1 - (back ? 0 : patio), floors, { roof: t.rnd(4) < 0.82 ? 1.4 + t.rnd(5) * 1.2 : 0 }) || t.pine()
		} })
	}
	return lots
}

/** Straight streets, closed blocks around a courtyard, parks and a few towers. */
function grid(kind, i, j) {
	const u = i * 76, v = j * 60, W = 64, D = 48, T = 14
	if (kind < 0.1) return [{ k: 0, u: u + W / 2, v: v + D / 2, build(b) {
		for (let n = 0; n < 40; n++) b.tree(u + 3 + b.rnd(n + 100) * 58, v + 3 + b.rnd(n + 160) * 42, 7, n % 9 ? TREE.street : TREE.cypress)
	} }]
	if (kind < 0.24) return [{ k: 0, u: u + W / 2, v: v + D / 2, build(b) {
		const floors = Math.round(5 + b.rnd(2) * 4 + b.level * 16)
		b.block(u + 21, v + 13, u + 43, v + 35, floors, { wall: WALL.block }) || b.pine()
		b.block(u + 28, v + 20, u + 36, v + 28, floors + 1.2, { wall: WALL.block })
		for (let n = 0; n < 14; n++) b.tree(u + 4 + (n % 7) * 9.3, v + (n < 7 ? 3 : 45), 6, TREE.street)
	} }]
	const lots = []
	for (let k = 0; k < 10; k++) {
		const side = k < 8 ? k >> 2 : 2 + (k - 8), n = k & 3
		const [u0, v0, u1, v1] = side < 2 ? [u + n * 16, v + side * (D - T), u + n * 16 + 16, v + side * (D - T) + T] : [u + (side - 2) * (W - T), v + T, u + (side - 2) * (W - T) + T, v + D - T]
		lots.push({ k, u: (u0 + u1) / 2, v: (v0 + v1) / 2, build(b) {
			const floors = 2 + Math.floor(b.rnd(2) * 3.4 + b.level * (3 + b.rnd(3) * 7))
			if (!b.block(u0, v0, u1, v1, floors, { wall: b.rnd(4) < 0.75 ? WALL.block : WALL.plaster })) return b.pine()
			const mu = (u0 + u1) / 2, mv = (v0 + v1) / 2
			if (b.rnd(5) < 0.7) b.block(mu - 2.5, mv - 2, mu + 2.5, mv + 2, floors + 0.8, { wall: WALL.block })
			if (side < 2) b.tree(mu, side ? v1 + 3.2 : v0 - 3.2, 4.6, TREE.street)
			else b.tree(mu + (side === 2 ? 14 : -14), mv, 5.5, TREE.street)
		} })
	}
	return lots
}

/** Rows of peach trees in blossom, with a farmhouse every few plots. */
function orchard(_, i, j, seed) {
	const pi = Math.floor(i / 14), pj = Math.floor(j / 12), ci = i - pi * 14, cj = j - pj * 12, u = i * 8, v = j * 7
	const farm = hash(pi, pj, seed + 31) < 0.3
	if (farm && ci > 4 && ci < 9 && cj > 3 && cj < 8) {
		if (ci !== 6 || cj !== 5) return []
		return [{ k: 0, u, v, build(b) {
			if (!b.block(u - 8, v - 4, u + 8, v + 5, 2, { roof: 2.4 })) return b.pine()
			b.block(u + 8, v - 3, u + 15, v + 5, 1, { roof: 1.6 })
			b.tree(u - 12, v, 9, TREE.cypress); b.tree(u - 12, v + 6, 8, TREE.cypress)
		} }]
	}
	if (ci === 0 || cj === 0) return []
	return [{ k: 0, u, v, build(b) { b.tree(u, v, 3.7 + b.level * 2.4, TREE.blossom) } }]
}

/** Courtyard houses packed on the hillside, like the Andalusi town above the river. */
function medina(kind, i, j) {
	const u = i * 15.5, v = j * 15.5, s = 13.2
	if (kind < 0.02) return [{ k: 0, u: u + 6, v: v + 6, build(b) {
		b.block(u + 3, v + 3, u + 10, v + 10, 6 + b.level * 5, { wall: WALL.adobe }) && b.block(u + 4.7, v + 4.7, u + 8.3, v + 8.3, 7.4 + b.level * 5, { wall: WALL.adobe, roof: -2 })
	} }]
	return [{ k: 0, u: u + s / 2, v: v + s / 2, build(b) {
		const seed = b.rnd(9), floors = (n) => 1 + Math.floor(b.rnd(n) * (1.7 + b.level * 4)), o = { wall: WALL.adobe, seed }
		if (!b.block(u, v, u + s, v + 4.6, floors(2), { ...o, roof: b.rnd(7) < 0.2 ? 1.2 : 0 })) return b.pine()
		b.block(u, v + s - 4.2, u + s, v + s, floors(3), o)
		b.block(u, v + 4.6, u + 4, v + s - 4.2, floors(4), o)
		if (b.rnd(5) < 0.6) b.block(u + s - 3.8, v + 4.6, u + s, v + s - 4.2, 1, o)
		if (b.rnd(6) < 0.35) b.tree(u + s / 2 + 1, v + s / 2, 4.5, TREE.cypress)
	} }]
}
