import * as THREE from 'three'
import { createWorld } from '../src/world.js'
import { DEFAULTS, PRESETS } from '../src/options.js'
const W = 1080, H = 1920, FPS = 30
const out = document.querySelector('#out'), g = out.getContext('2d')
const P = (l) => ({ ...DEFAULTS, ...PRESETS.find((p) => p.label === l).set })
const D = DEFAULTS, ST = { ...D, escena: 'estudio', luces: 'si' }
const cl = (x) => Math.min(1, Math.max(0, x)), ez = (x) => { x = cl(x); return x * x * (3 - 2 * x) }, mix = (a, b, u) => a + (b - a) * u
// Camera poses: target, azimuth and elevation in degrees, distance.
const cam = (a, b, u) => ({ at: a.at.map((v, i) => mix(v, b.at[i], u)), az: mix(a.az, b.az, u), el: mix(a.el, b.el, u), d: mix(a.d, b.d, u) })
const pose = (at, az, el, d) => ({ at, az, el, d })
const FACE = [0, 1.73, 0.02], SK = [0, 0.92, 0], ALL = [0, 1.06, 0], LOW = [0, 0.94, 0]
const O = 0.15, END = window.END // voice offset
const F = (o) => ({ ...D, ...o })
const HAIR = ['De la talla', 'Melena larga', 'Rizado', 'Recogido'], COL = ['#6d0614', '#3a1260', '#0b3a26', '#ece4d2']
// Each shot moves one camera; its steps change the figure on the spoken word: [time, state, selected control].
const SHOTS = [
	{ a: pose(FACE, -30, 4, 2.15), b: pose(FACE, 0, -8, 2.4), s: [[0, ST]] },
	{ a: pose([0, 1.2, 0], 58, -6, 5.6), b: pose(ALL, -10, -5, 7.4), s: [[2.1, D]] },
	{ a: pose(ALL, -46, -3, 6.8), b: pose(ALL, 44, -3, 6.8), s: [[6.86, F({ escena: 'templo' })]] },
	{ a: pose(FACE, 16, -4, 2.4), b: pose(FACE, -16, -4, 2.25), ui: { chips: HAIR }, s: [[9.7, D, 0], [10.09, F({ pelo: 'larga' }), 1], [11.53, F({ pelo: 'rizado', peloColor: '#5a3219' }), 2], [12.97, F({ pelo: 'recogido' }), 3]] },
	{ a: pose(SK, -20, 0, 3.2), b: pose(SK, 12, 0, 3.0), ui: { colors: COL }, s: [[15.0, D, 0], [16.2, F({ telaColor: COL[1] }), 1], [16.65, F({ telaColor: COL[2] }), 2], [17.13, F({ telaColor: COL[3] }), 3]] },
	{ a: pose([0, 0.93, 0], -10, 2, 2.35), b: pose([0, 0.93, 0], 10, 2, 2.15), ui: { chips: ['Cenefa', 'Custodia', 'Árbol de la vida'] }, s: [[17.74, F({ telaColor: COL[3], bordado: 'custodia' }), 1], [18.29, D, 2]] },
	{ a: pose(ALL, 14, -4, 7.3), b: pose(ALL, -14, -4, 7.0), ui: { chips: ['Noche', 'Día', 'La Asunción'] }, s: [[19.1, P('Viernes Santo'), 0], [20.09, P('Floración'), 1], [21.05, P('Nipis de Manila'), 2]] },
	{ a: pose(LOW, -16, -5, 6.9), b: pose(LOW, 10, -5, 7.2), big: true, s: [[22.93, ST]] },
	{ a: pose(LOW, 10, -4, 6.9), b: pose(LOW, -6, -4, 6.6), big: true, s: [[24.8, P('Luto')], [25.15, F({ pelo: 'larga', telaColor: '#10224f', flores: 'blancas', corona: 'oro' })]] },
	{ a: pose(LOW, -6, -4, 6.6), b: pose(LOW, -4, -4, 6.5), ui: { buttons: ['Guardar foto', 'Copiar enlace'] }, s: [[25.6, F({ pelo: 'larga', telaColor: '#10224f', flores: 'blancas', corona: 'oro' }), -1], [26.25, F({ pelo: 'larga', telaColor: '#10224f', flores: 'blancas', corona: 'oro' }), 0], [26.85, F({ pelo: 'larga', telaColor: '#10224f', flores: 'blancas', corona: 'oro' }), 1]] },
	{ a: pose(LOW, -22, -5, 6.6), b: pose(LOW, 8, -5, 7.4), big: true, s: [[28.13, ST]] }
]
for (const S of SHOTS) for (const k of S.s) if (k[0]) k[0] += O
const FLASH = 26.29 + O
let w, last = null
const sh = (c, b) => { g.shadowColor = c; g.shadowBlur = b }
function caption(t) {
	const i = CAP.findLastIndex((c) => c[0][0][1] + O - 0.04 <= t); if (i < 0) return
	const c = CAP[i], t0 = c[0][0][1] + O - 0.04, pop = 0.9 + 0.1 * ez((t - t0) / 0.12), size = c.flat().length > 7 ? 86 : 98
	g.save(); g.translate(W / 2, 300); g.scale(pop, pop); g.font = `700 ${size}px "Alegreya Sans"`; g.textAlign = 'left'; g.lineJoin = 'round'
	c.forEach((line, l) => {
		const sp = g.measureText(' ').width, ws = line.map((x) => g.measureText(x[0]).width); let x = -(ws.reduce((a, b) => a + b, 0) + sp * (line.length - 1)) / 2
		line.forEach((k, j) => { const on = t >= k[1] + O - 0.03 && t < (line[j + 1]?.[1] ?? c[l + 1]?.[0][1] ?? k[2] + 0.25) + O - 0.03; sh('rgba(0,0,0,.8)', 22); g.strokeStyle = 'rgba(20,6,9,.85)'; g.lineWidth = 12; const y = l * size * 1.04; g.strokeText(k[0], x, y); g.shadowBlur = 0; g.fillStyle = on ? '#ffc94d' : '#fff8ee'; g.fillText(k[0], x, y); x += ws[j] + sp })
	})
	g.restore()
}
const box = (x, y, ww, h, r, c) => { g.fillStyle = c; g.beginPath(); g.roundRect(x, y, ww, h, r); g.fill() }
function controls(ui, steps, t) {
	const k = steps.findLastIndex((s) => s[0] <= t), sel = steps[k][2], y = 1290, h = 92, gap = 14; let at = []
	g.font = '700 38px "Alegreya Sans"'; g.textAlign = 'center'
	if (ui.colors) {
		const d = 104, tot = ui.colors.length * d + (ui.colors.length - 1) * 34; box((W - tot) / 2 - 36, y - 82, tot + 72, 164, 36, 'rgba(29,10,14,.92)')
		ui.colors.forEach((c, i) => { const x = (W - tot) / 2 + d / 2 + i * (d + 34); at.push([x, y]); g.fillStyle = c; g.beginPath(); g.arc(x, y, d / 2, 0, 7); g.fill(); g.lineWidth = 2; g.strokeStyle = 'rgba(255,255,255,.35)'; g.stroke(); if (i === sel) { g.lineWidth = 7; g.strokeStyle = '#e8b45a'; g.beginPath(); g.arc(x, y, d / 2 + 11, 0, 7); g.stroke() } })
	} else {
		const items = ui.chips ?? ui.buttons, ws = items.map((s) => g.measureText(s).width + 52), tot = ws.reduce((a, b) => a + b, 0) + gap * (items.length - 1); let x = (W - tot) / 2
		box(x - 22, y - h / 2 - 22, tot + 44, h + 44, 34, 'rgba(29,10,14,.92)')
		items.forEach((s, i) => { const on = ui.buttons ? i === 0 || i === sel : i === sel; box(x, y - h / 2, ws[i], h, 20, on ? (ui.buttons && i === 0 ? '#e8b45a' : '#f7ece0') : 'rgba(247,236,224,.12)'); g.fillStyle = on ? '#2a0d12' : '#f7ece0'; g.fillText(s, x + ws[i] / 2, y + 13); at.push([x + ws[i] / 2, y]); x += ws[i] + gap })
	}
	// The finger travels to the next control and lands exactly on the change.
	const here = at[sel] ?? [W * 0.72, y + 210], nx = steps[k + 1], u = nx ? ez((t - (nx[0] - 0.32)) / 0.3) : 0, to = nx ? at[nx[2]] : here
	const fx = mix(here[0], to[0], u) + 16, fy = mix(here[1], to[1], u) + 58, press = sel >= 0 ? cl((t - steps[k][0]) / 0.4) : 1
	if (press < 1) { g.lineWidth = 8 * (1 - press); g.strokeStyle = `rgba(255,255,255,${1 - press})`; g.beginPath(); g.arc(here[0] + 16, here[1] + 58, 34 + 74 * press, 0, 7); g.stroke() }
	sh('rgba(0,0,0,.5)', 18); g.fillStyle = 'rgba(255,255,255,.86)'; g.beginPath(); g.arc(fx, fy, 30 - 7 * Math.sin(Math.min(1, press * 2) * Math.PI), 0, 7); g.fill(); g.shadowBlur = 0
}
function chip(y, size) {
	const text = 'fun.pepicrft.me/santo-cristo'; g.font = `700 ${size}px "Alegreya Sans"`; g.textAlign = 'center'
	const ww = g.measureText(text).width + size * 1.1, h = size * 1.75; box((W - ww) / 2, y - h / 2, ww, h, size * 0.38, '#f7ece0'); g.fillStyle = '#6d0614'; g.fillText(text, W / 2, y + size * 0.3)
}
window.shot = async (n) => {
	const t = n / FPS, i = SHOTS.findLastIndex((s) => s.s[0][0] <= t + 1e-6), S = SHOTS[i], t0 = S.s[0][0], e = SHOTS[i + 1]?.s[0][0] ?? END, u = (t - t0) / (e - t0)
	const st = S.s.findLast((s) => s[0] <= t + 1e-6)[1]
	if (st !== last) { last = st; await w.apply(st); w.renderer.shadowMap.needsUpdate = true }
	const c = cam(S.a, S.b, i === SHOTS.length - 1 ? 1 - (1 - u) ** 2 : u), az = c.az * Math.PI / 180, el = c.el * Math.PI / 180, at = new THREE.Vector3(...c.at)
	w.camera.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(c.d).add(at); w.camera.lookAt(at); w.camera.updateMatrixWorld()
	w.render(); g.drawImage(document.querySelector('#gl'), 0, 0, W, H)
	const top = g.createLinearGradient(0, 0, 0, 640); top.addColorStop(0, 'rgba(12,4,6,.7)'); top.addColorStop(1, 'rgba(12,4,6,0)'); g.fillStyle = top; g.fillRect(0, 0, W, 640)
	const bot = g.createLinearGradient(0, 1180, 0, H); bot.addColorStop(0, 'rgba(12,4,6,0)'); bot.addColorStop(1, 'rgba(12,4,6,.75)'); g.fillStyle = bot; g.fillRect(0, 1180, W, H - 1180)
	if (S.ui) controls(S.ui, S.s, t)
	chip(1480, S.big ? 74 + 4 * Math.sin((t - t0) * 5) : 54)
	if (t >= FLASH && t < FLASH + 0.35) { g.fillStyle = `rgba(255,255,255,${0.9 * (1 - (t - FLASH) / 0.35)})`; g.fillRect(0, 0, W, H) }
	if (t < 30.57 + O + 0.35) caption(t)
	else { g.globalAlpha = ez((t - 31.07) / 0.25); g.font = '700 116px "Alegreya Sans"'; g.textAlign = 'center'; sh('rgba(0,0,0,.8)', 22); g.fillStyle = '#ffc94d'; g.fillText('¡Haz el tuyo!', W / 2, 330); g.shadowBlur = 0; g.globalAlpha = 1 }
	const f = ez((t - (END - 0.35)) / 0.35); if (f) { g.fillStyle = `rgba(12,4,6,${f})`; g.fillRect(0, 0, W, H) }
	const blob = await new Promise((r) => out.toBlob(r, 'image/jpeg', 0.95))
	await fetch('/frame/' + n, { method: 'POST', body: blob })
}
;(async () => {
	await document.fonts.load('700 80px "Alegreya Sans"', 'áñ¡')
	w = await createWorld(document.querySelector('#gl'), './', () => {})
	w.setInset({ top: 0, right: 0, bottom: 0 })
	w.renderer.setPixelRatio(1); w.renderer.setSize(W, H, false); w.composer.setPixelRatio(1); w.composer.setSize(W, H)
	w.camera.clearViewOffset(); w.camera.aspect = W / H; w.camera.fov = 28; w.camera.updateProjectionMatrix()
	w.renderer.shadowMap.autoUpdate = false
	window.ready = true
	const q = new URLSearchParams(location.search), list = q.get('frames') ? q.get('frames').split(',').map(Number) : Array.from({ length: Math.round(END * FPS) }, (_, i) => i).filter((i) => i % +(q.get('of') ?? 1) === +(q.get('part') ?? 0))
	for (const n of list) await window.shot(n)
	await fetch('/done', { method: 'POST' })
})().catch((e) => fetch('/fail', { method: 'POST', body: e.stack }))
