// Renders the Reel frame by frame and posts every frame to serve.cjs.
import { createScene } from '../src/scene.js'
import { CAPTIONS } from './captions.js'
import { STYLES } from '../src/city.js'

const W = 1080, H = 1920, FPS = 30, END = 32, O = 0.1 // O: when the voice starts
const g = document.querySelector('#out').getContext('2d')
const clamp = (x) => Math.min(1, Math.max(0, x)), ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x) }, mix = (a, b, u) => a + (b - a) * u
const INK = '#2b211c', CREAM = '#fffaf0', RED = '#c8492f', GOLD = '#ffc94d', URL_TEXT = 'fun.pepicrft.me/crece-cieza'
const COLORS = ['#d98a5f', '#e9d3a8', '#f590b0', '#c99a5b'], RING = ['#ffb48a', '#ffe9c4', '#ff9dbb', '#f3c878']

// What the finger draws: [style, height, radius, from, to, ...corners]. Points are map metres.
const STROKES = [
	[0, 4, 110, 8.45, 11.3, [760, -330], [960, -250], [1090, -130]],
	[1, 8, 130, 11.75, 13.55, [900, 500], [1080, 560], [1280, 700]],
	[2, 4, 150, 13.75, 15.45, [-1463, -326], [-1244, -323], [-1289, -537]],
	[3, 5, 110, 15.85, 17.75, [-380, 1270], [-200, 1400], [-60, 1420]],
	[0, 4, 190, 19.35, 20.5, [1700, 450], [2100, 560], [2450, 480]],
	[1, 9, 200, 20.5, 21.3, [2450, 480], [2700, 250], [2650, -200]],
	[2, 4, 240, -1, -1, [2500, 900], [2250, 1300], [1900, 1650]], // drawn between two shots
].map(([style, level, r, from, to, ...corners]) => ({ style, level, r, from: from + O, to: to + O, points: line(corners) }))
STROKES[6].from = STROKES[6].to = 21.3 + O

function line(corners) {
	const out = []
	for (let k = 1; k < corners.length; k++) {
		const [a, b] = [corners[k - 1], corners[k]], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 30)
		for (let i = k > 1 ? 1 : 0; i <= n; i++) out.push({ x: mix(a[0], b[0], i / n), z: mix(a[1], b[1], i / n) })
	}
	return out
}
const STEPS = STROKES.flatMap((s) => s.points.map((p, i) => ({ s, p, before: s.points[Math.max(0, i - 1)], at: mix(s.from, s.to, i / (s.points.length - 1)) }))).sort((a, b) => a.at - b.at)

// Each shot moves the camera between two views [x, z, distance, azimuth, polar]. ui: which row of buttons shows.
const SHOTS = [
	{ t: 0, a: [-300, 100, 620, 0.1, 1.12], b: [60, 260, 7400, 0.62, 1.12], fly: true },
	{ t: 3.3, a: [-590, 190, 250, 0.25, 1.1], b: [-590, 190, 215, 0.8, 1.02] },
	{ t: 4.75, a: [150, 250, 520, -0.5, 0.95], b: [430, -150, 420, -0.15, 1.02] },
	{ t: 7.05, a: [960, -170, 900, 0.75, 0.95], b: [960, -170, 540, 0.42, 1.02], ui: 'styles', pick: 0 },
	{ t: 11.45, a: [1090, 600, 700, 0.75, 1.0], b: [1090, 600, 590, 0.45, 1.06], ui: 'styles', pick: 1 },
	{ t: 13.6, a: [-1290, -420, 800, 2.45, 1.02], b: [-1290, -420, 640, 2.7, 1.1], ui: 'styles', pick: 2 },
	{ t: 15.62, a: [-230, 1350, 560, 0.05, 0.98], b: [-230, 1350, 490, 0.36, 1.03], ui: 'styles', pick: 3 },
	{ t: 18.0, a: [1950, 350, 1500, 0.95, 1.12], b: [2230, 260, 2300, 0.75, 1.04], ui: 'styles', pick: 1 },
	{ t: 21.3, a: [2200, 330, 1350, 0.5, 1.08], b: [2200, 330, 1100, 0.85, 1.1], ui: 'lights' },
	{ t: 24.45, a: [950, 300, 6800, 0.35, 1.13], b: [950, 300, 8000, 0.62, 1.13], big: true },
	{ t: 27.55, a: [1000, -100, 980, 0.2, 1.1], b: [1000, -160, 760, 0.42, 1.1], ui: 'share', light: 'tarde' },
	{ t: 29.95, a: [950, 250, 6400, 0.3, 1.12], b: [950, 250, 8300, 0.55, 1.12], big: true, end: true },
]
for (const s of SHOTS) if (s.t) s.t += O
const LIGHT_CUES = [[21.3 + O, 'dia'], [22.44 + O, 'tarde'], [23.56 + O, 'noche'], [24.45 + O, 'dia']]
const SHARE = 27.85 + O

