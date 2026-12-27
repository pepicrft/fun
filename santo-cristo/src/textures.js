import * as THREE from 'three'
import { random } from './hair.js'

const canvas = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c }
function texture(c, srgb = false) {
	const t = new THREE.CanvasTexture(c)
	t.wrapS = t.wrapT = THREE.RepeatWrapping
	t.anisotropy = 8
	if (srgb) t.colorSpace = THREE.SRGBColorSpace
	return t
}

// ------------------------------------------------------------------ gold embroidery

function taper(g, pts, w0, w1) {
	g.beginPath()
	const L = [], R = []
	for (let i = 0; i < pts.length; i++) {
		const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]
		const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, w = (w0 + ((w1 - w0) * i) / (pts.length - 1)) / 2
		L.push([pts[i][0] - (dy / l) * w, pts[i][1] + (dx / l) * w]); R.unshift([pts[i][0] + (dy / l) * w, pts[i][1] - (dx / l) * w])
	}
	;[...L, ...R].forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p)))
	g.closePath(); g.fill()
}

function leaf(g, x, y, a, l, w = l * 0.34) {
	g.save(); g.translate(x, y); g.rotate(a)
	g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(l * 0.3, -w * 1.2, l * 0.75, -w * 0.8, l, 0); g.bezierCurveTo(l * 0.7, w * 0.35, l * 0.3, w * 0.6, 0, 0); g.fill()
	g.restore()
}

/** Acanthus scroll: a spiral with leaves on its outer side and a flower at its eye. */
function scroll(g, x, y, a, size, turn, w, flower = true) {
	const pts = []; let ang = a, px = x, py = y
	const n = 64
	for (let i = 0; i <= n; i++) {
		pts.push([px, py])
		const u = i / n, k = turn * (0.018 + 0.17 * u * u)
		ang += k; const st = size * 0.036 * (1 - 0.45 * u)
		px += Math.cos(ang) * st; py += Math.sin(ang) * st
		if (i % 9 === 5 && i < 56) { const s = size * (0.24 - 0.12 * u); leaf(g, px, py, ang - turn * 0.75, s); if (i % 18 === 5) leaf(g, px, py, ang + turn * 0.9, s * 0.7) }
	}
	taper(g, pts, w, w * 0.35)
	if (flower) rosette(g, px, py, size * 0.095)
	return [px, py]
}

function rosette(g, x, y, r) {
	for (let i = 0; i < 6; i++) { g.beginPath(); g.arc(x + Math.cos((i * Math.PI) / 3) * r * 0.62, y + Math.sin((i * Math.PI) / 3) * r * 0.62, r * 0.42, 0, 7); g.fill() }
	g.save(); g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(x, y, r * 0.3, 0, 7); g.lineWidth = r * 0.12; g.stroke(); g.restore()
}

function palmette(g, x, y, s, n = 7) { for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + ((i / (n - 1)) - 0.5) * 2.7; leaf(g, x, y, a, s * (1 - 0.35 * Math.abs(i / (n - 1) - 0.5) * 2), s * 0.17) } }

function star(g, x, y, r, n = 8, inner = 0.38) { g.beginPath(); for (let i = 0; i < n * 2; i++) { const a = (i * Math.PI) / n - Math.PI / 2, k = i % 2 ? r * inner : r; g.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k) } g.closePath(); g.fill() }

function border(g, S, y, h) {
	g.fillRect(0, y, S, h * 0.07); g.fillRect(0, y + h * 0.93, S, h * 0.07)
	const step = S / 14
	for (let i = 0; i < 14; i++) {
		const x = (i + 0.5) * step, up = i % 2 ? 1 : -1
		scroll(g, x - step * 0.45, y + h * (0.5 + 0.12 * up), up * 0.5, step * 0.68, -up, h * 0.07, false)
		g.beginPath(); g.arc(x + step * 0.42, y + h * 0.5, h * 0.09, 0, 7); g.fill()
	}
}

