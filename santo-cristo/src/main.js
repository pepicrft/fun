import { createWorld } from './world.js'
import { TABS, DEFAULTS, PRESETS, encode, decode, shuffle } from './options.js'

const $ = (s) => document.querySelector(s)
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n }

let state = decode(location.hash), tab = TABS[0].id, world, queued = false
const nav = $('#tabs'), panel = $('#controls'), presets = $('#presets'), toastBox = $('#toast')

let toastTimer
function toast(text) { toastBox.textContent = text; toastBox.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toastBox.classList.remove('on'), 2600) }
function fail(e) { console.error(e); toast('Algo ha fallado al cargar. Recarga la página para intentarlo de nuevo.') }

function update(patch) {
	state = { ...state, ...patch }
	const q = encode(state)
	history.replaceState(null, '', location.pathname + location.search + (q ? '#' + q : ''))
	paintPresets()
	if (queued || !world) return
	queued = true
	requestAnimationFrame(() => { queued = false; world.apply(state).catch(fail) })
}

function drawControl(c) {
	const id = 'c-' + c.key
	if (c.type === 'range') {
		const input = el('input', { type: 'range', id, min: c.min, max: c.max, step: 0.01, value: state[c.key] })
		const fill = () => input.style.setProperty('--v', ((input.value - c.min) / (c.max - c.min)) * 100 + '%')
		fill(); input.addEventListener('input', () => { fill(); update({ [c.key]: +input.value }) })
		return el('div', { className: 'control range' }, el('label', { htmlFor: id, textContent: c.label }), input, el('div', { className: 'ends', ariaHidden: 'true' }, el('span', { textContent: c.low }), el('span', { textContent: c.high })))
	}
	const isColor = c.type === 'color', group = el('div', { className: isColor ? 'swatches' : 'chips' }), name = el('span', { className: 'value' })
	const custom = el('input', { type: 'color', ariaLabel: c.label + ': color a medida' }), wrap = el('label', { className: 'custom', title: 'Color a medida' }, custom)
	const mark = () => {
		for (const b of group.querySelectorAll('button')) b.setAttribute('aria-pressed', b.dataset.value === state[c.key])
		if (isColor) { const o = c.options.find((o) => o.value === state[c.key]); name.textContent = o?.label ?? 'A medida'; wrap.classList.toggle('on', !o); custom.value = state[c.key] }
	}
	for (const o of c.options) {
		const b = el('button', { type: 'button' })
		b.dataset.value = o.value
		if (isColor) { b.style.setProperty('--c', o.value); b.title = o.label; b.setAttribute('aria-label', o.label) } else b.textContent = o.label
		b.addEventListener('click', () => { update({ [c.key]: o.value }); mark() }); group.append(b)
	}
	if (isColor) { custom.addEventListener('input', () => { update({ [c.key]: custom.value }); mark() }); group.append(wrap) }
	mark()
	return el('fieldset', { className: 'control' }, el('legend', {}, c.label, name), group)
}

function draw() {
	for (const b of nav.children) { const on = b.dataset.id === tab; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1 }
	panel.setAttribute('aria-labelledby', 'tab-' + tab)
	panel.replaceChildren(...TABS.find((t) => t.id === tab).controls.map(drawControl)); panel.scrollTop = 0
}
function select(id) { tab = id; draw(); world?.focus(TABS.find((t) => t.id === id).view) }

for (const t of TABS) {
	const b = el('button', { type: 'button', id: 'tab-' + t.id, textContent: t.label, role: 'tab' })
	b.dataset.id = t.id; b.setAttribute('aria-controls', 'controls')
	b.addEventListener('click', () => { select(t.id); b.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }) }); nav.append(b)
}
nav.addEventListener('keydown', (e) => {
	const i = TABS.findIndex((t) => t.id === tab), d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
	if (!d) return
	e.preventDefault(); const n = (i + d + TABS.length) % TABS.length; select(TABS[n].id); nav.children[n].focus()
})

for (const p of PRESETS) {
	const b = el('button', { type: 'button', textContent: p.label })
	b.addEventListener('click', () => { update({ ...DEFAULTS, ...p.set }); draw(); world?.focus('todo') }); presets.append(b)
}
function paintPresets() { const now = encode(state); PRESETS.forEach((p, i) => presets.children[i].setAttribute('aria-pressed', encode({ ...DEFAULTS, ...p.set }) === now)) }

$('#azar').addEventListener('click', () => { update(shuffle(state)); draw(); world?.focus('todo') })
$('#foto').addEventListener('click', async () => {
	try {
		const file = new File([await world.photo()], 'santo-cristo-de-cieza.jpg', { type: 'image/jpeg' })
		if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file] })
		const a = el('a', { href: URL.createObjectURL(file), download: file.name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast('Foto guardada')
	} catch (e) { if (e.name !== 'AbortError') { console.error(e); toast('No se pudo guardar la foto') } }
})
$('#enlace').addEventListener('click', async () => {
	try { await navigator.clipboard.writeText(location.href); toast('Enlace copiado con tu diseño') } catch { prompt('Copia este enlace:', location.href) }
})

const inset = () => { const r = $('#panel').getBoundingClientRect(); return r.top <= 0 ? { top: 0, right: innerWidth - r.left, bottom: 0 } : { top: $('header').getBoundingClientRect().bottom, right: 0, bottom: innerHeight - r.top } }

;(async () => {
	draw(); paintPresets()
	const bar = $('#load i')
	try {
		world = await createWorld($('#stage'), './', (p) => bar.style.setProperty('--p', p))
	} catch (e) {
		console.error(e); $('#load p').textContent = 'No se ha podido abrir la escena 3D. Recarga la página o prueba con otro navegador.'; bar.hidden = true; return
	}
	world.setInset(inset())
	try { await world.apply(state) } catch (e) { fail(e) }
	world.focus('todo', true); world.start()
	let size = [innerWidth, innerHeight].join()
	addEventListener('resize', () => { const now = [innerWidth, innerHeight].join(); if (now === size) return; size = now; world.setInset(inset()); world.focus(null, true) })
	addEventListener('hashchange', () => { state = decode(location.hash); draw(); paintPresets(); world.apply(state).catch(fail) })
	document.body.classList.add('ready')
})()