let world, done = 0
const shadow = (c, b) => { g.shadowColor = c; g.shadowBlur = b }
const font = (size, weight = 700) => { g.font = `${weight} ${size}px "Alegreya Sans"` }
const box = (x, y, w, h, r, c) => { g.fillStyle = c; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill() }

function caption(t) {
	const c = CAPTIONS[Math.max(0, CAPTIONS.findLastIndex((c) => c[0][0][1] + O - 0.04 <= t))], t0 = c[0][0][1] + O - 0.04, pop = c === CAPTIONS[0] ? 1 : 0.9 + 0.1 * ease((t - t0) / 0.12), size = c.flat().length > 6 ? 92 : 108
	g.save(); g.translate(W / 2, 330); g.scale(pop, pop); font(size, 900); g.textAlign = 'left'; g.lineJoin = 'round'
	const space = g.measureText(' ').width
	c.forEach((words, l) => {
		const widths = words.map((w) => g.measureText(w[0]).width)
		let x = -(widths.reduce((a, b) => a + b, 0) + space * (words.length - 1)) / 2
		const y = l * size * 1.04
		words.forEach((w, j) => {
			const next = words[j + 1]?.[1] ?? c[l + 1]?.[0][1] ?? w[2] + 0.25
			shadow('rgba(0,0,0,.55)', 24); g.strokeStyle = INK; g.lineWidth = 16; g.strokeText(w[0], x, y)
			shadow('transparent', 0); g.fillStyle = t >= w[1] + O - 0.03 && t < next + O - 0.03 ? GOLD : CREAM; g.fillText(w[0], x, y)
			x += widths[j] + space
		})
	})
	g.restore()
}

/** A row of buttons like the ones in the app. Returns the centre of each. */
function row(items, on, y = 1370) {
	font(42); g.textAlign = 'center'
	const pad = items.length > 3 ? 54 : 74, dots = items.length > 3, wide = items.map((s) => g.measureText(s).width + pad + (dots ? 34 : 0)), total = wide.reduce((a, b) => a + b, 0)
	let x = (W - total) / 2
	shadow('rgba(0,0,0,.35)', 30); box(x - 12, y - 58, total + 24, 116, 34, CREAM); shadow('transparent', 0)
	return items.map((s, i) => {
		if (i === on) box(x, y - 47, wide[i], 94, 24, items.length === 1 ? RED : INK)
		if (dots) { g.fillStyle = COLORS[i]; g.beginPath(); g.arc(x + 34, y, 14, 0, 7); g.fill() }
		g.fillStyle = i === on ? CREAM : INK; g.fillText(s, x + wide[i] / 2 + (dots ? 14 : 0), y + 14)
		x += wide[i]
		return [x - wide[i] / 2, y]
	})
}

function finger([x, y], press, alpha = 1) {
	g.globalAlpha = alpha
	if (press > 0 && press < 1) { g.lineWidth = 9 * (1 - press); g.strokeStyle = `rgba(255,255,255,${1 - press})`; g.beginPath(); g.arc(x, y, 38 + 80 * press, 0, 7); g.stroke() }
	shadow('rgba(0,0,0,.55)', 24); g.fillStyle = 'rgba(255,255,255,.88)'; g.beginPath(); g.arc(x, y, 35, 0, 7); g.fill()
	shadow('transparent', 0); g.lineWidth = 5; g.strokeStyle = 'rgba(43,33,28,.35)'; g.stroke(); g.globalAlpha = 1
}

