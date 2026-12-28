/** How people and animals move and give way: they see the boy, walk round him, stagger when he runs into them, and answer. */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), turned = (a) => Math.atan2(Math.sin(a), Math.cos(a)), sin = Math.sin, cos = Math.cos
// How wide each one is, how far they can be shoved, and how far they turn to look.
const BULK = { asno: [0.46, 0, 0.35], cabra: [0.2, 0.7, 0.5], gallina: [0.12, 1, 0.4] }
const SEATED = new Set(['hila', 'esparto', 'muele', 'sentado', 'juega', 'golpea', 'amasa', 'cocina', 'reza'])
const EYES = { reza: 0, muele: 0.45, esparto: 0.6, hila: 0.6, golpea: 0.45, amasa: 0.45, cocina: 0.6, cantaro: 0.5 }

export function createCrowd({ people, place, audio, talk }) {
	const folk = people.all.filter((w) => !w.main), secs = {}, bins = new Map(), S = 3
	for (const w of folk) {
		const beast = w.act.split('_')[0], [r, soft, eyes] = BULK[beast] ?? (SEATED.has(w.act) ? [0.3, 0.12, EYES[w.act] ?? 1] : [0.25, 0.5, EYES[w.act] ?? 1])
		Object.assign(w, { no: folk.indexOf(w), r, soft, eyes, beast: beast in BULK ? beast : null, ox: 0, oz: 0, ux: 0, uz: 0, bv: [0, 0, 0, 0], sv: [0, 0], look: 0, seenFor: 0, hurt: 0, wait: 0, v: w.speed ?? 0, lat: w.side ?? 0, px: w.x, pz: w.z, post: place.posts.find((p) => p[3] === w), hx: w.x, hz: w.z })
	}
	const rest = (w) => people.kinds[w.act].p
	const key = (x, z) => Math.floor(x / S) * 4096 + Math.floor(z / S)
	function sort() { bins.clear(); for (const w of folk) if (w.on) { const k = key(w.x, w.z), b = bins.get(k); b ? b.push(w) : bins.set(k, [w]) } }
	function* near(x, z) { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const b = bins.get(key(x + i * S, z + j * S)); if (b) yield* b } }
	let fright = 0, brush = 0, now = 0

	/** Along the path, slower or to one side for whoever is in the way. */
	function walk(w, dt, me) {
		const total = w.len.at(-1), fx = sin(w.yaw ?? 0), fz = cos(w.yaw ?? 0), rx = -fz, rz = fx
		let want = w.speed, aside = w.side ?? 0, held = null
		const mind = (o, r, boy) => {
			const dx = o.x - w.x, dz = o.z - w.z, ahead = dx * fx + dz * fz, off = dx * rx + dz * rz, gap = r + w.r
			if (ahead < -0.1 || ahead > 2.4 || Math.abs(off) > gap + 0.18) return
			// To the right of whoever is straight ahead, and otherwise to the side where they are not.
			let side = Math.abs(off) < 0.12 ? 1 : -Math.sign(off)
			if (place.solid(w.x + rx * side * 0.55, w.z + rz * side * 0.55, 0.2)) side = -side
			const close = clamp(1 - (ahead - gap) / 1.6, 0, 1)
			aside = w.lat + off + side * (gap + 0.22)
			want = Math.min(want, w.speed * (1 - 0.55 * close))
			if (o.path) { // two who walk: whoever follows keeps the pace of the one in front, and of two who meet only one waits
				const same = sin(o.yaw) * fx + cos(o.yaw) * fz > 0.2, d = Math.hypot(dx, dz) || 1e-3, pen = gap - 0.04 - d
				if (pen > 0) { const k = Math.min(1, dt * 7) * 0.5 * pen / d; w.ox -= dx * k; w.oz -= dz * k }
				if (ahead > 0 && ahead < gap + 0.35 && Math.abs(off) < gap * 0.8 && (same || w.no < o.no)) want = Math.min(want, same ? o.v * 0.85 : 0.12)
			} else if (ahead < gap + 0.3 && Math.abs(off) < gap * 0.86) { want = 0; held = boy ? 'boy' : 'other' }
		}
		if (w.ghost > 0) w.ghost -= dt
		else { if (me) mind(me, 0.2, true); for (const o of near(w.x, w.z)) if (o !== w && Math.abs(o.y - w.y) < 1.5) mind(o, o.r, false) }
		if (w.hurt > 0) want *= 0.15
		w.wait = held ? w.wait + dt : 0
		if (w.wait > (held === 'boy' ? 4 : 2.2 + (w.phase2 % 1))) { w.ghost = 2.5; w.wait = 0 } // nobody blocks the street for ever: they squeeze by
		if (held === 'boy' && w.wait > 1.1 && !w.asked) { w.asked = 12; talk.bark(w, 1, me) }
		w.asked = Math.max(0, (w.asked ?? 0) - dt)
		w.v += clamp(want - w.v, -4.5 * dt, 2.6 * dt)
		w.s += w.v * dt * w.dir
		if (w.s > total || w.s < 0) { w.s = clamp(w.s, 0, total); w.dir *= -1 }
		let i = 1; while (i < w.len.length - 1 && w.len[i] < w.s) i++
		const f = (w.s - w.len[i - 1]) / (w.len[i] - w.len[i - 1] || 1), a = w.path[i - 1], b = w.path[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, tx = (b[0] - a[0]) / l * w.dir, tz = (b[1] - a[1]) / l * w.dir
		const step = clamp(clamp(aside, -0.95, 0.95) - w.lat, -1, 1) * Math.min(1, dt * 3.4); w.lat += step
		const x = a[0] + (b[0] - a[0]) * f - tz * w.lat + w.ox, z = a[1] + (b[1] - a[1]) * f + tx * w.lat + w.oz
		const [qx, qz] = place.push(x, z, 0.24)
		if (Number.isNaN(w.x) || Math.hypot(qx - w.x, qz - w.z) > 3) { w.x = qx; w.z = qz }
		// Feet cannot jump: whatever moves them, they follow at a walking pace.
		const gx = qx - w.x, gz = qz - w.z, g = Math.hypot(gx, gz), most = (w.speed * 1.5 + 0.8 + Math.hypot(w.ux, w.uz)) * dt, k = g > most ? most / g : 1
		w.x += gx * k; w.z += gz * k
		const y = place.height(w.x, w.z); w.y = w.y === undefined ? y : w.y + (y - w.y) * Math.min(1, dt * 9)
		const drift = step / Math.max(dt, 1e-3), yaw = Math.atan2(tx * Math.max(w.v, 0.5) - tz * drift, tz * Math.max(w.v, 0.5) + tx * drift)
		w.yaw = (w.yaw ?? yaw) + turned(yaw - (w.yaw ?? yaw)) * Math.min(1, dt * 4)
		// The loop runs as fast as the feet do. Whoever stops brings the feet together first.
		const p = rest(w), pace = w.v / w.speed
		if (pace > 0.12) { w.phase += dt / p.secs * Math.max(pace, 0.35) } else if (p.rest) { const at = ((w.phase % 1) + 1) % 1, [m, n] = p.rest, gap = Math.min(((m - at) % 1 + 1) % 1, ((n - at) % 1 + 1) % 1); w.phase += Math.min(gap > 0.94 ? 0 : gap, dt / p.secs * 0.6) }
		if (w.act === 'anda') { w.mix += ((pace < 0.12 ? 1 : 0) - w.mix) * Math.min(1, dt * 4); w.phase2 += dt / 4.6 }
	}

	/** Hens and goats get out of the way. */
	function flee(w, dt, me, d) {
		const hen = w.beast === 'gallina', scared = hen ? 0.75 + me.speed * 0.42 : 0.45 + me.speed * 0.18
		if (d < scared && Math.abs(w.y - me.y) < 1.2 && !(w.run > 0.25)) {
			const a = Math.atan2(w.x - me.x, w.z - me.z) + (Math.random() - 0.5) * 1.5
			w.run = hen ? 0.7 + Math.random() * 0.7 : 0.5; w.away = a
			if (hen && me.speed > 1.6 && now - fright > 2.5) { fright = now; audio.once('aleteo', 0.8) }
		}
		if (w.run > 0) {
			w.run -= dt
			const v = (hen ? 2.5 : 1.1) * Math.min(1, w.run * 4), [x, z] = place.push(w.x + sin(w.away) * v * dt, w.z + cos(w.away) * v * dt, w.r + 0.04, w.y), y = place.height(x, z, w.y + 0.3)
			if (Math.abs(y - w.gy) < 0.35) { if (Math.hypot(x - w.x, z - w.z) < v * dt * 0.4) w.away += 1.7; w.x = x; w.z = z; w.gy = y } else w.away += 2.1
			w.yaw += turned(w.away - w.yaw) * Math.min(1, dt * 11)
			w.y = w.gy + (hen ? Math.abs(sin(now * 19 + w.phase2 * 9)) * 0.13 * Math.min(1, w.run * 3) : 0)
			w.body[0] = hen ? sin(now * 38) * 0.16 : 0
			w.rate = 2.2
			if (w.post) { w.post[0] = 1e6; w.post = null } // it no longer stands where it was
			w.hx = undefined; w.ox = w.oz = w.ux = w.uz = 0
		} else if (w.y !== w.gy) { w.y = w.gy; w.body[0] = 0; w.rate = 1 }
	}

	/** me: x, y, z, vx, vz, speed and body. shake jolts the camera. */
	function step(dt, me, cam, shake) {
		now += dt; brush -= dt
		sort()
		for (const w of folk) {
			if (!w.on) continue
			w.gy ??= w.y
			const far = Math.hypot(w.x - cam.x, w.z - cam.z) > 60
			if (w.path) { if (far && (now * 10 + w.phase2 * 7 | 0) % 3) { w.owed = (w.owed ?? 0) + dt; continue } walk(w, Math.min(0.2, dt + (w.owed ?? 0)), me); w.owed = 0 } else if (far) continue
			const dx = me ? w.x - me.x : 99, dz = me ? w.z - me.z : 99, d = Math.hypot(dx, dz) || 1e-3, level = me && Math.abs(w.y - me.y) < 1.1
			if (me && (w.beast === 'gallina' || w.beast === 'cabra')) flee(w, dt, me, d)
			const s = sin(w.yaw), c = cos(w.yaw), b = w.body, bv = w.bv
			// ---- contact
			const R = 0.2 + w.r
			if (level && d < R && me.y < w.y + 0.9) {
				const nx = dx / d, nz = dz / d, wx = w.path ? s * w.v : 0, wz = w.path ? c * w.v : 0, vn = (me.vx - wx) * nx + (me.vz - wz) * nz, pen = R - d
				const give = Math.hypot(w.ox + nx * 0.1, w.oz + nz * 0.1) < 0.5 && !place.solid(w.x + nx * 0.2, w.z + nz * 0.2, 0.2, w.y + 0.1) ? w.soft : 0
				w.ox += nx * pen * give; w.oz += nz * pen * give
				;[me.x, me.z] = place.push(me.x - nx * pen * (1 - give), me.z - nz * pen * (1 - give), 0.2, me.y)
				if (vn > 0) {
					me.vx -= nx * vn * (1 - give * 0.45); me.vz -= nz * vn * (1 - give * 0.45) // what is left slides past
					const hard = vn > 2 && w.hurt <= 0, k = w.beast ? 0.25 : 1
					if (hard || w.hurt <= 0) {
						const push = Math.min(vn, 4) * (hard ? 0.62 : dt * 2.2) * k, across = nx * c - nz * s
						bv[0] += (nx * c - nz * s) * push; bv[1] += (nx * s + nz * c) * push; bv[2] -= across * push * 2.2
						const carry = vn * give * (hard ? 0.9 : dt * 6); w.ux += nx * carry; w.uz += nz * carry
					}
					if (hard) {
						w.hurt = 0.75; bv[3] += 0.35 * k; w.look = 1; w.seenFor = 0
						me.stun = 0.32; me.vx -= nx * vn * 0.35; me.vz -= nz * vn * 0.35
						me.hit?.(-nx, -nz, vn); shake(Math.min(0.05, vn * 0.013)); audio.once('golpe', Math.min(1, 0.25 + vn * 0.18))
						if (w.beast === 'asno') audio.once('asno', 0.5); else if (w.beast === 'cabra') audio.once('cabra', 0.6); else talk.bark(w, 0, me)
					} else if (vn > 0.6 && brush < 0) { brush = 1.2; audio.once('golpe', 0.14) }
				}
			}
			w.hurt = Math.max(0, w.hurt - dt)
			// ---- a shove carries them a little, and they come back to their place
			if (w.ux || w.uz || w.ox || w.oz) {
				const k = Math.exp(-dt * 5.5); w.ox += w.ux * dt; w.oz += w.uz * dt; w.ux *= k; w.uz *= k
				const l = Math.hypot(w.ox, w.oz)
				if (l > 0.55) { w.ox *= 0.55 / l; w.oz *= 0.55 / l }
				if (d > R + 0.3) { const back = Math.min(1, dt * 0.55 / Math.max(l, 0.02)); w.ox -= w.ox * back; w.oz -= w.oz * back; if (l < 0.004) w.ox = w.oz = w.ux = w.uz = 0 }
				if (!w.path && w.hx !== undefined) { w.x = w.hx + w.ox; w.z = w.hz + w.oz; if (w.post) { w.post[0] = w.x; w.post[1] = w.z } }
			}
			// ---- eyes on the boy: a long look when he comes, or runs, and then back to their own business
			const angle = Math.atan2(-dx, -dz) - w.yaw, side = turned(angle), sees = level && d < (me.speed > 2 ? 5 : 3.4) && Math.abs(side) < 2.1
			w.seenFor = sees ? w.seenFor + dt : Math.max(0, w.seenFor - dt * 0.4)
			const mind = sees ? (w.talking || w.hurt > 0 ? 1 : w.seenFor < 3.5 ? 0.85 : 0.25) * w.eyes : 0
			w.look += (mind - w.look) * Math.min(1, dt * 3)
			const want = w.look * clamp(side, -1.05, 1.05) * (SEATED.has(w.act) ? 0.75 : 1)
			// ---- springs: the body leans, turns and sinks, and swings back
			const spring = (i, to, k, c) => { bv[i] += ((to - b[i]) * k - bv[i] * c) * dt; b[i] += bv[i] * dt }
			if (!(w.run > 0)) { spring(0, 0, 95, 9.5); spring(1, w.path ? w.v * 0.012 : 0, 95, 9.5) }
			spring(2, want, 42, 11); spring(3, 0, 150, 15)
			b[0] = clamp(b[0], -0.3, 0.3); b[1] = clamp(b[1], -0.3, 0.3); b[3] = clamp(b[3], -0.03, 0.14)
			// ---- cloth
			const vx = clamp((w.x - w.px) / dt, -4, 4), vz = clamp((w.z - w.pz) / dt, -4, 4), sw = w.sway, sv = w.sv; w.px = w.x; w.pz = w.z
			for (let i = 0; i < 2; i++) { const to = -(i ? vx * s + vz * c : vx * c - vz * s) * 0.026 - bv[i] * 0.05; sv[i] += ((to - sw[i]) * 70 - sv[i] * 7.5) * dt; sw[i] = clamp(sw[i] + sv[i] * dt, -0.14, 0.14) }
			sw[2] = w.open ??= place.ceiling(w.x, w.z, w.y) > 99 ? 0.035 : 0.006
		}
	}
	return { step }
}
