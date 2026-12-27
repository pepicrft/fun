import { createScene } from './scene.js'
import { STYLES } from './city.js'
import { UNIT, encode, decode } from './link.js'

const $ = (s) => document.querySelector(s)
const canvas = $('#stage'), COLORS = ['#ffb48a', '#ffe9c4', '#ff9dbb', '#f3c878']
const PLACES = [
	['La Atalaya', 637121, 4232262, 10], ['Castillo', 637849, 4232126, 26], ['Siyâsa', 638081, 4232021, 8],
	['Basílica de la Asunción', 637617, 4233267, 40], ['Plaza de Toros', 638850, 4233250, 24], ['Río Segura', 637075, 4234390, 6],
	['Ermita del Santo Cristo', 637730, 4234101, 14], ['El Argaz', 638182, 4232424, 6],
].map(([name, e, n, up]) => ({ name, x: e - 638200, z: 4233500 - n, up }))

let world, tool = 0, last = 0, light = 'dia', live = null, saving
const strokes = []

let toastTimer
function toast(text) { const t = $('#toast'); t.textContent = text; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 3200) }

function link() { return '#' + encode({ seed: world.city.seed, light, view: world.getView(), strokes }) }
function save() { clearTimeout(saving); saving = setTimeout(() => history.replaceState(null, '', location.pathname + location.search + link()), 400) }

/** Replays every stroke. With a duration, the city grows in the order it was drawn. */
let pending = []
function replay(seconds = 0) {
	const total = strokes.reduce((n, s) => n + s.points.length, 0), start = world.time + 0.5
	world.clear()
	pending = strokes.flatMap((s) => s.points.map((p, i) => ({ s, from: s.points[Math.max(0, i - 1)], p })))
	pending.forEach((step, i) => { step.at = start + (i / total) * seconds })
	if (!seconds) advance(Infinity)
	count()
}

/** Draws the replayed steps that are due. Infinity finishes them at once. */
function advance(now) {
	if (!pending.length) return
	let n = 0
	for (; n < pending.length && pending[n].at <= now; n++) {
		const { s, from, p, at } = pending[n]
		world.stroke(from, p, s, (d) => (now === Infinity ? -10 : at + (d / s.r) * 0.5))
	}
	if (n) { pending = pending.slice(n); count() }
}

function count() {
	const { lots } = world.city
	let homes = 0, peach = 0
	for (const l of lots.values()) if (l.style === 2 && !l.houses.length) peach += l.trees.length; else if (l.houses.length) homes++
	const n = (v, one, many) => `${v.toLocaleString('es')} ${v === 1 ? one : many}`
	$('#count').textContent = [homes && n(homes, 'edificio nuevo', 'edificios nuevos'), peach && n(peach, 'melocotonero', 'melocotoneros')].filter(Boolean).join(' · ') || 'Dibuja, incluso fuera del borde'
	$('#undo').disabled = $('#clear').disabled = !strokes.length
}

function setTool(next) {
	tool = next
	if (next >= 0) last = next
	document.querySelectorAll('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tool === String(next)))
	const c = world.controls, look = next === 'look'
	// Drawing uses the left button or one finger. The right button and two fingers always move the view.
	c.mouseButtons = { LEFT: look ? 0 : null, MIDDLE: 1, RIGHT: look ? 2 : 0 }
	c.touches = { ONE: look ? 0 : null, TWO: look ? 2 : 3 }
	canvas.dataset.mode = look ? 'look' : 'draw'
	if (look) world.showRing(null)
}

function setLight(id) {
	light = id
	world.setLight(id)
	document.documentElement.dataset.light = id
	document.querySelectorAll('[data-light-id]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.lightId === id))
}

const radius = () => +$('#size').value
const ringColor = () => (tool === -1 ? '#ff5a4f' : COLORS[tool])

function extend(p) {
	const q = { x: Math.round(p.x / UNIT) * UNIT, z: Math.round(p.z / UNIT) * UNIT }, { points, r } = live, prev = points.at(-1)
	if (prev && Math.hypot(q.x - prev.x, q.z - prev.z) < Math.max(8, r * 0.25)) return
	points.push(q)
	world.stroke(prev ?? q, q, live, (d) => world.time + (d / r) * 0.45)
	count()
}

function finish() {
	if (!live) return
	live = null
	save()
}

function bindCanvas() {
	const down = new Set()
	canvas.addEventListener('pointerdown', (e) => {
		down.add(e.pointerId)
		if (tool === 'look') return
		if (down.size > 1) {
			// A second finger means the first was not a stroke.
			if (live) { strokes.splice(strokes.indexOf(live), 1); const tiny = live.points.length < 4; live = null; if (tiny) replay(); else save() }
			return world.showRing(null)
		}
		if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return
		const p = world.pick(e.clientX, e.clientY)
		advance(Infinity)
		if (!p) return toast('Dibuja sobre la isla o cerca de su borde')
		canvas.setPointerCapture(e.pointerId)
		live = { id: e.pointerId, style: tool, r: radius(), level: +$('#level').value, points: [] }
		strokes.push(live)
		extend(p)
	})
	canvas.addEventListener('pointermove', (e) => {
		if (tool === 'look' || down.size > 1) return
		const p = world.pick(e.clientX, e.clientY)
		if (e.pointerType !== 'touch' || live) world.showRing(e.buttons && !live ? null : p, radius(), ringColor())
		if (live?.id === e.pointerId && p) extend(p)
	})
	const up = (e) => { down.delete(e.pointerId); if (live?.id === e.pointerId) finish(); if (e.pointerType === 'touch') world.showRing(null) }
	addEventListener('pointerup', up); addEventListener('pointercancel', up)
	canvas.addEventListener('pointerleave', () => world.showRing(null))
	world.controls.addEventListener('end', save)
}

function undo() { if (strokes.pop()) { replay(); save() } }

async function share() {
	const url = location.origin + location.pathname + link()
	history.replaceState(null, '', location.pathname + location.search + link())
	if (matchMedia('(pointer: coarse)').matches && navigator.share) return navigator.share({ title: 'Mi Cieza', url }).catch(() => {})
	try { await navigator.clipboard.writeText(url); toast('Enlace copiado. Quien lo abra verá crecer tu Cieza') }
	catch { toast('No se ha podido copiar. El enlace está en la barra de direcciones') }
}

async function picture() {
	const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await world.photo()), download: 'mi-cieza.png' })
	a.click()
	setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