function label(y, size) {
	font(size, 900); g.textAlign = 'center'
	const w = g.measureText(URL_TEXT).width + size * 1.2, h = size * 1.8
	shadow('rgba(0,0,0,.35)', 26); box((W - w) / 2, y - h / 2, w, h, size * 0.45, RED); shadow('transparent', 0)
	g.fillStyle = CREAM; g.fillText(URL_TEXT, W / 2, y + size * 0.31)
}

const screen = (p) => { const v = world.camera.position.clone().set(p.x, world.land.height(p.x, p.z) + 4, p.z).project(world.camera); return [((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H] }

/** Draws the buttons and moves the finger: from the button to the map, then along the stroke. */
function controls(shot, t) {
	if (shot.ui === 'styles') {
		const stroke = STROKES.findLast((s) => s.from <= t && s.from >= shot.t) ?? STROKES.find((s) => s.from > t), start = stroke.from
		const at = row(STYLES.map((s) => s.name), stroke.style)
		const button = [at[stroke.style][0], at[stroke.style][1] + 24], tap = Math.max(shot.t + 0.08, start - 0.75)
		const u = clamp((t - stroke.from) / (stroke.to - stroke.from)), k = u * (stroke.points.length - 1), i = Math.floor(k), a = stroke.points[i], b = stroke.points[Math.min(i + 1, stroke.points.length - 1)]
		const point = { x: mix(a.x, b.x, k - i), z: mix(a.z, b.z, k - i) }, onMap = screen(point), go = ease((t - tap - 0.12) / Math.max(0.12, start - tap - 0.14))
		const alpha = Math.min(ease((t - tap + 0.45) / 0.25), 1 - ease((t - stroke.to - 0.15) / 0.3))
		if (alpha > 0) finger([mix(button[0], onMap[0], go), mix(button[1], onMap[1], go)], t < start ? (t - tap) / 0.4 : (t - start) / 0.4, alpha)
		return t >= start - 0.1 && t < stroke.to + 0.1 ? { point, stroke } : null
	}
	if (shot.ui === 'lights') {
		const i = LIGHT_CUES.findLastIndex((c) => c[0] <= t + 1e-6), at = row(['Día', 'Atardecer', 'Noche'], i), next = LIGHT_CUES[i + 1]
		const u = i < 2 ? ease((t - next[0] + 0.4) / 0.36) : 0, to = at[Math.min(2, i + 1)]
		finger([mix(at[i][0], to[0], u), mix(at[i][1], to[1], u) + 54], (t - LIGHT_CUES[i][0]) / 0.4)
	}
	if (shot.ui === 'share') {
		const [at] = row(['Compartir'], 0), u = ease((t - SHARE + 0.4) / 0.36)
		finger([mix(W * 0.72, at[0], u), mix(1650, at[1] + 54, u)], (t - SHARE) / 0.4, ease((t - shot.t) / 0.15))
	}
	return null
}

async function render(n) {
	const t = n / FPS, i = SHOTS.findLastIndex((s) => s.t <= t + 1e-6), shot = SHOTS[i], u = (t - shot.t) / ((SHOTS[i + 1]?.t ?? END) - shot.t)
	for (; done < STEPS.length && STEPS[done].at <= t + 1e-6; done++) {
		const { s, p, before, at } = STEPS[done]
		world.stroke(before, p, s, (d) => at + (d / s.r) * 0.35)
	}
	const light = shot.light ?? (LIGHT_CUES.findLast((c) => c[0] <= t + 1e-6)?.[1] ?? 'dia')
	if (light !== world.light) world.setLight(light)
	// Pulling back at a steady rate means multiplying the distance, not adding to it.
	const k = shot.fly ? ease(u * 1.05) : shot.big ? 1 - (1 - u) ** 2 : ease(u) * 0.35 + u * 0.65, v = shot.a.map((x, j) => mix(x, shot.b[j], k))
	if (shot.fly) { v[2] = shot.a[2] * (shot.b[2] / shot.a[2]) ** k; const s = (v[2] - shot.a[2]) / (shot.b[2] - shot.a[2]); v[0] = mix(shot.a[0], shot.b[0], s); v[1] = mix(shot.a[1], shot.b[1], s) }
	world.setView({ x: v[0], z: v[1], d: v[2], az: v[3], pol: v[4] })
	world.time = t
	// Wait for the sharp photo of what this frame looks at.
	const { detail, camera } = world, lean = Math.min(0.2, 260 / v[2])
	do {
		detail.update(mix(v[0], camera.position.x, lean), mix(v[1], camera.position.z, lean), v[2], 0)
		await new Promise((r) => setTimeout(r, detail.loading.size ? 15 : 0))
	} while (detail.loading.size || detail.ready.length)
	for (const s of detail.slots) if (s.z > 0) s.z = 1
	world.showRing(null)
	camera.updateMatrixWorld()
	g.clearRect(0, 0, W, H)
	const mark = controls(shot, t)
	if (mark) world.showRing(mark.point, mark.stroke.r, RING[mark.stroke.style])
	world.frame(0)
	g.drawImage(world.renderer.domElement, 0, 0, W, H)
	const top = g.createLinearGradient(0, 0, 0, 620); top.addColorStop(0, 'rgba(20,34,60,.28)'); top.addColorStop(1, 'rgba(20,34,60,0)'); g.fillStyle = top; g.fillRect(0, 0, W, 620)
	controls(shot, t)
	const beat = 0.5 + 0.5 * Math.cos((t / 0.577) * Math.PI * 2)
	label(shot.big ? 1395 : 1520, shot.big ? 68 + 3 * beat : 50)
	font(27); g.textAlign = 'center'; shadow('rgba(0,0,0,.7)', 10); g.fillStyle = CREAM; g.fillText('Datos: Catastro · PNOA © IGN · © OpenStreetMap', W / 2, shot.big ? 1500 : 1600); shadow('transparent', 0)
	if (shot.end) {
		const p = ease((t - shot.t) / 0.18)
		g.save(); g.translate(W / 2, 400); g.scale(0.8 + 0.2 * p, 0.8 + 0.2 * p); g.globalAlpha = p; g.lineJoin = 'round'; g.textAlign = 'center'
		;[['Haz crecer', 0], ['tu Cieza', 150]].forEach(([s, y]) => { font(160, 900); shadow('rgba(0,0,0,.5)', 26); g.strokeStyle = INK; g.lineWidth = 20; g.strokeText(s, 0, y); shadow('transparent', 0); g.fillStyle = y ? GOLD : CREAM; g.fillText(s, 0, y) })
		g.restore()
	} else caption(t)
	const blob = await new Promise((r) => g.canvas.toBlob(r, 'image/jpeg', 0.95))
	await fetch('/frame/' + n, { method: 'POST', body: blob })
}

(async () => {
	await Promise.all([document.fonts.load('900 80px "Alegreya Sans"', 'áñ¡'), document.fonts.load('700 80px "Alegreya Sans"', 'áñ¡')])
	world = await createScene(document.querySelector('#gl'))
	world.controls.minDistance = 50; world.controls.maxDistance = 12000; world.controls.enableDamping = false; world.simple = 4000
	Object.assign(world.scene.fog, { near: 6500, far: 24000 })
	const q = new URLSearchParams(location.search), [from, to] = (q.get('range') ?? `0,${END * FPS}`).split(',').map(Number)
	const list = q.get('frames')?.split(',').map(Number) ?? Array.from({ length: to - from }, (_, i) => from + i)
	for (const n of list) await render(n)
	await fetch('/done', { method: 'POST' })
})().catch((e) => fetch('/fail', { method: 'POST', body: e.stack }))