/** Draws half of the design; x = 0 is the centre front and the skirt mirrors it. */
const DESIGNS = {
	arbol(g, S) {
		const k = S / 1000
		border(g, S, 868 * k, 92 * k)
		taper(g, [[0, 860 * k], [4 * k, 640 * k], [0, 420 * k], [3 * k, 200 * k], [0, 90 * k]], 26 * k, 12 * k)
		star(g, 0, 400 * k, 62 * k, 12, 0.42); palmette(g, 0, 128 * k, 88 * k, 9); palmette(g, 0, 640 * k, 84 * k, 7)
		scroll(g, 0, 820 * k, -0.35, 300 * k, -1, 17 * k); scroll(g, 0, 700 * k, -0.95, 330 * k, 1, 17 * k)
		scroll(g, 0, 560 * k, -0.25, 265 * k, -1, 15 * k); scroll(g, 0, 380 * k, -1.0, 285 * k, 1, 15 * k)
		scroll(g, 0, 250 * k, -0.35, 190 * k, -1, 12 * k)
		scroll(g, 285 * k, 800 * k, -0.6, 270 * k, -1, 14 * k); scroll(g, 300 * k, 560 * k, -0.9, 230 * k, 1, 13 * k); scroll(g, 270 * k, 330 * k, 0.1, 190 * k, -1, 11 * k)
		scroll(g, 540 * k, 780 * k, -0.9, 270 * k, 1, 14 * k); scroll(g, 540 * k, 520 * k, -0.5, 200 * k, -1, 11 * k)
		scroll(g, 760 * k, 800 * k, -0.8, 230 * k, -1, 13 * k); palmette(g, 760 * k, 420 * k, 60 * k); palmette(g, 500 * k, 200 * k, 52 * k)
	},
	cenefa(g, S) {
		const k = S / 1000
		border(g, S, 850 * k, 110 * k)
		for (let i = 0; i < 6; i++) { const x = i * 200 * k; taper(g, [[x, 850 * k], [x, 700 * k]], 12 * k, 6 * k); palmette(g, x, 715 * k, 78 * k, 9); scroll(g, x, 835 * k, -0.7, 135 * k, 1, 11 * k); if (i) { g.save(); g.translate(2 * x, 0); g.scale(-1, 1); scroll(g, x, 835 * k, -0.7, 135 * k, 1, 11 * k); g.restore() } }
		for (let r = 0; r < 6; r++) for (let i = 0; i < 9; i++) star(g, (i * 125 + (r % 2) * 62) * k, (80 + r * 92) * k, 13 * k, 6)
	},
	custodia(g, S) {
		const k = S / 1000
		border(g, S, 880 * k, 80 * k)
		for (let i = 0; i < 48; i++) { const a = (i / 48) * Math.PI * 2, r1 = (i % 2 ? 265 : 215) * k; taper(g, [[Math.cos(a) * 112 * k, 430 * k + Math.sin(a) * 112 * k], [Math.cos(a) * r1, 430 * k + Math.sin(a) * r1]], 14 * k, 3 * k) }
		g.lineWidth = 16 * k; g.beginPath(); g.arc(0, 430 * k, 98 * k, 0, 7); g.stroke()
		g.font = `600 ${98 * k}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle'
		g.fillRect(-9 * k, 368 * k, 18 * k, 124 * k); g.fillRect(-46 * k, 402 * k, 92 * k, 18 * k)
		scroll(g, 0, 850 * k, -0.5, 290 * k, -1, 16 * k); scroll(g, 300 * k, 820 * k, -0.9, 290 * k, 1, 15 * k); scroll(g, 560 * k, 820 * k, -0.7, 260 * k, -1, 14 * k)
		scroll(g, 330 * k, 420 * k, -0.9, 230 * k, 1, 12 * k); scroll(g, 800 * k, 820 * k, -1, 230 * k, 1, 13 * k)
		for (let i = 0; i < 16; i++) star(g, (380 + ((i * 151) % 600)) * k, (90 + ((i * 97) % 380)) * k, 11 * k, 6)
	},
	liso(g, S) { const k = S / 1000; g.fillRect(0, 925 * k, S, 9 * k); g.fillRect(0, 950 * k, S, 16 * k) }
}

export function embroidery({ design, fabric, thread, cloth }) {
	const S = 2048, m = canvas(S), g = m.getContext('2d')
	g.fillStyle = g.strokeStyle = '#fff'
	DESIGNS[design](g, S)
	// Stitch relief: the mask is padded, then crossed by satin stitch lines.
	const relief = canvas(S), r = relief.getContext('2d')
	r.fillStyle = '#4a4a4a'; r.fillRect(0, 0, S, S)
	const rnd = random(5), weave = r.getImageData(0, 0, S, S)
	for (let y = 0, i = 0; y < S; y++) for (let x = 0; x < S; x++, i += 4) {
		const w = cloth === 'velvet' ? rnd() * 16 : ((x >> 1) + (y >> 1)) % 2 ? 16 : 0
		weave.data[i] = weave.data[i + 1] = weave.data[i + 2] = 62 + w
	}
	r.putImageData(weave, 0, 0)
	const stitch = canvas(S), s = stitch.getContext('2d')
	s.filter = 'blur(5px)'; s.drawImage(m, 0, 0); s.filter = 'blur(1.5px)'; s.globalAlpha = 0.6; s.drawImage(m, 0, 0); s.filter = 'none'; s.globalAlpha = 1
	s.globalCompositeOperation = 'source-atop'; s.strokeStyle = 'rgba(0,0,0,.36)'; s.lineWidth = 2
	s.beginPath(); for (let x = -S; x < S; x += 7) { s.moveTo(x, 0); s.lineTo(x + S, S) } s.stroke()
	r.drawImage(stitch, 0, 0)

	const color = canvas(S), c = color.getContext('2d')
	c.fillStyle = fabric; c.fillRect(0, 0, S, S)
	c.globalAlpha = 0.5; c.shadowColor = '#000'; c.shadowBlur = 14; c.shadowOffsetY = 5; c.drawImage(m, 0, 0); c.shadowColor = 'transparent'; c.globalAlpha = 1
	const t = canvas(S), tg = t.getContext('2d')
	tg.drawImage(m, 0, 0); tg.globalCompositeOperation = 'source-in'; tg.fillStyle = thread; tg.fillRect(0, 0, S, S)
	c.drawImage(t, 0, 0)

	const orm = canvas(S), o = orm.getContext('2d')
	o.fillStyle = cloth === 'velvet' ? 'rgb(0,235,0)' : cloth === 'satin' ? 'rgb(0,110,0)' : 'rgb(0,190,0)'; o.fillRect(0, 0, S, S)
	tg.fillStyle = 'rgb(0,92,235)'; tg.fillRect(0, 0, S, S); o.drawImage(t, 0, 0)
	return { map: texture(color, true), orm: texture(orm), bump: texture(relief) }
}

/** Tulle with flowers and a scalloped edge; alpha in the green channel. */
export function lace() {
	const S = 1024, c = canvas(S), g = c.getContext('2d')
	g.fillStyle = '#000'; g.fillRect(0, 0, S, S)
	g.strokeStyle = 'rgba(255,255,255,.62)'; g.lineWidth = 1.7
	g.beginPath()
	for (let i = -S; i < S * 2; i += 11) { g.moveTo(i, 0); g.lineTo(i + S, S); g.moveTo(i, 0); g.lineTo(i - S, S) }
	g.stroke()
	g.fillStyle = 'rgba(255,255,255,.96)'; g.strokeStyle = '#fff'
	const step = 170
	for (let r = 0; r < 5; r++) for (let q = 0; q < 7; q++) { const x = q * step + ((r % 2) * step) / 2, y = 60 + r * 140; rosette(g, x, y, 34); for (let k = 0; k < 6; k++) leaf(g, x + Math.cos(k * 1.047) * 30, y + Math.sin(k * 1.047) * 30, k * 1.047, 36, 17) }
	for (let q = 0; q < 9; q++) { const x = q * 128; scroll(g, x, 840, -0.5, 120, 1, 11); scroll(g, x + 128, 840, Math.PI + 0.5, 120, -1, 11); rosette(g, x + 64, 905, 30); g.lineWidth = 12; g.beginPath(); g.arc(x + 64, 930, 62, 0, Math.PI); g.stroke(); g.lineWidth = 4; for (let k = 1; k < 9; k++) { const a = (k / 9) * Math.PI; g.beginPath(); g.arc(x + 64 + Math.cos(a) * 74, 930 + Math.sin(a) * 74, 6, 0, 7); g.fill() } }
	g.lineWidth = 7; g.beginPath(); g.moveTo(0, 770); g.lineTo(S, 770); g.stroke()
	// Nothing hangs below the scallops.
	g.globalCompositeOperation = 'destination-in'; g.fillStyle = '#fff'; g.fillRect(0, 0, S, 936); 
	const cut = canvas(S), h = cut.getContext('2d'); h.fillStyle = '#fff'; h.fillRect(0, 0, S, 930); for (let q = 0; q < 9; q++) { h.beginPath(); h.arc(q * 128 + 64, 930, 82, 0, Math.PI); h.fill() }
	const out = canvas(S), o = out.getContext('2d')
	const full = canvas(S), f = full.getContext('2d'); f.fillStyle = '#000'; f.fillRect(0, 0, S, S)
	for (let q = 0; q < 8; q++) { f.strokeStyle = '#fff'; f.lineWidth = 12; f.beginPath(); f.arc(q * 128 + 64, 930, 64, 0, Math.PI); f.stroke() }
	o.fillStyle = '#000'; o.fillRect(0, 0, S, S); o.drawImage(full, 0, 0); o.drawImage(c, 0, 0)
	return texture(out)
}

/** Repoussé relief for discs, plaques and the float's mouldings. */
export function repousse(kind) {
	const S = 1024, c = canvas(S), g = c.getContext('2d')
	g.fillStyle = '#555'; g.fillRect(0, 0, S, S)
	const m = canvas(S), k = m.getContext('2d'); k.fillStyle = k.strokeStyle = '#fff'
	if (kind === 'disc') {
		k.translate(S / 2, S / 2)
		for (let i = 0; i < 8; i++) { k.save(); k.rotate((i * Math.PI) / 4); palmette(k, 0, -150, 200, 7); scroll(k, 0, -120, -0.9, 250, 1, 24, false); k.scale(-1, 1); scroll(k, 0, -120, -0.9, 250, 1, 24, false); k.restore() }
		k.lineWidth = 26; k.beginPath(); k.arc(0, 0, 410, 0, 7); k.stroke(); k.beginPath(); k.arc(0, 0, 80, 0, 7); k.fill()
		for (let i = 0; i < 64; i++) { const a = (i / 64) * Math.PI * 2; k.beginPath(); k.arc(Math.cos(a) * 465, Math.sin(a) * 465, 18, 0, 7); k.fill() }
	} else if (kind === 'inri') {
		k.lineWidth = 26; k.strokeRect(34, 34, S - 68, S - 68)
		k.save(); k.scale(1, 2.6); k.font = '700 250px Georgia, serif'; k.textAlign = 'center'; k.textBaseline = 'middle'; k.fillText('I N R I', S / 2, S / 5.2 + 6); k.restore()
	} else {
		for (let q = 0; q < 4; q++) { const x = q * 256; palmette(k, x + 128, 700, 190, 9); k.save(); scroll(k, x + 128, 800, -0.6, 190, 1, 22); k.translate(2 * x + 256, 0); k.scale(-1, 1); scroll(k, x + 128, 800, -0.6, 190, 1, 22); k.restore(); for (let i = 0; i < 8; i++) { k.beginPath(); k.arc(x + 16 + i * 32, 940, 13, 0, 7); k.arc(x + 16 + i * 32, 80, 13, 0, 7); k.fill() } }
		k.fillRect(0, 890, S, 18); k.fillRect(0, 120, S, 18); k.fillRect(0, 975, S, 20)
	}
	g.filter = 'blur(7px)'; g.drawImage(m, 0, 0); g.filter = 'blur(2px)'; g.globalAlpha = 0.6; g.drawImage(m, 0, 0)
	return texture(c)
}

export function wood() {
	const c = canvas(512, 1024), g = c.getContext('2d'), rnd = random(9)
	g.fillStyle = '#4a2a16'; g.fillRect(0, 0, 512, 1024)
	for (let i = 0; i < 420; i++) { const x = rnd() * 512, a = 6 + rnd() * 12, p = rnd() * 6; g.strokeStyle = rnd() < 0.55 ? `rgba(18,8,3,${0.08 + rnd() * 0.3})` : `rgba(150,92,50,${0.05 + rnd() * 0.2})`; g.lineWidth = 0.6 + rnd() * 2.6; g.beginPath(); for (let y = 0; y <= 1024; y += 16) g.lineTo(x + Math.sin(y * 0.0061359 + p) * a, y); g.stroke() }
	return texture(c, true)
}

/** Diamond lattice of the glass tulips. */
export function lattice() {
	const c = canvas(256), g = c.getContext('2d')
	g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256); g.strokeStyle = '#333'; g.lineWidth = 5; g.beginPath()
	for (let i = -256; i < 512; i += 32) { g.moveTo(i, 0); g.lineTo(i + 256, 256); g.moveTo(i, 0); g.lineTo(i - 256, 256) }
	g.stroke()
	return texture(c)
}
