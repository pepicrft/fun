import voces from './voces.json'
import tiempos from './voces-tiempos.json'

// Each voice recorded its lines in the order of voces.json: groups, chats with the boy, greetings.
const next = {}, clip = (who, text) => ({ who, text, id: `${who}-${(next[who] = (next[who] ?? -1) + 1)}`, secs: tiempos[who][next[who]] })
const CORROS = Object.fromEntries(Object.entries(voces.corros).map(([k, c]) => [k, c.l.map((l) => clip(...l))]))
const CHARLAS = Object.fromEntries(Object.entries(voces.charlas).map(([k, list]) => [k, list.map((c) => c.map((l) => clip(...l)))]))
const SALUDOS = Object.fromEntries(Object.entries(voces.saludos).map(([k, t]) => [k, clip(k, t)]))
// Said when the boy runs into someone: hard, or for standing in the way. The third is for something broken.
const CHOQUES = Object.fromEntries(Object.entries(voces.choques).map(([k, l]) => [k, l.map((t) => clip(k, t))]))
// Who lends a voice to those without a name.
const LENT = { anda: ['yusuf', 'gaspar', 'ibrahim'], habla: ['ibrahim', 'yusuf'], reza: [], muele: ['maryam'], hila: ['maryam'] }
const title = (who) => voces.voces[who].split(', '), REACH = 7.5, NEAR = 2.3
const STANDING = new Set(['habla', 'charla', 'vende', 'barre'])

