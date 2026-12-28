import { U } from './light.js'
import voces from './voces.json'

// Undyed wool and linen, madder, weld, indigo and walnut.
const CLOTH = [[.62, .55, .43], [.72, .67, .57], [.44, .34, .24], [.38, .12, .07], [.55, .38, .13], [.10, .16, .25], [.24, .27, .15], [.30, .22, .16], [.66, .58, .40], [.46, .24, .13], [.18, .24, .28]]
const SKIN = [[1, .97, .92], [.92, .84, .76], [.82, .72, .62], [.96, .9, .82], [.74, .62, .52]]
const COATS = { asno: [[.105, .088, .074], [.34, .30, .25]], cabra: [[.09, .06, .045], [.42, .30, .19]], gallina: [[.34, .13, .04], [.10, .05, .025]] }

// Neighbours with a name always dress the same.
const DRESS = { yusuf: [6, 4, 0], ibrahim: [2, 9, 0], hasan: [5, 3, 0], musa: [8, 10, 2], gaspar: [1, 7, 0], maryam: [3, 1, 0], fatima: [10, 4, 0], zaynab: [4, 5, 1], abuela: [7, 8, 0] }
// Who you can talk to when you come across someone at one of these tasks.
const TRADE = { hila: 'maryam', cocina: 'abuela', amasa: 'abuela', esparto: 'musa', sentado: 'musa', vende: 'ibrahim', cantaro: 'zaynab', barre: 'fatima', charla: 'fatima', golpea: 'yusuf', anciano: 'musa' }

