import { rng } from './load.js'

/** Everything that needs to know the ground: walking, collisions, light on people, finding a spot, routes. */
export function createPlace({ info, view }) {
	const g = info.grid, n = g.w * g.h, Y = view(Int16Array, g.y, n), L = view(Uint8Array, g.l, n), D = view(Uint8Array, g.d, n)
	const lands = info.land.map((l) => ({ ...l, Y: view(Int16Array, l.y, l.w * l.h) })), b = info.body, BL = view(Uint8Array, b.li, b.w * b.h * 8)
	const fuera = info.rooms.findIndex((r) => r.k === 'fuera')
	// The basins are sunk below the floor, so that you wade in them.
	for (const w of info.pools) for (let k = 0; k < n; k++) {
		const x = g.x + (k % g.w + 0.5) * g.r, z = g.z + ((k / g.w | 0) + 0.5) * g.r
		let inside = false
		for (let i = 0, j = w.p.length - 1; i < w.p.length; j = i++) { const [ax, az] = w.p[j], [cx, cz] = w.p[i]; if (cz > z !== az > z && x < (ax - cx) * (z - cz) / (az - cz) + cx) inside = !inside }
		if (inside) Y[k] = (w.y - w.deep) * 200
	}
	const col = (x) => Math.floor((x - g.x) / g.r), row = (z) => Math.floor((z - g.z) / g.r)
	const cell = (x, z) => { const i = col(x), j = row(z); return i < 0 || j < 0 || i >= g.w || j >= g.h ? -1 : j * g.w + i }

	function landHeight(x, z) {
		// The same triangles that are drawn, so that feet neither float nor sink.
		const l = lands.find((q) => x > q.x && z > q.z && x < q.x + (q.w - 1) * q.r && z < q.z + (q.h - 1) * q.r) ?? lands.at(-1)
		const u = Math.min(l.w - 1.001, Math.max(0, (x - l.x) / l.r)), v = Math.min(l.h - 1.001, Math.max(0, (z - l.z) / l.r)), i = u | 0, j = v | 0, f = u - i, k = v - j, o = j * l.w + i, a = l.Y[o], c = l.Y[o + l.w + 1]
		return (k > f ? a + (l.Y[o + l.w] - a) * k + (c - l.Y[o + l.w]) * f : a + (l.Y[o + 1] - a) * f + (c - l.Y[o + 1]) * k) / 100
	}
	// The floors and stairs of the castle: corners, and a height at the end. From a height y, only what is not overhead counts.
	function deck(x, z, y = 1e9) {
		if (Math.hypot(x - info.castle[0], z - info.castle[1]) > 75) return -1e9
		let top = -1e9
		for (const d of info.decks) {
			const n = (d.length - 1) / 2, h = d[n * 2]
			if (h <= top || h > y + 2) continue
			let inside = false
			for (let i = 0, j = n - 1; i < n; j = i++) { const ax = d[j * 2], az = d[j * 2 + 1], cx = d[i * 2], cz = d[i * 2 + 1]; if (cz > z !== az > z && x < (ax - cx) * (z - cz) / (az - cz) + cx) inside = !inside }
			if (inside) top = h
		}
		return top
	}
	// Invented houses that are open: each adds a room and a yard to the list of rooms.
	const within = (p, x, z) => { let yes = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [ax, az] = p[j], [cx, cz] = p[i]; if (cz > z !== az > z && x < (ax - cx) * (z - cz) / (az - cz) + cx) yes = !yes } return yes }
	const reach = (p, x, z) => { let d = 1e9; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [ax, az] = p[j], ux = p[i][0] - ax, uz = p[i][1] - az, t = Math.max(0, Math.min(1, ((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz))); d = Math.min(d, Math.hypot(x - ax - ux * t, z - az - uz * t)) } return d }
	const homes = (info.homes ?? []).map((h, i) => {
		const x = h.p.reduce((s, p) => s + p[0], 0) / h.p.length, z = h.p.reduce((s, p) => s + p[1], 0) / h.p.length, id = info.rooms.length, name = `v${i + 1}`
		info.rooms.push({ h: name, k: 'hogar', x, z, c: h.c }, { h: name, k: 'patio', x, z, c: 99 })
		return { ...h, x, z, r: Math.max(...h.p.map((p) => Math.hypot(p[0] - x, p[1] - z))), id, name }
	})
	// The two arches between the yard and the rooms stand in the middle of its first and third sides.
	for (const h of homes) h.gaps = [0, 2].map((i) => { const c = [...h.yard, h.yard[0]].reverse(), a = c[i], b = c[i + 1]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] })
	// The rooms of the castle. In the tower one stands over another, so they need a height to tell them apart.
	const halls = (info.halls ?? []).map((h) => {
		const x = h.p.reduce((s, p) => s + p[0], 0) / h.p.length, z = h.p.reduce((s, p) => s + p[1], 0) / h.p.length, id = info.rooms.length
		info.rooms.push({ h: 'castillo', k: h.k, x, z, c: h.c })
		return { ...h, x, z, r: Math.max(...h.p.map((p) => Math.hypot(p[0] - x, p[1] - z))), id }
	})
	const hall = (x, z, y) => halls.find((h) => Math.hypot(x - h.x, z - h.z) < h.r && (y === undefined || (y > h.y - 0.75 && y < (h.c === 99 ? h.y + 6 : h.c))) && within(h.p, x, z))
	const home = (x, z) => homes.find((h) => Math.hypot(x - h.x, z - h.z) < h.r && within(h.p, x, z))
	const stepAt = (x, z) => { let top = -1e9; for (const h of homes) if (Math.hypot(x - h.door[0], z - h.door[1]) < 5) for (const s of info.steps) if (within([[s[0], s[1]], [s[2], s[3]], [s[4], s[5]], [s[6], s[7]]], x, z)) top = Math.max(top, s[8]); return top }
	const height = (x, z, y) => { const c = cell(x, z); if (c >= 0) return Y[c] / 200; const h = home(x, z); return h ? h.y : Math.max(landHeight(x, z), deck(x, z, y), stepAt(x, z)) }
	const room = (x, z, y) => { const c = cell(x, z); if (c >= 0) return L[c] === 255 ? fuera : L[c]; const h = home(x, z); return h ? h.id + (within(h.yard, x, z) ? 1 : 0) : hall(x, z, y)?.id ?? fuera }
	/** The ceiling over a point, for the camera. There is none over a stair, and 99 stands for open sky. */
	const ceiling = (x, z, y) => { const h = halls.length && hall(x, z, y); const c = h ? (h.hole && within(h.hole, x, z) ? 99 : h.c) : info.rooms[room(x, z, y)].c; return c === 99 ? 1e9 : c }
	const clear = (x, z) => { const c = cell(x, z); return c < 0 ? 2.5 : D[c] / 100 }

	// Invented houses, towers and curtain walls are polygons, bucketed by 12 m.
	const buckets = new Map(), S = 12
	for (const p of [...info.solids, ...(info.high ?? []).map((h) => Object.assign(h.p, { lo: h.lo, hi: h.hi }))]) {
		const xs = p.map((q) => q[0]), zs = p.map((q) => q[1])
		for (let i = Math.floor((Math.min(...xs) - 1) / S); i <= Math.floor((Math.max(...xs) + 1) / S); i++) for (let j = Math.floor((Math.min(...zs) - 1) / S); j <= Math.floor((Math.max(...zs) + 1) / S); j++) { const k = i + ',' + j; buckets.has(k) ? buckets.get(k).push(p) : buckets.set(k, [p]) }
	}
	/** Whether a point is inside a wall, a house or a tower. */
	const passes = (p, y) => p.lo !== undefined && (y === undefined || y < p.lo || y >= p.hi)
	function solid(x, z, r = 0.12, y) {
		if (clear(x, z) < r) return true
		for (const p of buckets.get(Math.floor(x / S) + ',' + Math.floor(z / S)) ?? []) {
			if (passes(p, y)) continue
			let inside = false
			for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [ax, az] = p[j], [cx, cz] = p[i]; if (cz > z !== az > z && x < (ax - cx) * (z - cz) / (az - cz) + cx) inside = !inside }
			if (inside) return true
		}
		return false
	}
	const posts = [] // furniture that stops you: x, z, radius, and who it is when it is someone
	let sorted = -1, postsAt = new Map()
	/** The posts around a point. They are sorted into squares of 4 m again whenever some were added. */
	function around(x, z) {
		if (sorted !== posts.length) {
			sorted = posts.length; postsAt = new Map()
			for (const p of posts) for (let i = Math.floor((p[0] - p[2] - 0.6) / 4); i <= Math.floor((p[0] + p[2] + 0.6) / 4); i++) for (let j = Math.floor((p[1] - p[2] - 0.6) / 4); j <= Math.floor((p[1] + p[2] + 0.6) / 4); j++) { const k = i * 1e4 + j; postsAt.has(k) ? postsAt.get(k).push(p) : postsAt.set(k, [p]) }
		}
		return postsAt.get(Math.floor(x / 4) * 1e4 + Math.floor(z / 4)) ?? []
	}

	/** Pushes a circle out of walls and furniture. Returns the corrected point. People, the fourth number of a post, only count for others: crowd.js moves the boy and them apart. */
	function push(x, z, r, y, alone) {
		for (let pass = 0; pass < 3; pass++) {
			const d = clear(x, z)
			if (d < r) {
				const e = 0.12, gx = clear(x + e, z) - clear(x - e, z), gz = clear(x, z + e) - clear(x, z - e), l = Math.hypot(gx, gz)
				if (l > 1e-4) { x += gx / l * (r - d); z += gz / l * (r - d) }
			}
			for (const p of buckets.get(Math.floor(x / S) + ',' + Math.floor(z / S)) ?? []) {
				if (passes(p, y)) continue
				let best = 1e9, bx = 0, bz = 0, inside = false
				for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
					const [ax, az] = p[j], [cx, cz] = p[i], ux = cx - ax, uz = cz - az, t = Math.max(0, Math.min(1, ((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz))), qx = ax + ux * t, qz = az + uz * t, dd = Math.hypot(x - qx, z - qz)
					if (dd < best) { best = dd; bx = qx; bz = qz }
					if (cz > z !== az > z && x < (ax - cx) * (z - cz) / (az - cz) + cx) inside = !inside
				}
				if (inside || best < r) { const s = inside ? -1 : 1, l = best || 1e-3; x = bx + (x - bx) / l * s * r; z = bz + (z - bz) / l * s * r }
			}
			for (const [px, pz, pr, who] of around(x, z)) { if (alone && who) continue; const dx = x - px, dz = z - pz, l = Math.hypot(dx, dz); if (l < pr + r && l > 1e-4) { x = px + dx / l * (pr + r); z = pz + dz / l * (pr + r) } }
		}
		return [x, z]
	}

	/** Baked light one metre above the floor: sky, three suns, lamps. Outside the dig it is open sky. */
	function light(x, z, out, at = 0, y) {
		const i = Math.floor((x - b.x0) / b.r), j = Math.floor((z - b.z0) / b.r)
		if (i < 0 || j < 0 || i >= b.w || j >= b.h) {
			const h = home(x, z)
			if (h) { const yard = within(h.yard, x, z); out[at] = yard ? 0.72 : 0.2; out[at + 1] = out[at + 2] = out[at + 3] = yard ? 0.4 : 0.14; out[at + 4] = yard ? 0.1 : 0.46; return out }
			const k = hall(x, z, y)?.l; if (k) { out[at] = k[0]; out[at + 1] = out[at + 2] = out[at + 3] = k[1]; out[at + 4] = k[2]; return out }
			out[at] = 0.9; out[at + 1] = out[at + 2] = out[at + 3] = 0.36; out[at + 4] = 0; return out }
		const o = (j * b.w + i) * 8
		for (let c = 0; c < 5; c++) out[at + c] = BL[o + c] / 255
		return out
	}
	b.x0 = g.x; b.z0 = g.z

	/** A point of a room about d metres from its walls, and the direction that faces away from them. */
	const cells = new Map()
	function spot(id, d, random = Math.random, avoid = [], near) {
		const inn = halls.find((h) => id === h.id), own = inn ?? homes.find((h) => id === h.id || id === h.id + 1)
		if (own) {
			const yard = id > own.id, gates = inn ? inn.doors : [own.door, ...own.gaps], free = (x, z) => (inn ? (within(inn.p, x, z) && !(inn.hole && within(inn.hole, x, z)) && !solid(x, z, 0, inn.y + 0.1) ? reach(inn.p, x, z) : -1) : yard ? (within(own.yard, x, z) ? reach(own.yard, x, z) : -1) : within(own.p, x, z) && !within(own.yard, x, z) ? Math.min(reach(own.p, x, z) - 0.42, reach(own.yard, x, z) - 0.34) : -1)
			let best = null, score = 1e9
			for (let t = 0; t < 420; t++) {
				const x = own.x + (random() * 2 - 1) * own.r, z = own.z + (random() * 2 - 1) * own.r, f = free(x, z)
				if (f < 0.1) continue
				let s = Math.abs(f - d) * 3 + random() * 0.12
				for (const q of avoid) { const w = q.r + d, l = Math.hypot(q.x - x, q.z - z); if (l < w) s += (w - l) * 4 }
				if (near) s += Math.max(0, Math.hypot(near[0] - x, near[1] - z) - near[2]) * 2
				for (const [ox, oz] of gates) { const l = Math.hypot(ox - x, oz - z); if (l < 1.1) s += (1.1 - l) * 5 }
				if (s < score) { score = s; best = { x, z } }
			}
			if (!best) return null
			const e = 0.1, gx = free(best.x + e, best.z) - free(best.x - e, best.z), gz = free(best.x, best.z + e) - free(best.x, best.z - e)
			return { ...best, y: own.y, face: Math.hypot(gx, gz) > 0.01 ? Math.atan2(gx, gz) : random() * 6.28, score }
		}
		if (!cells.has(id)) { const c = []; for (let k = 0; k < n; k++) if (L[k] === id) c.push(k); cells.set(id, c) }
		let best = null, score = 1e9
		const list = cells.get(id)
		if (!list.length) return null
		for (let t = 0; t < 420; t++) {
			const k = list[(random() * list.length) | 0], x = g.x + (k % g.w + 0.5) * g.r, z = g.z + ((k / g.w | 0) + 0.5) * g.r
			let s = Math.abs(D[k] / 100 - d) * 3 + random() * 0.12
			if (near) s += Math.max(0, Math.hypot(near[0] - x, near[1] - z) - near[2]) * 2
			for (const q of avoid) { const w = q.r + d, l = Math.hypot(q.x - x, q.z - z); if (l < w) s += (w - l) * 4 }
			for (const o of info.doors) { const l = Math.hypot(o[0] - x, o[1] - z); if (l < 0.95 && Math.abs(o[5] - Y[k] / 200) < 1.2) s += (0.95 - l) * 5 }
			if (s < score) { score = s; best = { x, z, k } }
		}
		const e = 0.25, gx = clear(best.x + e, best.z) - clear(best.x - e, best.z), gz = clear(best.x, best.z + e) - clear(best.x, best.z - e)
		return { x: best.x, z: best.z, y: Y[best.k] / 200, face: Math.hypot(gx, gz) > 0.02 ? Math.atan2(gx, gz) : random() * 6.28, score }
	}

	// House 3 climbs almost two metres right behind its street door, too steep for steps: there you scramble.
	const steep = info.doors.filter((o) => info.rooms[o[6]].h === 3 && info.rooms[o[7]].k === 'calle' || info.rooms[o[7]].h === 3 && info.rooms[o[6]].k === 'calle')
	const scramble = (x, z) => steep.some((o) => Math.hypot(o[0] - x, o[1] - z) < 0.9)
	/** A walking route over the grid of the quarter, away from walls. */
	function route(from, to) {
		const s = 3, W = Math.floor(g.w / s), H = Math.floor(g.h / s), id = ([x, z]) => Math.floor(row(z) / s) * W + Math.floor(col(x) / s), a = id(from), z = id(to)
		const cost = new Float64Array(W * H).fill(1e9), prev = new Int32Array(W * H).fill(-1), heap = [[0, a]], full = new Set()
		for (const [px, pz, pr] of posts) for (let i = Math.floor(col(px - pr - 0.24) / s); i <= Math.floor(col(px + pr + 0.24) / s); i++) for (let j = Math.floor(row(pz - pr - 0.24) / s); j <= Math.floor(row(pz + pr + 0.24) / s); j++) if (Math.hypot(g.x + (i * s + 1.5) * g.r - px, g.z + (j * s + 1.5) * g.r - pz) < pr + 0.24) full.add(j * W + i)
		cost[a] = 0
		// Each square of the route stands for its roomiest cell, or a narrow doorway would be missed.
		const at = (c) => { const o = (c / W | 0) * s * g.w + (c % W) * s; let b = o + g.w + 1; for (let v = 0; v < 3; v++) for (let u = 0; u < 3; u++) { const k = o + v * g.w + u; if (D[k] > D[b]) b = k } return b }
		while (heap.length) {
			const [d, c] = heap[0], e_ = heap.pop()
			if (heap.length) { let i = 0; for (;;) { let k = 2 * i + 1; if (k >= heap.length) break; if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k++; if (heap[k][0] >= e_[0]) break; heap[i] = heap[k]; i = k } heap[i] = e_ }
			if (c === z) break
			if (d > cost[c]) continue
			for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
				if (!di && !dj) continue
				const i = c % W + di, j = (c / W | 0) + dj
				if (i < 1 || j < 1 || i >= W - 1 || j >= H - 1) continue
				const e = j * W + i, k = at(e), k0 = at(c)
				if (D[k] < 21 || L[k] === 255 || Y[k] - Y[k0] > (scramble(g.x + (k % g.w) * g.r, g.z + (k / g.w | 0) * g.r) ? 400 : 190) || Y[k0] - Y[k] > 240) continue
				const w = Math.hypot(di, dj) * (1 + (full.has(e) ? 60 : 0) + 45 / D[k] + (info.rooms[L[k]].k === 'fuera' ? 3 : 0) + (Y[k0] - Y[k] > 120 ? 40 : 0)) + d
				if (w < cost[e]) { cost[e] = w; prev[e] = c; let i = heap.push(0) - 1; while (i && heap[(i - 1) >> 1][0] > w) { heap[i] = heap[(i - 1) >> 1]; i = (i - 1) >> 1 } heap[i] = [w, e] }
			}
		}
		if (prev[z] < 0) return null
		let path = []
		for (let c = z; c >= 0; c = prev[c]) { const k = at(c); path.push([g.x + (k % g.w + 0.5) * g.r, g.z + ((k / g.w | 0) + 0.5) * g.r]) }
		path.reverse()
		for (let k = 0; k < 14; k++) path = path.map((p, i) => { if (!i || i === path.length - 1) return p; const n = [p[0] / 2 + (path[i - 1][0] + path[i + 1][0]) / 4, p[1] / 2 + (path[i - 1][1] + path[i + 1][1]) / 4]; return clear(...n) < Math.min(0.3, clear(...p)) ? p : n })
		return path
	}
	const find = (h, k) => info.rooms.map((r, i) => i).filter((i) => (h == null || info.rooms[i].h === h) && info.rooms[i].k === k)
	/** Whether a wall of the quarter, or a house, stands between two points at the height of a face. */
	function sees(ax, az, bx, bz) { const l = Math.hypot(bx - ax, bz - az); for (let s = 0.3; s < l - 0.3; s += 0.15) if (solid(ax + (bx - ax) * s / l, az + (bz - az) * s / l, 0.03)) return false; return true }
	/** Whether a rock there could be in the way of someone on a path. */
	const near = (x, z) => info.trail.some((p) => Math.hypot(p[0] - x, p[1] - z) < 14) || Math.hypot(info.castle[0] + 12 - x, info.castle[1] + 14 - z) < 62
	const trodden = (x, z) => info.trail.some((p) => Math.abs(p[0] - x) < 1.3 && Math.abs(p[1] - z) < 1.3)
	/** Whether houses stand around: there the ground is trodden bare. */
	const lived = (x, z) => Math.hypot(x - info.castle[0], z - info.castle[1]) > 72 && [[-1, 0], [1, 0], [0, -1], [0, 1]].filter(([i, j]) => [1.2, 2.4, 3.6, 5.2, 7].some((l) => solid(x + i * l, z + j * l))).length > 1
	return { near, trodden, lived, homes, halls, ceiling, within, sees, scramble, info, height, room, clear, solid, push, light, spot, route, find, posts, landHeight, fuera, random: rng(1243) }
}