function bindControls() {
	document.querySelectorAll('[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool === 'look' ? 'look' : +b.dataset.tool)))
	// Small screens show only the current light, so pressing it moves on to the next.
	const lights = [...document.querySelectorAll('[data-light-id]')]
	lights.forEach((b, i) => b.addEventListener('click', () => { setLight((b.dataset.lightId === light ? lights[(i + 1) % 3] : b).dataset.lightId); save() }))
	$('#undo').addEventListener('click', undo)
	$('#clear').addEventListener('click', () => { strokes.length = 0; replay(); save(); toast('Cieza vuelve a estar como es') })
	$('#shuffle').addEventListener('click', () => {
		if (!strokes.length) return toast('Dibuja algo primero y luego cambia su trazado')
		world.city.seed = 2 + Math.floor(Math.random() * 65000); replay(1.6); save()
	})
	$('#share').addEventListener('click', share)
	$('#photo').addEventListener('click', picture)
	$('#home').addEventListener('click', () => { world.home(); save() })
	$('#names').addEventListener('click', (e) => { const on = e.currentTarget.getAttribute('aria-pressed') !== 'true'; e.currentTarget.setAttribute('aria-pressed', on); $('#places').hidden = !on })
	addEventListener('keydown', (e) => {
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); return undo() }
		if (e.ctrlKey || e.metaKey || e.altKey) return
		if (e.key >= '1' && e.key <= '4') setTool(e.key - 1)
		else if (e.key === 'e') setTool(-1)
		else if (e.key === 'v') setTool('look')
		else if (e.key === '[' || e.key === ']') $('#size').value = radius() + (e.key === ']' ? 20 : -20)
		else if (e.key === ' ' && !e.repeat && e.target.tagName !== 'BUTTON') { e.preventDefault(); if (!live) setTool('look') }
	})
	addEventListener('keyup', (e) => { if (e.key === ' ' && tool === 'look' && e.target.tagName !== 'BUTTON') setTool(last) })
	addEventListener('hashchange', () => { const city = decode(location.hash); if (city) open(city) })
}

function open(city) {
	strokes.splice(0, Infinity, ...city.strokes)
	world.city.seed = city.seed
	setLight(city.light)
	world.setView(city.view)
	replay(world.still ? 0 : Math.min(7, 1 + strokes.length * 0.8))
}

function drawPlaces() {
	const box = $('#places')
	if (box.hidden) return
	const shown = []
	for (const p of PLACES) {
		p.el ??= box.appendChild(Object.assign(document.createElement('span'), { textContent: p.name }))
		p.half ??= p.el.offsetWidth / 2 + 4
		const at = world.project(p.x, p.z, p.up)
		// A name that would be cut off or cover an earlier one stays hidden.
		const fits = !!at && at[1] > 110 && at[0] > p.half && at[0] < innerWidth - p.half && !shown.some((o) => Math.abs(o.at[0] - at[0]) < o.half + p.half && Math.abs(o.at[1] - at[1]) < 24)
		if (fits) shown.push({ at, half: p.half })
		p.el.classList.toggle('on', fits)
		if (at) p.el.style.transform = `translate(${at[0].toFixed(1)}px, ${at[1].toFixed(1)}px) translate(-50%, -100%)`
	}
}

async function start() {
	world = window.cieza = await createScene(canvas)
	bindControls(); bindCanvas(); setTool(0); setLight('dia')
	const city = decode(location.hash)
	if (city) open(city)
	else { count(); toast(matchMedia('(pointer: coarse)').matches ? 'Un dedo dibuja. Con dos mueves la vista' : 'Arrastra para dibujar. Con el botón derecho giras la vista') }
	let before = performance.now(), slow = 0, eased = 0, busy = before, odd = false
	for (const type of ['pointerdown', 'pointermove', 'wheel', 'keydown']) addEventListener(type, () => { busy = performance.now() }, { passive: true })
	requestAnimationFrame(function tick(now) {
		requestAnimationFrame(tick)
		// With nobody touching it, a phone only has water and clouds to move: half the frames keep it cool.
		odd = !odd
		const resting = !world.big && now - busy > 3000 && !pending.length
		if (resting && odd) return
		const dt = Math.min(0.1, (now - before) / 1000), late = !resting && now - before > 38 && now - before < 500
		before = now
		advance(world.time)
		world.frame(dt)
		drawPlaces()
		slow = late ? slow + 1 : Math.max(0, slow - 1)
		if (slow > 24 && eased < 4) { slow = 0; eased++; world.ease() }
	})
	// Phones may drop the 3D context of a page in the background. The link holds the whole city.
	canvas.addEventListener('webglcontextrestored', () => { history.replaceState(null, '', location.pathname + location.search + link()); location.reload() })
	$('#load').classList.add('gone')
}

start().catch((e) => {
	console.error(e)
	$('#load p').textContent = 'No se ha podido abrir la escena 3D. Recarga la página o prueba con otro navegador.'
	$('#load').classList.add('failed')
})
