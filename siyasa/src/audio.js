/** Music, places that sound and one-off noises. Nothing starts before the first tap, as phones demand. */
const LOOPS = ['pueblo', 'valle', 'viento', 'noche', 'fuego', 'agua', 'molino', 'escoba', 'pasos'], ONCE = ['asno', 'cabra', 'gallinas', 'ninos', 'viaje', 'voz-inicio', 'voz-castillo', 'golpe', 'salto', 'barro', 'cesta', 'rotura', 'aleteo']

export function createAudio(sounds) {
	let ctx, master, wind, mouths, on = true, music, playing = '', next = 5
	const bufs = {}, loops = {}
	const ramp = (p, v, t = 0.25) => p.setTargetAtTime(v, ctx.currentTime, t)

	async function start() {
		if (ctx) return ctx.resume()
		// "playback" keeps the sound on when an iPhone's side switch is on silent.
		if (navigator.audioSession) navigator.audioSession.type = 'playback'
		ctx = new AudioContext(); master = ctx.createGain(); master.gain.value = on ? 1 : 0
		const squeeze = ctx.createDynamicsCompressor(); master.connect(squeeze).connect(ctx.destination)
		mouths = ctx.createAnalyser(); mouths.fftSize = 512
		wind = ctx.createBiquadFilter(); wind.type = 'lowpass'; wind.frequency.value = 18000; wind.connect(master)
		music = new Audio(); music.loop = true; music.preload = 'auto'
		const g = ctx.createGain(); g.gain.value = 0; ctx.createMediaElementSource(music).connect(g).connect(master); music.out = g.gain
		// Unlocks the element inside the tap.
		song('calle')
		await ctx.resume()
		await Promise.all([...ONCE, ...LOOPS].map(async (id) => {
			try { bufs[id] = await ctx.decodeAudioData(await (await fetch(`audio/${id}.m4a`)).arrayBuffer()) } catch (e) { console.warn('audio', id, e); return }
			if (LOOPS.includes(id)) loop(id)
		}))
	}
	/** Loops a recording, with its end faded into its beginning so that the seam is not heard. */
	function loop(id) {
		const a = bufs[id], n = Math.floor(ctx.sampleRate * 0.35), skip = 2400, len = a.length - n - skip * 2, b = ctx.createBuffer(a.numberOfChannels, len, a.sampleRate)
		for (let c = 0; c < a.numberOfChannels; c++) { const s = a.getChannelData(c), d = b.getChannelData(c); for (let i = 0; i < len; i++) d[i] = s[i + skip]; for (let i = 0; i < n; i++) { const k = i / n; d[i] = s[i + skip] * Math.sqrt(k) + s[i + skip + len] * Math.sqrt(1 - k) } }
		const src = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner()
		src.buffer = b; src.loop = true; g.gain.value = 0; src.connect(g).connect(p).connect(['pueblo', 'valle', 'noche'].includes(id) ? wind : master); src.start(0, Math.random() * b.duration)
		loops[id] = { g: g.gain, p: p.pan, src }
	}
	function once(id, gain = 1, pan = 0) {
		if (!bufs[id] || !on) return 0
		const s = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner(); s.buffer = bufs[id]; g.gain.value = gain; p.pan.value = pan; s.connect(g).connect(p).connect(master); s.start()
		return bufs[id].duration
	}
	const lines = new Map()
	/** Plays one spoken line. Returns its gain and pan, and a promise for its end, or null while there is no sound. */
	async function voice(id, gain = 1, pan = 0) {
		if (!ctx) return null
		if (!lines.has(id)) lines.set(id, fetch(`audio/v/${id}.m4a`).then((r) => { if (!r.ok) throw new Error(id); return r.arrayBuffer() }).then((b) => ctx.decodeAudioData(b)).catch((e) => { lines.delete(id); console.warn('voz', e); return null }))
		const b = await lines.get(id)
		if (!b) return null
		const s = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner(); s.buffer = b; g.gain.value = gain; p.pan.value = pan; s.connect(mouths); s.connect(g).connect(p).connect(master); s.start()
		ramp(music.out, 0.2, 0.4); clearTimeout(calm); calm = setTimeout(() => ramp(music.out, 0.42, 1.2), b.duration * 1000 + 900)
		return { place(k, side) { ramp(g.gain, k, 0.12); ramp(p.pan, side, 0.12) }, stop() { try { s.stop() } catch { /* already over */ } } }
	}
	const wave = new Float32Array(512)
	/** How loud whoever is speaking sounds right now, from 0 to 1, to move their mouth. */
	function mouth() { if (!mouths || !on) return -1; mouths.getFloatTimeDomainData(wave); let s = 0; for (const v of wave) s += v * v; return Math.min(1, Math.sqrt(s / 512) * 5.5) }
	let calm
	/** Fades from one piece of music to another. */
	function song(id) {
		if (!ctx || playing === id) return
		const first = !playing
		playing = id; ramp(music.out, 0, 0.5)
		const go = () => { if (playing !== id) return; music.src = `audio/musica-${id}.m4a`; music.play().catch(() => {}); ramp(music.out, 0.42, 1.2) }
		first ? go() : setTimeout(go, 1700)
	}
	function speak(id) { const d = once(id, 1.5); if (d) { ramp(music.out, 0.16, 0.3); setTimeout(() => ramp(music.out, 0.42, 1), d * 1000) } return d }

	/** ear: { x, y, z, right: [x, z] }. where: { indoors, high, out, night, speed } from 0 to 1. */
	function step(dt, ear, where) {
		if (!ctx) return
		const day = 1 - where.night, hush = where.indoors ? 0.35 : 1
		const set = (id, v, pan) => { const l = loops[id]; if (!l) return; ramp(l.g, v, 0.2); if (pan !== undefined) ramp(l.p, pan, 0.1) }
		ramp(wind.frequency, where.indoors ? 1400 : 18000, 0.2)
		set('pueblo', 0.34 * day * (1 - where.out) * hush); set('valle', 0.3 * day * (0.35 + 0.65 * where.out) * hush); set('viento', 0.55 * where.high * hush + 0.02); set('noche', 0.42 * where.night * hush)
		set('pasos', where.speed > 0.4 ? Math.min(0.75, 0.25 + where.speed * 0.13) : 0)
		if (loops.pasos) loops.pasos.src.playbackRate.value = 0.55 + Math.min(4, where.speed) * 0.13
		const near = {}
		for (const s of sounds) {
			const dx = s.x - ear.x, dz = s.z - ear.z, d = Math.hypot(dx, dz, (s.y - ear.y) * 2), k = Math.max(0, 1 - d / s.reach) ** 2
			if (k > (near[s.id]?.k ?? 0)) near[s.id] = { k, pan: Math.max(-0.8, Math.min(0.8, (dx * ear.right[0] + dz * ear.right[1]) / Math.max(1.5, d))) }
		}
		for (const id of ['fuego', 'agua', 'molino', 'escoba']) set(id, (near[id]?.k ?? 0) * (id === 'agua' ? 0.8 : 0.9), near[id]?.pan ?? 0)
		if ((next -= dt) < 0) {
			next = 4 + Math.random() * 7
			const can = ['asno', 'cabra', 'gallinas', 'ninos'].filter((id) => near[id]?.k > 0.03 && (day > 0.5 || id === 'asno'))
			if (can.length) { const id = can[(Math.random() * can.length) | 0]; once(id, Math.min(0.7, 0.12 + near[id].k), near[id].pan) }
		}
	}
	function mute(v) { on = !v; if (ctx) ramp(master.gain, on ? 1 : 0, 0.08) }
	addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) { ctx.suspend(); music.pause() } else { ctx.resume(); if (playing) music.play().catch(() => {}) } })
	return { mouth, voice, start, step, once, song, speak, mute }
}