/** What people say: groups that talk among themselves, greetings, and answers to the boy. */
export function createTalk({ people, place, groups, audio, say }) {
	const folk = people.all.filter((w) => w.name), heard = new Map(), turn = {}
	let now = 0, run = null, quiet = 10, target = null, look = 0

	const loud = (x, z, me, right) => { const d = Math.hypot(x - me.x, z - me.z), wall = place.sees(me.x, me.z, x, z) ? 1 : 0.35; return [Math.max(0, 1 - d / 11) ** 1.4 * 1.5 * wall, Math.max(-0.7, Math.min(0.7, ((x - me.x) * right[0] + (z - me.z) * right[1]) / Math.max(2, d)))] }
	/** Says a list of lines in turn. at gives who speaks each one; without it, the boy does. */
	function start(lines, at, keep) {
		stop()
		const r = run = { lines, at, keep, i: -1, left: 0, sound: null, over: false }
		advance(r)
	}
	function advance(r) {
		if (r !== run) return
		for (const w of Object.values(r.at)) if (w) w.rate = 0.45
		if (++r.i >= r.lines.length) { run = null; quiet = 5; for (const w of Object.values(r.at)) if (w) w.rate = 1; return }
		const l = r.lines[r.i], w = r.at[l.who]
		if (w) w.rate = 1.15
		r.left = l.secs + 0.28; r.sound = null
		say(l.text, l.secs + 0.5, l.who === 'nino' ? 'Tú' : w && w.name !== l.who ? 'Un vecino' : title(l.who)[0])
		audio.voice(l.id, 0).then((s) => { if (!s) return; if (run !== r || r.lines[r.i] !== l) s.stop(); else r.sound = s })
	}
	function stop() { if (!run) return; run.sound?.stop(); for (const w of Object.values(run.at)) if (w) w.rate = 1; run = null }

	/** Called every frame. Returns whoever the boy could talk to now. */
	function step(dt, me, right) {
		now += dt; quiet -= dt
		if (run) {
			const l = run.lines[run.i], w = run.at[l.who]
			if (w && run.keep) { let d = Math.atan2(me.x - w.x, me.z - w.z) - w.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); if (STANDING.has(w.act)) w.yaw += d * Math.min(1, dt * 4) }
			if (run.sound) run.sound.place(...(w ? loud(w.x, w.z, me, right) : [1.1, 0]))
			const c = Object.values(run.at).find(Boolean)
			if (c && Math.hypot(c.x - me.x, c.z - me.z) > (run.keep ? 5 : REACH + 3)) { stop(); quiet = 1.5; say('', 0) }
			else if ((run.left -= dt) < 0) advance(run)
		}
		if ((look -= dt) > 0) return run?.keep ? null : target
		look = 0.25
		// The same neighbour is never in two places at once: of the groups that share someone, only the nearest is there.
		const busy = new Set()
		for (const g of groups.map((g) => [Math.hypot(g.x - me.x, g.z - me.z), g]).sort((a, b) => a[0] - b[0])) {
			const names = Object.keys(g[1].who), on = g[0] < 9 || !names.some((n) => busy.has(n))
			names.forEach((n) => busy.add(n)); for (const w of Object.values(g[1].who)) w.on = on
		}
		target = null
		let best = NEAR
		for (const w of folk) {
			const d = w.on ? Math.hypot(w.x - me.x, w.z - me.z) : 99
			if (d < best && CHARLAS[w.name] && Math.abs(w.y - me.y) < 1.2 && place.sees(me.x, me.z, w.x, w.z)) { best = d; target = w }
		}
		if (run) return run.keep ? null : target
		if (quiet > 0) return target
		const g = groups.filter((g) => Object.values(g.who)[0].on && now - (heard.get(g) ?? -99) > 75).map((g) => [Math.hypot(g.x - me.x, g.z - me.z), g]).sort((a, b) => a[0] - b[0])[0]
		if (g && g[0] < REACH && Math.abs(g[1].y - me.y) < 2 && place.sees(me.x, me.z, g[1].x, g[1].z)) { heard.set(g[1], now); start(CORROS[g[1].topic], g[1].who) }
		else if (target && now - (heard.get(target.name) ?? -99) > 60) { heard.set(target.name, now); start([SALUDOS[target.name]], { [target.name]: target }) }
		return target
	}
	let sore = 0
	/** Someone the boy ran into (0), held up (1) or upset by breaking something (2) says so. Now and then he says sorry. */
	function bark(w, why, me) {
		const pool = w.name && CHOQUES[w.name] ? [w.name] : LENT[w.act] ?? [], who = pool[Math.floor(w.phase2 * 97) % pool.length]
		if (!who || now < sore || run?.keep && run.at[w.name] !== w) return false
		sore = now + (why === 2 ? 2 : 2.6); w.barks = (w.barks ?? -1) + 1
		const lines = [CHOQUES[who][why === 2 ? 2 : why === 1 ? 1 : w.barks % 2]]
		if (why === 2 || why === 0 && Math.random() < 0.55) lines.push(CHOQUES.nino[why === 2 ? 2 : w.barks % 2])
		start(lines, { [who]: w, nino: null })
		return true
	}
	/** The boy speaks to someone. */
	function ask(w) { const list = CHARLAS[w.name], i = (turn[w.name] = (turn[w.name] ?? -1) + 1) % list.length; heard.set(w.name, now); target = null; start(list[i], { [w.name]: w, nino: null }, true) }
	/** Moves the mouth of whoever has the word. */
	function speak(boy) {
		const l = run?.lines[run.i], w = l && (l.who === 'nino' ? boy : run.at[l.who]), v = audio.mouth(), open = v < 0 ? Math.max(0, Math.sin(now * 17) * 0.5 + Math.sin(now * 29) * 0.4) : v
		for (const o of moving) if (o !== w) { o.mouth *= 0.6; o.talking = false; if (o.mouth < 0.01) { o.mouth = 0; moving.delete(o) } }
		if (w) { moving.add(w); w.talking = true; w.mouth += (open - w.mouth) * 0.55 }
	}
	const moving = new Set()
	return { bark, speak, step, ask, stop, label: (w) => { const [name, trade] = title(w.name); return `Hablar con ${trade ? trade.replace(/^el /, 'el ') : name.replace(/^El /, 'el ').replace(/^La /, 'la ')}` } }
}