/** Fills the quarter with furniture, people and animals, room by room. Returns what makes a sound. */
export function createLife(place, people, props, { info }) {
	const { corros } = voces
	const q = place.random, taken = new Map(), sounds = [], groups = [], pots = [], pick = (l) => l[(q() * l.length) | 0], sin = Math.sin, cos = Math.cos
	const used = (id) => taken.get(id) ?? taken.set(id, []).get(id)
	/** A free spot of a room, d metres from its walls, that keeps r metres clear. */
	function at(id, d, r = 0.35, near) {
		if (typeof id === 'object') return outside(id, d, r)
		const s = place.spot(id, d, q, used(id), near)
		if (!s || s.score > 0.7) return null
		used(id).push({ x: s.x, z: s.z, r })
		return s
	}
	// Open ground: along the paths and inside the castle walls. A zone is { x, z, r, clear } and people in it look to its middle.
	const busy = [], lane = []
	function outside(zone, d, r) {
		const steep = r > 0.8 ? 0.32 : 0.45
		for (let t = 0; t < 90; t++) {
			const a = q() * 6.28, l = Math.sqrt(q()) * zone.r, x = zone.x + cos(a) * l, z = zone.z + sin(a) * l
			if (place.room(x, z) !== place.fuera || busy.some((b) => Math.hypot(b[0] - x, b[1] - z) < b[2] + r) || lane.some((p) => Math.hypot(p[0] - x, p[1] - z) < 0.75 + r * 0.6)) continue
			const y = place.height(x, z), e = 0.6
			if (Math.hypot(place.height(x + e, z) - place.height(x - e, z), place.height(x, z + e) - place.height(x, z - e)) > steep * 2 * e) continue
			let free = true
			for (let k = 0; k < 8 && free; k++) if (place.solid(x + sin(k * 0.785) * (r + 0.15), z + cos(k * 0.785) * (r + 0.15), 0.05)) free = false
			if (!free) continue
			busy.push([x, z, r]); return { x, z, y, face: Math.atan2((zone.fx ?? zone.x) - x, (zone.fz ?? zone.z) - z), score: 0 }
		}
		return null
	}
	/** Whether someone may stand there, for the second of a pair. */
	const fits = (id, x, z, y) => !place.solid(x, z, 0.3, y + 0.1) && Math.abs(place.height(x, z, y) - y) < 0.35 && (typeof id === 'object' || place.room(x, z, y) === id)
	const along = (pts, gap = 0.6) => pts.flatMap((p, i) => { if (!i) return [p]; const a = pts[i - 1], n = Math.max(1, Math.ceil(Math.hypot(p[0] - a[0], p[1] - a[1]) / gap)); return Array.from({ length: n }, (_, k) => [a[0] + (p[0] - a[0]) * (k + 1) / n, a[1] + (p[1] - a[1]) * (k + 1) / n]) })
	for (const w of info.pools) { const p = w.p.slice(1), x = p.reduce((s, v) => s + v[0], 0) / p.length, z = p.reduce((s, v) => s + v[1], 0) / p.length; used(place.room(x, z)).push({ x, z, r: Math.max(...p.map((v) => Math.hypot(v[0] - x, v[1] - z))) }) }
	const ahead = (s, d) => [s.x + sin(s.face) * d, s.z + cos(s.face) * d]
	function prop(kind, id, d, r, o = {}) { const s = at(id, d, r, o.near); if (s) props.put(kind, s.x, s.y, s.z, s.face + (o.turn ?? 0), o); return s }
	function who(act, x, y, z, yaw, o = {}) {
		const animal = COATS[act.split('_')[0]], shade = 0.8 + q() * 0.4, c = [pick(CLOTH), pick(CLOTH)], child = act === 'corre' || act === 'juega'
		if (!animal && !child) o.name ??= TRADE[act]
		const own = DRESS[o.name]
		const w = people.add({ act, x, y, z, yaw, size: (animal ? 0.92 : 0.95) + q() * 0.1, phase: q(), rate: 0.88 + q() * 0.24,
			tone: animal ? animal[act.startsWith('cabra') && q() < 0.4 ? 1 : 0].map((v) => v * shade) : pick(SKIN), dressA: animal ? [...animal[1], 0] : own ? [...CLOTH[own[0]], own[2]] : [...c[0], pick(child ? [0] : [0, 0, 1, 2])],
			dressB: own ? [...CLOTH[own[1]], o.name === 'musa' ? 3 : 0] : [...(c[1] === c[0] ? CLOTH[1] : c[1]), act === 'esparto' || act === 'anciano' ? 3 : act === 'habla' || act === 'reza' || act === 'anda' ? pick([0, 0, 2]) : 0], ...o })
		if (!o.path && !(ways_()?.some((p) => Math.hypot(p[0] - x, p[1] - z) < 0.45))) place.posts.push([x, z, act.startsWith('asno') ? 0.42 : animal ? 0.12 : 0.26, w])
		return w
	}
	let ways_ = () => null
	const sound = (id, x, y, z, reach) => sounds.push({ id, x, y, z, reach })

	function hearth(id) {
		const s = at(id, 0.55, 0.75)
		if (!s) return
		const { x, y, z } = s
		props.put('hogar', x, y, z, s.face, { solid: 0.24 }); props.put('leña', x, y, z, s.face); props.put('brasas', x, y, z); props.put('marmita', x, y + 0.13, z, q() * 6)
		props.flame(x, y + 0.03, z, 0.34, 5); sound('fuego', x, y, z, 6)
		const [px, pz] = ahead(s, 0.52)
		const wall = [x - sin(s.face) * 0.42, z - cos(s.face) * 0.42]; props.put('estante', wall[0], y + 1.25, wall[1], s.face); for (let k = 0; k < 7; k++) { const r = -0.38 + (k % 4) * 0.25; props.put(['jarrita', 'ataifor', 'candil'][k % 3], wall[0] + cos(s.face) * r, y + 1.27 + (k > 3 ? 0.42 : 0), wall[1] - sin(s.face) * r, q() * 6, { size: 0.9 }) }
		props.put('ajos', wall[0] + cos(s.face) * 0.72, y + 1.9, wall[1] - sin(s.face) * 0.72, s.face); props.put('higos', wall[0] - cos(s.face) * 0.72, y + 1.9, wall[1] + sin(s.face) * 0.72, s.face)
		if (place.clear(px, pz) > 0.3 && !place.solid(px, pz, 0.12, y + 0.1)) { who('cocina', px, y, pz, s.face + Math.PI); used(id).push({ x: px, z: pz, r: 0.4 }) }
	}
	function mill(id) {
		const s = at(id, 0.75, 0.7)
		if (!s) return
		const [mx, mz] = ahead(s, 0.47)
		props.put('estera', ...[(s.x + mx) / 2, s.y, (s.z + mz) / 2], s.face, { size: 0.75 }); props.put('molino', mx, s.y + 0.01, mz, s.face)
		who('muele', s.x, s.y + 0.015, s.z, s.face); prop('saco', id, 0.3, 0.3); sound('molino', s.x, s.y, s.z, 7)
	}
	function loom(id) {
		const s = at(id, 0.32, 0.8)
		if (!s) return
		props.put('telar', s.x, s.y, s.z, s.face, { solid: 0.3 }); props.put('urdimbre', s.x, s.y, s.z, s.face)
		const p = at(id, 0.8, 0.4)
		if (p) { props.put('estera', p.x, p.y, p.z, p.face, { size: 0.7 }); who('hila', p.x, p.y + 0.015, p.z, p.face); prop('cesto', id, 0.3, 0.25) }
	}
	function grass(id, near) {
		const s = at(id, 0.45, 0.6, near)
		if (!s) return
		props.put('estera', s.x, s.y, s.z, s.face + Math.PI / 2, { size: 0.75 }); who('esparto', s.x, s.y + 0.015, s.z, s.face)
		const [x, z] = [s.x + cos(s.face) * 0.55, s.z - sin(s.face) * 0.55]
		if (place.clear(x, z) > 0.15) props.put('manojo', x, place.height(x, z), z, s.face)
	}
	/** Two neighbours face to face. topic is one of the conversations in voces.json. */
	function corro(topic, id, near) {
		const names = corros[topic].con, poses = names.map((n) => ({ maryam: 'charla', fatima: 'charla', zaynab: 'charla', abuela: 'charla', musa: 'sentado' })[n] ?? 'habla')
		for (let k = 0; k < 6; k++) {
			const s = at(id, 0.5 + k * 0.08, 0.6, near)
			if (!s) continue
			for (const g of [1, -1]) {
				const x = s.x + cos(s.face) * 0.95 * g, z = s.z - sin(s.face) * 0.95 * g
				if (place.clear(x, z) < 0.28 || !fits(id, x, z, s.y)) continue
				const a = who(poses[0], s.x, s.y, s.z, Math.atan2(x - s.x, z - s.z) - 0.2 * g, { name: names[0] }), b = who(poses[1], x, place.height(x, z, s.y), z, Math.atan2(s.x - x, s.z - z) + 0.2 * g, { name: names[1] })
				groups.push({ topic, who: { [names[0]]: a, [names[1]]: b }, x: (s.x + x) / 2, z: (s.z + z) / 2, y: s.y }); used(id).push({ x, z, r: 1 })
				return true
			}
		}
		return false
	}
	/** A stall against a wall, with its awning, its goods and whoever sells them. */
	function stall(id, near, goods) {
		const s = at(id, 0.95, 0.95, near)
		if (!s || s.score > 0.62) return
		const right = [cos(s.face), -sin(s.face)], put = (kind, r, f, y, o) => props.put(kind, s.x + right[0] * r + sin(s.face) * f, s.y + y, s.z + right[1] * r + cos(s.face) * f, s.face + (o?.turn ?? 0), o)
		for (const [r, f] of [[-0.6, 0], [0.6, 0]]) if (place.clear(s.x + right[0] * r, s.z + right[1] * r) < 0.4) return
		const shade = q(); put('puesto', 0, 0, 0, { shade }); put('dosel', 0, 0, 0, { shade }); for (const r of [-0.55, 0, 0.55]) place.posts.push([s.x + right[0] * r, s.z + right[1] * r, 0.4])
		if (goods === 'fruta') { for (const [r, sh] of [[-0.55, 0.2], [-0.05, 0.55], [0.45, 0.9]]) { put('cesto', r, 0.05, 0.76, { size: 0.9 }); put('fruta', r, 0.05, 0.76 + 0.02, { size: 0.9, shade: sh }) } put('higos', -0.75, 0.3, 1.98); put('higos', 0.75, 0.3, 1.98); put('ajos', 0.35, 0.3, 1.98) }
		if (goods === 'barro') { for (let k = 0; k < 9; k++) put(['jarrita', 'ataifor', 'candil', 'cantaro', 'jarrita'][k % 5], -0.7 + (k % 5) * 0.34, k > 4 ? 0.2 : -0.12, 0.76, { turn: q() * 6, variant: k % 2 }); put('tinaja', 1.15, 0, 0, { size: 0.7 }); put('alcadafe', -1.15, 0.05, 0) }
		if (goods === 'telas') { put('telas', -0.45, 0, 0.76); put('telas', 0.35, 0, 0.76); put('telas', 0, 0.1, 0.76, { size: 0.8 }) }
		if (goods === 'especias') for (let k = 0; k < 6; k++) { const r = -0.62 + (k % 3) * 0.6, f = k > 2 ? 0.2 : -0.17; put('cesto', r, f, 0.76, { size: 0.68 }); put('especias', r, f, 0.76 - 0.02, { size: 0.8, shade: k / 6 }) }
		if (goods === 'pan') { put('pan', -0.45, 0, 0.76); put('pan', 0.1, 0.1, 0.76); put('cesto', 0.6, 0, 0.76); put('pan', 0.6, 0, 1.0, { size: 0.7 }) }
		const back = [s.x - sin(s.face) * 0.62, s.z - cos(s.face) * 0.62]
		who('vende', back[0], s.y, back[1], s.face, { name: goods === 'pan' || goods === 'fruta' ? 'gaspar' : 'ibrahim' })
		return s
	}
	/** Hangs something from one wall of a street to the other. Returns whether the street is narrow enough. */
	function across(x, z, kinds, up, most = 3.4) {
		for (let a = q() * 3, k = 0; k < 12; k++, a += Math.PI / 12) {
			const run = (g) => { let d = 0; while (d < most && !place.solid(x + sin(a) * d * g, z + cos(a) * d * g, 0.02)) d += 0.06; return d }, f = run(1), b = run(-1), w = f + b
			if (w > most || w < 1.3) continue
			const mx = x + sin(a) * (f - b) / 2, mz = z + cos(a) * (f - b) / 2, r = info.rooms[place.room(mx, mz)]
			if (r.k !== 'calle' && r.k !== 'patio' && r.k !== 'fuera') continue
			for (const [kind, natural] of kinds) props.put(kind, mx, place.height(mx, mz) + up, mz, a - Math.PI / 2, { wide: (w + 0.1) / natural, shade: q() })
			return true
		}
	}
	function chat(id, near, act = 'habla') {
		const s = at(id, 0.55, 0.8, near)
		if (!s) return
		const x = s.x + cos(s.face) * 0.95, z = s.z - sin(s.face) * 0.95
		if (place.clear(x, z) < 0.3 || !fits(id, x, z, s.y) || (id === street && lanes.some((l) => Math.hypot(l[0] - x, l[1] - z) < 0.5))) return
		who(act, s.x, s.y, s.z, Math.atan2(x - s.x, z - s.z) - 0.25); who(act, x, place.height(x, z, s.y), z, Math.atan2(s.x - x, s.z - z) + 0.25)
	}
	function dough(id) { const s = at(id, 0.7, 0.7); if (!s) return; who('amasa', s.x, s.y, s.z, s.face); const [x, z] = ahead(s, 0.47); props.put('tabla', x, s.y, z, s.face); props.put('masa', x, s.y + 0.03, z, s.face) }
	/** A potted herb: basil, mint or myrtle. */
	function pot(id, d, near) { const s = at(id, d, 0.18, near); if (!s) return; const size = 0.8 + q() * 0.6; props.put('maceta', s.x, s.y, s.z, q() * 6, { size }); pots.push(s.x, s.y + 0.17 * size, s.z, 0.42 * size, 0, q()) }
	const hens = (id, n) => { for (let i = 0; i < n; i++) { const s = at(id, 0.6 + q(), 0.35); if (s) { who('gallina', s.x, s.y, s.z, q() * 6.3); if (!i) sound('gallinas', s.x, s.y, s.z, 12) } } }

	const FILL = {
		cocina(id, i) { hearth(id); if (i === 1 || i === 7) corro('cocina', id); else dough(id); prop('tinaja', id, 0.38, 0.38, { solid: 0.3 }); prop('tinaja', id, 0.34, 0.33, { solid: 0.26, size: 0.8 }); if (i % 2) mill(id); prop('alcadafe', id, 0.35, 0.33); prop('cantaro', id, 0.2, 0.18); prop('cesto', id, 0.28, 0.25); prop('jarrita', id, 0.14, 0.12); prop('leña', id, 0.25, 0.25) },
		salon(id, i) {
			for (let k = 0; k < 2; k++) { const s = prop('alfombra', id, 0.72, 0.85, { shade: q() }); if (s) for (const o of [-0.36, 0.36]) { const x = s.x + cos(s.face) * o - sin(s.face) * 0.3, z = s.z - sin(s.face) * o - cos(s.face) * 0.3; if (place.clear(x, z) > 0.12) props.put('cojin', x, s.y + 0.02, z, s.face) } }
			const t = prop('mesa', id, 1.0, 0.5, { solid: 0.34 })
			if (t) { props.put('ataifor', t.x, t.y + 0.265, t.z, 0); props.put('jarrita', t.x + 0.2, t.y + 0.265, t.z + 0.05, 1); props.put('pan', t.x - 0.12, t.y + 0.265, t.z - 0.14, 2, { size: 0.6 }) }
			prop('arca', id, 0.3, 0.6, { solid: 0.34 })
			if (i % 3 === 0) { const s = at(id, 0.95, 0.6); if (s) { props.put('estera', s.x, s.y, s.z, 1.8, { size: 0.9 }); who('reza', s.x, s.y + 0.015, s.z, Math.PI - 1.8) } } // towards Mecca, 103° from north
			else { const s = at(id, 0.7, 0.5); if (s) { props.put('cojin', s.x, s.y, s.z, s.face); who('hila', s.x, s.y + 0.1, s.z, s.face) } }
			if (i % 3 === 1) chat(id)
		},
		alcoba(id) { const s = prop('colchon', id, 0.5, 0.75, { size: 0.95 }); if (s) props.put('cojin', s.x - sin(s.face) * 0.5, s.y + 0.14, s.z - cos(s.face) * 0.5, s.face, { size: 0.7 }); prop('arca', id, 0.28, 0.55, { solid: 0.3, size: 0.85 }) },
		patio(id, i) {
			if (i % 3 === 1) { const s = at(id, 0.8, 0.6); if (s) { who('golpea', s.x, s.y, s.z, s.face); const [x, z] = ahead(s, 0.46); props.put('piedra', x, s.y, z, 0); props.put('manojo', x, s.y + 0.16, z, s.face, { size: 0.5 }); sound('molino', s.x, s.y, s.z, 5) } }
			prop('cantaro', id, 0.2, 0.2); prop('cantaro', id, 0.2, 0.2); prop('tinaja', id, 0.38, 0.4, { size: 0.85, solid: 0.27 })
			for (let k = 0; k < 3; k++) pot(id, 0.22)
			prop('poyete', id, 0.24, 0.7, { solid: 0.3 }); prop('leñera', id, 0.32, 0.5, { solid: 0.3 }); prop('soga', id, 0.25, 0.2)
			{ const l = at(id, 0.4, 0.2); if (l && i % 2) props.put('escalera', l.x, l.y, l.z, l.face, { tilt: -0.13 }) }
			{ const r = info.rooms[id]; if (i % 3 !== 2) across(r.x + q() - 0.5, r.z + q() - 0.5, [['cuerda', 3], ['colada', 3]], 2.35, 6) }
			if (i === 2) corro('boda', id); if (i === 6) corro('molino', id); if (i === 11) corro('agua', id)
			const s = at(id, 0.9, 0.6)
			if (s) { if (i % 3 === 0) { who('barre', s.x, s.y, s.z, s.face); sound('escoba', s.x, s.y, s.z, 7) } else if (i % 3 === 1) { who('juega', s.x, s.y, s.z, s.face); const [x, z] = ahead(s, 0.75); if (place.clear(x, z) > 0.4) who('juega', x, place.height(x, z), z, s.face + Math.PI); sound('ninos', s.x, s.y, s.z, 16) } else grass(id) }
			if (i % 2 === 0) hens(id, 2)
			else prop('alcadafe', id, 0.35, 0.35)
		},
		portico(id, i) { i % 2 ? loom(id) : chat(id); prop('cantaro', id, 0.18, 0.18); prop('estera', id, 0.6, 0.8) },
		tinajero(id) { for (let k = 0; k < 4; k++) prop('tinaja', id, 0.35, 0.34, { solid: 0.28, size: 0.8 + q() * 0.25 }) },
		hogar(id, i) { hearth(id); FILL.salon(id, i * 3 + 1); mill(id); loom(id); FILL.alcoba(id); prop('tinaja', id, 0.36, 0.35, { solid: 0.25, size: 0.85 }); prop('cesto', id, 0.25, 0.25); prop('telas', id, 0.25, 0.25) },
		sala(id, i) {
			prop('rollo', id, 0.16, 0.2, { tilt: 0.05 }); prop(i % 2 ? 'telas' : 'soga', id, 0.25, 0.25)
			{ const s = at(id, 0.13, 0.3); if (s) props.put(i % 2 ? 'hoz' : 'hacha', s.x, s.y + 1.3, s.z, s.face) }
			if (i % 4 === 0) loom(id)
			else if (i % 4 === 1) { mill(id); prop('saco', id, 0.3, 0.3) }
			else if (i % 4 === 2) grass(id)
			else { prop('colchon', id, 0.5, 0.75); prop('arca', id, 0.3, 0.5, { size: 0.8 }) }
			prop('saco', id, 0.28, 0.28); prop('cesto', id, 0.25, 0.25); prop('tinaja', id, 0.36, 0.35, { size: 0.75, solid: 0.24 })
		},
		establo(id, i) { const s = at(id, 0.85, 1.0); if (s) { who('asno_quieto', s.x, s.y, s.z, s.face + 0.4); sound('asno', s.x, s.y, s.z, 24) } prop('paja', id, 0.5, 0.6, { size: 0.8 }); if (i % 2) { const g = at(id, 0.6, 0.5); if (g) who('cabra', g.x, g.y, g.z, g.face) } prop('serón', id, 0.3, 0.3) },
		corral(id) { for (let k = 0; k < 3; k++) { const s = at(id, 0.8 + q(), 0.7); if (s) { who('cabra', s.x, s.y, s.z, q() * 6.3); if (!k) sound('cabra', s.x, s.y, s.z, 20) } } hens(id, 3); prop('paja', id, 0.6, 0.7) },
	}
	const streets = info.rooms.filter((r) => r.k === 'calle'), street = info.rooms.findIndex((r) => r.k === 'calle')
	const p = (i) => [streets[i].x, streets[i].z], routes = [[0, 7], [0, 5], [8, 18], [12, 21], [8, 24], [14, 26], [9, 14], [2, 7], [13, 21], [16, 25], [5, 10]].map(([a, b]) => streets[a] && streets[b] && place.route(p(a), p(b)))
	// Whoever stops in the street leaves room to pass.
	const lanes = [...routes, place.route([-17, -13.5], info.trail[0])].filter(Boolean).flatMap((l) => l.filter((_, i) => i % 3 === 0))
	for (const [x, z] of lanes) used(street).push({ x, z, r: 0.15 })
	// ---- the doors to the street: painted, with a curtain and a pot, so that they can be told from afar
	const isStreet = (r) => r.k === 'calle' || r.k === 'cobertizo', RANK = { zaguan: 0, portico: 1, patio: 2, sala: 3, cocina: 4, establo: 5, corral: 6 }
	let doors = info.doors.filter((d) => isStreet(info.rooms[d[6]]) !== isStreet(info.rooms[d[7]]) && ![d[6], d[7]].some((r) => info.rooms[r].k === 'fuera')).map((d) => {
		const inner = isStreet(info.rooms[d[6]]) ? d[7] : d[6], r = info.rooms[inner], side = (s) => [0.3, 0.5, 0.7, 0.9, 1.1].filter((l) => isStreet(info.rooms[place.room(d[0] + d[2] * l * s, d[1] + d[3] * l * s)])).length, g = side(1) >= side(-1) ? 1 : -1
		return { x: d[0], z: d[1], nx: d[2] * g, nz: d[3] * g, w: d[4], y: d[5], h: r.h, k: r.k, inner, title: r.k === 'corral' ? 'Corral' : `Casa ${r.h}` }
	})
	for (const h of place.homes) doors.push({ x: h.door[0], z: h.door[1], nx: h.door[2], nz: h.door[3], w: 0.9, y: h.y, h: h.name, k: 'zaguan', inner: h.id, home: h, title: 'Casa de vecinos' })
	// Where you stand before each door: the roomiest spot of the street, a step or so away from it.
	for (const d of doors) { let best = -1; for (let l = 0.5; l < 1.7; l += 0.1) for (const s of [0, 0.4, -0.4, 0.8, -0.8]) { const x = d.x + d.nx * l - d.nz * s, z = d.z + d.nz * l + d.nx * s; if (!d.home && !isStreet(info.rooms[place.room(x, z)])) continue; const c = d.home ? 1 - Math.abs(l - 1.5) - Math.abs(s) : Math.min(0.6, place.clear(x, z)) - Math.abs(s) * 0.15; if (c > best) { best = c; d.out = [x, z] } } d.out ??= [d.x + d.nx, d.z + d.nz] }
	const seen_ = new Set()
	const rank = (d) => (RANK[d.k] ?? 9) + (d.w < 0.6 ? 3 : 0)
	// The door of a house is the best one that leads to its yard on foot.
	const yard = (d) => { const i = info.rooms.findIndex((r) => r.h === d.h && r.k === 'patio'); return info.rooms[i < 0 ? d.inner : i] }
	doors.sort((a, b) => rank(a) - rank(b))
	for (const d of doors) { d.main = false; if (d.k === 'corral' || seen_.has(d.h)) continue; if (d.home || (d.way = place.route(d.out, [yard(d).x, yard(d).z]))) { d.main = true; seen_.add(d.h) } }
	for (const d of doors) if (d.k !== 'corral' && !seen_.has(d.h)) { d.main = true; seen_.add(d.h) }
	for (const d of doors) {
		if (d.w > 1.5) continue
		const yaw = Math.atan2(d.nx, d.nz), side = [cos(yaw), -sin(yaw)]; let f = 0
		while (f < 0.6 && place.solid(d.x + d.nx * f + side[0] * (d.w / 2 + 0.16), d.z + d.nz * f + side[1] * (d.w / 2 + 0.16), 0.03)) f += 0.03
		const x = d.x + d.nx * (f + 0.015), z = d.z + d.nz * (f + 0.015)
		if (d.main) { props.put('marco', x, d.y - 0.1, z, yaw, { wide: d.w / 0.95 }); props.put('cortina', x - d.nx * 0.12, d.y + 1.92, z - d.nz * 0.12, yaw, { wide: d.w / 0.94, variant: 1 }) }
		if (d.main) { const r = -(d.w / 2 + 0.38); if (!place.solid(x + d.nx * 0.22 + side[0] * r, z + d.nz * 0.22 + side[1] * r, 0.12)) { const y = place.height(x + d.nx * 0.2 + side[0] * r, z + d.nz * 0.2 + side[1] * r); props.put('maceta', x + d.nx * 0.2 + side[0] * r, y, z + d.nz * 0.2 + side[1] * r, 0, { size: 1.15 }); pots.push(x + d.nx * 0.2 + side[0] * r, y + 0.2, z + d.nz * 0.2 + side[1] * r, 0.55, 0, q()) } }
	}

	// Nothing is left standing on the way from the street to the yard of a house.
	const ways = []
	ways_ = () => ways
	for (const d of doors) if (d.main && !d.home) {
		const w = d.way
		if (w) for (const [x, z] of w.filter((_, i) => i % 2 === 0)) { ways.push([x, z]); used(place.room(x, z)).push({ x, z, r: 0.3 }) }
	}
	const count = {}
	info.rooms.forEach((r, id) => FILL[r.k]?.(id, (count[r.k] = (count[r.k] ?? -1) + 1)))

	// ---- the streets
	const goods = ['fruta', 'barro', 'especias', 'telas', 'pan'], topics = ['tregua', 'agua', 'tejado', 'asno', 'boda', 'molino']
	corro('tregua', street, [-16.5, -5.5, 2.5])
	// The market goes first, while there is room, and keeps the ground in front of each stall free.
	const market = []
	for (const r of streets) {
		if (market.length === 8) break
		if (market.some((m) => Math.hypot(m.x - r.x, m.z - r.z) < 5)) continue
		for (let k = 0, s; k < 3 && !s; k++) if ((s = stall(street, [r.x, r.z, 3], goods[market.length % 5]))) { market.push(s); used(street).push({ x: s.x + sin(s.face) * 0.9, z: s.z + cos(s.face) * 0.9, r: 1.1 }) }
	}
	streets.forEach((r, i) => {
		const near = [r.x, r.z, 1.6]
		if (i % 3 === 0 && corro(topics[(i / 3) % 6], street, near) && topics[(i / 3) % 6] === 'asno') { const s = at(street, 0.7, 0.8, near); if (s) who('asno_quieto', s.x, s.y, s.z, s.face + 1.4) }
		if (i % 2) across(r.x, r.z, [['toldo', 1], ['tirantes', 1]], 2.95); else across(r.x, r.z, [['cuerda', 3], ['colada', 3]], 3.0)
		for (const [dx, dz] of [[2.2, 0], [-2.2, 0], [0, 2.2], [0, -2.2]]) if (q() < 0.45) across(r.x + dx, r.z + dz, q() < 0.5 ? [['toldo', 1], ['tirantes', 1]] : [['cuerda', 3], ['colada', 3]], 2.9 + q() * 0.3)
		for (let k = 0; k < 2; k++) pot(street, 0.2, near)
		const extra = ['poyete', 'leñera', 'soga', 'cesto', 'rollo', 'cantaro', 'tinaja', 'saco'][i % 8]; prop(extra, street, extra === 'cantaro' || extra === 'rollo' ? 0.17 : 0.3, 0.3, { near, solid: extra === 'poyete' || extra === 'leñera' ? 0.26 : 0 })
		if (i % 5 === 1) grass(street, near)
		else if (i % 5 === 3) chat(street, near)
		else if (i % 5 === 0) { const s = at(street, 0.6, 0.6, near); if (s) { who('juega', s.x, s.y, s.z, s.face); sound('ninos', s.x, s.y, s.z, 18) } }
		if (i % 4 === 2) prop('serón', street, 0.3, 0.3, { near })
		if (i % 7 === 4) { const s = at(street, 0.75, 1, near); if (s) { who('asno_quieto', s.x, s.y, s.z, s.face + 1.4); sound('asno', s.x, s.y, s.z, 26) } }
	})
	const WALK = { anda: 1.12, anciano: 0.72, cantaro: 0.86, asno: 0.95, corre: 2.6 }
	function stroll(act, path, side = 0) { if (path && path.length > 8) who(act, path[0][0], place.height(...path[0]), path[0][1], 0, { path, speed: WALK[act], side, s: undefined }) }
	const acts = ['anda', 'cantaro', 'corre', 'anciano', 'anda', 'cantaro', 'asno', 'corre', 'anda', 'cantaro', 'anciano']
	routes.forEach((l, i) => stroll(acts[i], l, i % 2 ? 0.28 : -0.28))
	// Up and down the castle path, and the guard on top.
	const path = info.trail
	stroll('anda', path.slice(0, 160), 0.4); stroll('asno', path.slice(20, 220), -0.3); stroll('cantaro', path.slice(5, 90), -0.4); stroll('anda', path.slice(120), 0.35); stroll('corre', path.slice(10, 120), 0.5)
	const back = (l) => l && [...l].reverse()
	;[['habla', 0], ['cantaro', 1], ['anda', 3], ['corre', 4], ['anda', 6], ['anda', 8], ['cantaro', 9]].forEach(([a, i]) => stroll(a === 'habla' ? 'anda' : a, back(routes[i]), 0.3))
	const road = along(info.road).filter(([x, z]) => place.room(x, z) === place.fuera && place.clear(x, z) >= 2.5 && !place.solid(x, z, 0.4))
	lane.push(...path.filter((_, i) => i % 2 === 0), ...road.filter((_, i) => i % 3 === 0), ...info.way.slice(0, 4), ...doors.map((d) => d.out))
	const n = path.length
	;[['cantaro', 20, 130, 0.45], ['anda', 0, 90, -0.45], ['anciano', 30, 110, 0.35], ['asno', 60, n, 0.4], ['anda', 90, n, -0.4], ['cantaro', 140, n, 0.45], ['corre', 60, 190, -0.5], ['anda', 40, 150, 0.2]].forEach(([a, i, j, side], k) => stroll(a, k % 2 ? path.slice(i, j) : [...path.slice(i, j)].reverse(), side))
	;['anda', 'asno', 'cantaro', 'anda', 'corre', 'anciano', 'anda', 'cantaro', 'anda'].forEach((a, k) => stroll(a, k % 2 ? [...road].reverse() : road, k % 2 ? 0.5 : -0.5))

	// ---- the main streets of the rest of the town: work, sale and talk wherever there is room beside the path
	const SCENES = [
		(z) => chat(z), (z, k) => stall(z, null, goods[k % 5]), (z) => grass(z), (z) => { const s = at(z, 0.8, 1); if (s) { who('asno_quieto', s.x, s.y, s.z, s.face + 1.4); prop('serón', z, 0.3, 0.3); prop('saco', z, 0.3, 0.3); prop('leñera', z, 0.3, 0.5, { solid: 0.3 }) } },
		(z) => { const s = at(z, 0.6, 0.6); if (s) { who('juega', s.x, s.y, s.z, s.face); sound('ninos', s.x, s.y, s.z, 18) } hens(z, 3) }, (z, k) => corro(topics[k % 6], z), (z) => { const s = at(z, 0.6, 0.6); if (s) who('barre', s.x, s.y, s.z, s.face); prop('tinaja', z, 0.35, 0.35, { solid: 0.28 }); prop('cantaro', z, 0.2, 0.2); pot(z, 0.2) },
		(z) => { const s = at(z, 0.6, 0.6); if (s) { props.put('poyete', s.x - sin(s.face) * 0.1, s.y, s.z - cos(s.face) * 0.1, s.face, { solid: 0.3 }); who('sentado', s.x + sin(s.face) * 0.5, s.y, s.z + cos(s.face) * 0.5, s.face) } prop('cesto', z, 0.3, 0.3); prop('soga', z, 0.2, 0.2) },
		(z) => { const s = at(z, 0.7, 0.7); if (s) { who('golpea', s.x, s.y, s.z, s.face); const [x, w] = ahead(s, 0.46); props.put('piedra', x, s.y, w, 0); props.put('manojo', x, s.y + 0.16, w, s.face, { size: 0.5 }) } for (let k = 0; k < 3; k++) prop('manojo', z, 0.3, 0.3); prop('rollo', z, 0.17, 0.2) },
	]
	let scene = 0
	const inCastle = (x, z) => Math.hypot(x - info.castle[0], z - info.castle[1]) < 72
	for (const [line, gap] of [[path, 7], [road, 11]]) for (let i = 3; i < line.length; i += gap) for (const g of [1, -1]) {
		const a = line[i - 1], b = line[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, x = b[0] - (b[1] - a[1]) / l * 2.6 * g, z = b[1] + (b[0] - a[0]) / l * 2.6 * g
		if (inCastle(x, z)) continue
		SCENES[scene % SCENES.length]({ x, z, r: 2.7, fx: b[0], fz: b[1] }, scene); scene++
	}

	// Narrow lanes: washing and awnings overhead, and things against the walls where they leave room to pass.
	for (const [line, gap] of [[path, 5], [road, 9]]) for (let i = 2; i < line.length - 1; i += gap) {
		const [x, z] = line[i]; if (inCastle(x, z)) continue
		const a = Math.atan2(line[i + 1][0] - line[i - 1][0], line[i + 1][1] - line[i - 1][1]) + Math.PI / 2
		if (q() < 0.55) across(x, z, q() < 0.4 ? [['toldo', 1], ['tirantes', 1]] : [['cuerda', 3], ['colada', 3]], 3 + q() * 0.4, 5.4)
		for (const g of [1, -1]) {
			let d = 0; while (d < 3.4 && !place.solid(x + sin(a) * d * g, z + cos(a) * d * g, 0.02)) d += 0.05
			if (d > 3.3 || d < 0.95) continue
			const kind = d > 1.35 ? pick(['poyete', 'leñera', 'tinaja', 'tinaja', 'cesto', 'saco', 'serón', 'maceta', 'escalera']) : pick(['maceta', 'maceta', 'cantaro', 'rollo', 'soga', 'cantaro']), off = { poyete: 0.3, leñera: 0.36, tinaja: 0.36, serón: 0.32, cesto: 0.26, saco: 0.28, escalera: 0.5 }[kind] ?? 0.2
			const px = x + sin(a) * (d - off) * g, pz = z + cos(a) * (d - off) * g, y = Math.min(place.height(px, pz), place.height(px + 0.2, pz), place.height(px, pz + 0.2)), size = 0.85 + q() * 0.4
			if (busy.some((b) => Math.hypot(b[0] - px, b[1] - pz) < b[2] + off) || doors.some((o) => Math.hypot(o.x - px, o.z - pz) < 1.3)) continue
			props.put(kind, px, y, pz, a + (g > 0 ? Math.PI : 0), { size, tilt: kind === 'escalera' ? -0.13 : 0, solid: ['poyete', 'leñera', 'tinaja'].includes(kind) ? off * 0.8 : 0 }); busy.push([px, pz, off])
			if (kind === 'maceta') pots.push(px, y + 0.17 * size, pz, 0.5 * size, 0, q())
		}
	}

	// ---- the castle: few people, stores and animals
	const [cx, cz] = info.castle, [lx, lz] = info.look, hall = (k) => place.halls.find((h) => h.k === k)?.id, zone = (x, z, r, fx = x, fz = z) => ({ x: cx + x, z: cz + z, r, fx: cx + fx, fz: cz + fz })
	who('habla', lx + 5, place.height(lx + 5, lz), lz + 0.4, -0.5, { name: 'hasan' })
	if (place.halls.length) {
		const at3 = (kind, k, x, z, o = {}) => { const h = place.halls.find((h) => h.k === k); props.put(kind, h.x + x, h.y + (o.up ?? 0), h.z + z, o.turn ?? 0, o) }
		const torre = hall('torre'), mirador = hall('mirador'), azotea = hall('azotea'), granero = hall('granero'), guardia = hall('guardia'), cuadra = hall('cuadra'), aljibe = hall('aljibe')
		at3('lanzas', 'torre', -0.6, -2.6); at3('adarga', 'torre', 0.95, -2.76, { up: 1.35 }); at3('adarga', 'torre', -2.76, -1.5, { up: 1.45, turn: Math.PI / 2 }); at3('adarga', 'torre', 0.2, 2.76, { up: 1.5, turn: Math.PI })
		prop('tinaja', torre, 0.38, 0.4, { size: 0.9 }); prop('arca', torre, 0.3, 0.55); prop('cesto', torre, 0.25, 0.25); prop('manojo', torre, 0.3, 0.3)
		{ const s = at(torre, 1.2, 0.5); if (s) who('habla', s.x, s.y, s.z, s.face, { name: 'hasan' }) }
		{ const h = place.halls.find((h) => h.k === 'mirador'); who('habla', h.x + 0.75, h.y, h.z - 2.35, Math.PI, { name: 'hasan' }); place.posts.pop(); at3('estera', 'mirador', 0.2, 1.4, { turn: 1.57 }); at3('mesa', 'mirador', 0.2, 0.2); at3('jarrita', 'mirador', 0.3, 0.2, { up: 0.265 }); at3('pan', 'mirador', 0.05, 0.1, { up: 0.265, size: 0.6 }); at3('cojin', 'mirador', -0.4, 1.3); at3('lanzas', 'mirador', 0.4, 2.6, { turn: Math.PI }) }
		{ const h = place.halls.find((h) => h.k === 'azotea'); at3('hogar', 'azotea', 1.6, 0.6, { size: 1.7 }); at3('leña', 'azotea', 1.6, 0.6, { size: 1.9 }); at3('brasas', 'azotea', 1.6, 0.6, { size: 1.7 }); props.flame(h.x + 1.6, h.y + 0.08, h.z + 0.6, 0.75, 7); at3('leñera', 'azotea', 2.9, 2.4, { turn: 0.2 }); at3('cantaro', 'azotea', -0.6, 3.2); who('habla', h.x - 0.4, h.y, h.z - 2.9, Math.PI + 0.3, { name: 'hasan' }); place.posts.pop(); sound('fuego', h.x + 1.6, h.y, h.z + 0.6, 7) }
		for (let k = 0; k < 9; k++) prop('saco', granero, 0.27, 0.27, { solid: 0.2 }); for (let k = 0; k < 6; k++) prop('tinaja', granero, 0.36, 0.36, { solid: 0.28, size: 0.85 + q() * 0.25 }); for (let k = 0; k < 3; k++) at3('paja', 'granero', -1.77 + k * 1.55, -3.25, { up: 0.55, size: 0.78 })
		mill(granero); prop('cesto', granero, 0.3, 0.3); { const s = at(granero, 1.1, 0.5); if (s) who('barre', s.x, s.y, s.z, s.face) }
		corro('acequia', hall('porche')); prop('serón', hall('porche'), 0.35, 0.3); prop('saco', hall('porche'), 0.3, 0.3); prop('poyete', hall('porche'), 0.3, 0.7, { solid: 0.3 })
		hearth(guardia); prop('colchon', guardia, 0.55, 0.8, { size: 0.9 }); prop('colchon', guardia, 0.55, 0.8, { size: 0.9 }); prop('arca', guardia, 0.3, 0.5); prop('cantaro', guardia, 0.2, 0.2); at3('lanzas', 'guardia', 1.6, 1.8, { turn: -Math.PI / 2, size: 0.95 })
		for (let k = 0; k < 2; k++) { const s = at(cuadra, 1.3, 1.1); if (s) who('asno_quieto', s.x, s.y, s.z, s.face + 0.3) } for (let k = 0; k < 3; k++) prop('paja', cuadra, 0.7, 0.7, { size: 0.9 }); for (let k = 0; k < 5; k++) prop(['serón', 'saco', 'cesto', 'soga', 'alcadafe'][k], cuadra, 0.35, 0.3); prop('leñera', cuadra, 0.35, 0.5, { solid: 0.3 }); for (let k = 0; k < 2; k++) { const s = at(cuadra, 1, 0.5); if (s) who('cabra', s.x, s.y, s.z, q() * 6.3) }
		{ const h = place.halls.find((h) => h.k === 'cuadra'); sound('asno', h.x, h.y, h.z, 22) }
		for (const kind of ['cantaro', 'cantaro', 'soga', 'cantaro']) prop(kind, aljibe, 0.22, 0.2)
		// Open ground of the two terraces. The place with the view stays free.
		busy.push([lx, lz, 2.6])
		lane.push(...along(info.way), info.look, ...along([info.way[0], info.way[1], info.tower[0][0]])); const low = zone(-9, -10, 8), high = zone(-3.5, 1, 4.5)
		hens(high, 2); prop('tinaja', high, 0.35, 0.4, { solid: 0.28 }); prop('cantaro', high, 0.2, 0.2); chat(high)
		for (const [kind, r, solid] of [['leñera', 0.5, 0.3], ['tinaja', 0.4, 0.28], ['tinaja', 0.4, 0.28], ['saco', 0.3, 0.2], ['poyete', 0.8, 0.3]]) prop(kind, low, 0.3, r, { solid }); { const s = at(low, 0.6, 0.6); if (s) who('juega', s.x, s.y, s.z, s.face) } grass(low); chat(low)
		// The lower enclosure, open and grazed, with a fire and water carriers from the cistern to the gate.
		const m = info.mouth, gate = path.reduce((b, p) => (Math.hypot(p[0] - cx - 45, p[1] - cz - 32) < Math.hypot(b[0] - cx - 45, b[1] - cz - 32) ? p : b)), water = along([[gate[0] - 4, gate[1] - 3], [cx + 45, cz + 14], m])
		lane.push(...water.filter((_, i) => i % 3 === 0)); stroll('cantaro', water, 0.3); stroll('anda', water, -0.3); stroll('cantaro', [...water].reverse(), 0.1)
		{ const s = at(zone(47, 9, 3, 53, 10), 0.6, 0.6); if (s) who('charla', s.x, s.y, s.z, s.face) } for (let k = 0; k < 4; k++) prop('cantaro', zone(49, 9, 3), 0.2, 0.2)
		for (const [x, z, k] of [[14, 32, 7], [-8, 30, 6], [32, 12, 6], [-24, 22, 5]]) for (let i = 0; i < k; i++) { const s = at(zone(x, z, 6), 0.5, 0.5); if (s) who('cabra', s.x, s.y, s.z, q() * 6.3) }
		sound('cabra', cx + 14, place.height(cx + 14, cz + 32), cz + 32, 34)
		for (const [x, z] of [[4, 27], [30, 20], [-16, 20]]) { const o = zone(x, z, 4), s = at(o, 0.7, 0.8); if (!s) continue; props.put('hogar', s.x, s.y, s.z, 0, { solid: 0.24 }); props.put('leña', s.x, s.y, s.z, 1); props.put('brasas', s.x, s.y, s.z); props.put('marmita', s.x, s.y + 0.13, s.z); props.flame(s.x, s.y + 0.03, s.z, 0.36, 6); const [a, b] = ahead(s, 0.95); if (fits(o, a, b, s.y)) who('sentado', a, place.height(a, b), b, Math.atan2(s.x - a, s.z - b)); prop('estera', o, 0.6, 0.9); prop('saco', o, 0.3, 0.3); prop('paja', o, 0.6, 0.8); prop('serón', o, 0.3, 0.3); { const w = at(o, 0.8, 1); if (w) who('asno_quieto', w.x, w.y, w.z, w.face + 1) } chat(o) }
		for (const g of [0, info.trail.length - 1]) { const p = path[g]; if (g) { const s = at({ x: p[0], z: p[1], r: 3.5 }, 0.5, 0.4); if (s) who('habla', s.x, s.y, s.z, s.face, { name: 'hasan' }) } }
	}
	for (let i = 0; i < 9; i++) { const x = 30 + q() * 24 - 90, z = 36 + q() * 18, a = place.push(x, z, 0.6); who('cabra', a[0], place.height(...a), a[1], q() * 6.3) }
	sound('cabra', -48, place.height(-48, 45), 45, 40)

	// Ways that must stay open whatever stands about: from each door to its yard, the lanes, and the castle stairs.
	const open = [...ways, ...lanes, ...lane, ...doors.map((d) => d.out)]
	place.kept = (x, z, r) => open.some((p) => Math.hypot(p[0] - x, p[1] - z) < r + 0.2)

	// ---- lamps and water
	for (const [x, y, z] of info.lamps) { props.put('candil', x, y - 0.05, z, 0); props.flame(x, y - 0.03, z + 0.1, 0.075) }
	for (const w of info.pools) { props.water(w); const n = w.p.length - 1, c = [0, 1].map((i) => w.p.slice(0, n).reduce((s, v) => s + v[i], 0) / n); sound('agua', c[0], w.y, c[1], 9) }
	return { sounds, groups, doors, pots }
}
