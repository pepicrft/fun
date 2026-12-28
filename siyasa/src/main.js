import * as THREE from 'three'
import { pack } from './load.js'
import { createLight, MOMENTS, U } from './light.js'
import { createWorld, loadTextures, relief } from './world.js'
import { createPlace } from './place.js'
import { createPeople } from './people.js'
import { createProps } from './props.js'
import { createLife } from './life.js'
import { createAudio } from './audio.js'
import { createMap } from './map.js'
import { createToday } from './today.js'
import { createTalk } from './talk.js'
import { createCrowd } from './crowd.js'
import { createLoose } from './loose.js'
import { createFilm } from './film.js'
import { CASTLE, HOUSE, OUTSIDE, ROOM, VOICE } from './words.js'

const $ = (id) => document.getElementById(id), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = (t) => t * t * (3 - 2 * t), wait = (ms) => new Promise((r) => setTimeout(r, ms))
const query = new URLSearchParams(location.search), touch = matchMedia('(pointer: coarse)').matches, calm = matchMedia('(prefers-reduced-motion: reduce)').matches
const small = touch && Math.min(screen.width, screen.height) < 700
relief.on = !small
const Q = { ratio: Math.min(devicePixelRatio, 2), first: Math.min(devicePixelRatio, small ? 1.6 : 2), floor: small ? 0.8 : 0.9, reach: small ? 26 : 45, green: small ? 0.55 : 1, shadow: small ? 1536 : 4096, far: small ? 48 : 110 }
const THEN = 1243, NOW = 2026

// ---------------------------------------------------------------- loading: the years run backwards
const got = { mundo: 0, gente: 0, tex: 0 }
function progress() { const p = got.mundo * 0.42 + got.gente * 0.42 + got.tex * 0.16; $('year').textContent = Math.round(NOW - (NOW - THEN) * p); $('bar').style.transform = `scaleX(${p})` }
const renderer = new THREE.WebGLRenderer({ canvas: $('stage'), antialias: false, powerPreference: 'high-performance' })
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = !small
const film = createFilm(renderer, { shade: !small, steps: small ? 3 : 4 }) // it smooths the edges too
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(62, 1, 0.09, 6000)

const baseFov = () => (camera.aspect < 0.75 ? 74 : 62)

async function load() {
	let steps = 0
	const [mundo, gente] = await Promise.all([
		pack('mundo.bin.gz', 19.8e6, (p) => { got.mundo = p; progress() }), pack('gente.bin.gz', 22e6, (p) => { got.gente = p; progress() }),
		loadTextures(() => { got.tex = ++steps / 20; progress() }, 1024, small ? 512 : 1024, small ? 6 : 16),
	])
	const place = createPlace(mundo), light = await createLight(scene, renderer, mundo.info.suns)
	const sun = light.sun.shadow, lens = new THREE.PerspectiveCamera(), fit = sun.updateMatrices.bind(sun)
	sun.mapSize.setScalar(Q.shadow); sun.camera.far = Q.far
	// The grid of the shadows is measured from the width of the view. A fixed one keeps every edge still while the view widens on the run.
	sun.updateMatrices = (l, c) => { const fov = baseFov() + 4; if (lens.aspect !== c.aspect || lens.fov !== fov) { lens.aspect = c.aspect; lens.fov = fov; lens.near = c.near; lens.far = c.far; lens.updateProjectionMatrix() } lens.matrixWorld.copy(c.matrixWorld); lens.matrixWorldInverse.copy(c.matrixWorldInverse); fit(l, lens) }
	const world = createWorld(scene, mundo)
	const people = createPeople(scene, gente, place, 26, small ? 3.2 : 5), props = createProps(scene, place), { info, view } = mundo
	const life = createLife(place, people, props, mundo), wild = view(Float32Array, info.plants.at, info.plants.n * 6), plants = new Float32Array(wild.length + life.pots.length)
	plants.set(wild); plants.set(life.pots, wild.length); props.birds()
	props.foliage(plants); props.scatter(small ? 1500 : 4200); props.build(); props.ground(); props.buildFlames()
	return { info, world, place, light, people, props, ...life, map: createMap(place, info, $('map')), audio: createAudio(life.sounds) }
}

function run({ info, world, place, light, people, props, groups, doors, map, audio }) {
	// ------------------------------------------------------------ the boy
	const look = { size: 1, tone: [0.92, 0.84, 0.76], dressA: [0.36, 0.125, 0.07, 0], dressB: [0.3, 0.11, 0.065, 0] }, boy = {}
	for (const act of ['nino', 'nino_anda', 'corre', 'salta', 'brinca']) boy[act] = people.add({ act, x: 0, y: 0, z: 0, yaw: 0, on: false, phase: 0, main: true, ...look })
	const start = [-17, -13.5], me = { x: start[0], z: start[1], y: 0, vx: 0, vy: 0, vz: 0, yaw: 0, speed: 0, act: 'nino', air: false, stun: 0, late: 0, mix: 0 }
	me.y = place.height(me.x, me.z)
	// The lean, turn and knees of his body, on springs, and the drag of his robe.
	const flesh = { b: [0, 0, 0, 0], bv: [0, 0, 0, 0], s: [0, 0, 0.03], sv: [0, 0], ax: 0, az: 0, mouth: 0 }, jolt = { x: 0, v: 0 }
	const shake = (k) => { if (!calm) jolt.v += k * 60 }
	me.hit = (nx, nz, v) => { const s = Math.sin(me.yaw), c = Math.cos(me.yaw); flesh.bv[0] += (nx * c - nz * s) * v * 0.5; flesh.bv[1] += (nx * s + nz * c) * v * 0.5; flesh.bv[3] += 0.3 }
	const eye = { yaw: Math.PI, pitch: 0.16, dist: 3.4, idle: 9, x: 0, y: 0, z: 0 }
	let moment = MOMENTS[query.get('luz')] ? query.get('luz') : 'dia', playing = false, fly = null, auto = null, song = 'calle'

	async function setMoment(id) {
		moment = id
		const m = await light.set(id)
		loose.cloud.material.uniforms.air.value.setRGB(...{ alba: [0.5, 0.4, 0.31], dia: [0.7, 0.6, 0.47], tarde: [0.62, 0.48, 0.34], noche: [0.05, 0.05, 0.07] }[id])
		props.moment(id, new THREE.Color(...m.air).multiplyScalar(id === 'noche' ? 1.5 : 0.8))
		document.documentElement.dataset.luz = id; $('luz-name').textContent = m.name
	}

	// ------------------------------------------------------------ input
	const keys = new Set(), stick = { id: null, x: 0, y: 0, ox: 0, oy: 0 }, drag = { id: null, x: 0, y: 0 }
	const KEY = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'jump', ShiftLeft: 'slow', ShiftRight: 'slow' }
	addEventListener('keydown', (e) => { if (KEY[e.code] && playing && !document.querySelector('dialog[open]') && !(e.code === 'Space' && e.target.closest?.('button'))) { keys.add(KEY[e.code]); e.preventDefault() } })
	addEventListener('keyup', (e) => keys.delete(KEY[e.code])); addEventListener('blur', () => keys.clear())
	const stage = $('stage'), knob = $('stick')
	function turn(dx, dy) { eye.gaze = undefined; eye.yaw -= dx * 0.0042; eye.pitch = clamp(eye.pitch + dy * 0.0034, -0.75, 1.15); eye.idle = 0 }
	stage.addEventListener('pointerdown', (e) => {
		if (!playing) return
		stage.setPointerCapture?.(e.pointerId)
		if (e.pointerType !== 'mouse' && e.clientX < innerWidth * 0.5 && stick.id === null) { Object.assign(stick, { id: e.pointerId, ox: clamp(e.clientX, 70, innerWidth), oy: clamp(e.clientY, 70, innerHeight - 70), x: 0, y: 0 }); knob.style.left = stick.ox + 'px'; knob.style.top = stick.oy + 'px'; knob.classList.add('on') }
		else if (drag.id === null) Object.assign(drag, { id: e.pointerId, x: e.clientX, y: e.clientY })
	})
	stage.addEventListener('pointermove', (e) => {
		if (e.pointerId === stick.id) { let x = (e.clientX - stick.ox) / 52, y = (e.clientY - stick.oy) / 52; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l } stick.x = x; stick.y = y; knob.firstElementChild.style.transform = `translate(${x * 34}px, ${y * 34}px)` }
		else if (e.pointerId === drag.id) { const k = e.pointerType === 'mouse' ? 1 : 1.5; turn((e.clientX - drag.x) * k, (e.clientY - drag.y) * k); drag.x = e.clientX; drag.y = e.clientY }
	})
	const release = (e) => { if (e.pointerId === stick.id) { Object.assign(stick, { id: null, x: 0, y: 0 }); knob.classList.remove('on'); knob.removeAttribute('style'); knob.firstElementChild.removeAttribute('style') } if (e.pointerId === drag.id) drag.id = null }
	for (const n of ['pointerup', 'pointercancel']) stage.addEventListener(n, release)
	stage.addEventListener('contextmenu', (e) => e.preventDefault())
	stage.addEventListener('wheel', (e) => { eye.zoom = clamp((eye.zoom ?? 1) * (1 + Math.sign(e.deltaY) * 0.1), 0.5, 2.2) }, { passive: true })

	// ------------------------------------------------------------ walking
	const inGrid = (x, z) => { const g = info.grid; return x > g.x + 1 && z > g.z + 1 && x < g.x + g.w * g.r - 1 && z < g.z + g.h * g.r - 1 }
	/** One short step. Goes round what is in the way, but does not slide along a wall you face. Returns how far it got. */
	function step(head, l) {
		const s = me.side ?? 1
		for (const turn of [0, s * 0.5, s * -0.5, s, -s, s * 1.35, s * -1.35]) {
			const [x, z] = place.push(me.x + Math.sin(head + turn) * l, me.z + Math.cos(head + turn) * l, 0.2, me.y, true), h = place.height(x, z, me.y)
			if (h - me.y > (me.air ? 0.25 : place.scramble(x, z) ? 1 : 0.6) || x < -405 || x > 285 || z < -315 || z > 345 || Math.hypot(x - me.x, z - me.z) > 0.6) continue
			if ((x - me.x) * Math.sin(head) + (z - me.z) * Math.cos(head) < l * (turn ? 0.08 : 0.3)) continue
			if (turn) me.side = Math.sign(turn)
			const d = Math.hypot(x - me.x, z - me.z)
			me.rise = (me.rise ?? 0) * 0.9 + (d > 0.01 ? (h - me.y) / d : 0) * 0.1; me.x = x; me.z = z
			if (h >= me.y && !me.air) { me.y += Math.min(h - me.y, 0.05 + (h - me.y) * 0.35); me.vy = 0 }
			return d
		}
		return 0
	}
	// Which part of each jump is spent in the air. The poses are leap and bound in tools/people.py.
	const HOP = { salta: [0.16, 0.70], brinca: [0, 0.75] }
	function takeOff(act) { me.hop = { act, u: HOP[act][0] }; me.air = true; me.vy = 3.5; me.y += 0.03; audio.once('salto', 0.12); if (!inGrid(me.x, me.z)) loose.puff(me.x, me.y, me.z, 0.3) }
	function walk(dt) {
		let x = (keys.has('right') ? 1 : 0) - (keys.has('left') ? 1 : 0) + stick.x, z = (keys.has('down') ? 1 : 0) - (keys.has('up') ? 1 : 0) + stick.y, push = Math.min(1, Math.hypot(x, z))
		let head = null, want = 0
		if (push > 0.12) {
			if (auto) stopAuto()
			head = Math.atan2(x, z) + eye.yaw
			want = push > 0.75 && !keys.has('slow') ? 4 : 1.15 + push * 0.5
		} else if (auto) {
			while (auto.i < auto.path.length - 1 && Math.hypot(auto.path[auto.i][0] - me.x, auto.path[auto.i][1] - me.z) < 0.55) { auto.i++; auto.stuck = 0 }
			const [ax, az] = auto.path[auto.i], d = Math.hypot(ax - me.x, az - me.z)
			if (auto.i === auto.path.length - 1 && d < 0.5) { const f = auto.done; stopAuto(); f?.() }
			else { head = Math.atan2(ax - me.x, az - me.z); want = 4; if ((auto.stuck += dt) > 2.5) { me.x = ax; me.z = az; me.y = place.height(ax, az, me.y); auto.i = Math.min(auto.path.length - 1, auto.i + 1); auto.stuck = 0 } }
		}
		const slope = clamp(1 - Math.max(0, me.rise ?? 0) * 0.42, 0.5, 1), dull = me.stun > 0 ? 0.25 : 1
		// He has weight: it takes a moment to get going, to stop and to turn, and in the air he can hardly change his mind.
		const tx = head === null ? 0 : Math.sin(head) * want * slope * dull, tz = head === null ? 0 : Math.cos(head) * want * slope * dull, ox = me.vx, oz = me.vz
		const dx = tx - ox, dz = tz - oz, gap = Math.hypot(dx, dz), most = (me.air ? 4 : auto ? 70 : want ? 19 : 15) * (me.stun > 0 ? 0.6 : 1) * dt, k = gap > most ? most / gap : 1
		me.vx += dx * k; me.vz += dz * k; me.stun = Math.max(0, me.stun - dt)
		me.speed = Math.hypot(me.vx, me.vz)
		if (head !== null && me.stun < 0.15) { let d = head - me.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); me.yaw += d * Math.min(1, dt * (me.air ? 3 : 11)) }
		if (keys.has('jump')) { keys.delete('jump'); if (!me.air && me.stun <= 0 && !me.hop?.pre) { if ((me.real ?? 0) > 2.2) takeOff('brinca'); else me.hop = { act: 'salta', u: 0, pre: true } } }
		if (me.hop?.pre && (me.hop.u += dt / people.kinds.salta.p.secs * 1.3) >= HOP.salta[0]) takeOff('salta') // he bends his knees first
		let moved = 0
		if (me.speed > 0.05) { const way = Math.atan2(me.vx, me.vz), n = Math.ceil(me.speed * dt / 0.07), l = me.speed * dt / n; for (let i = 0; i < n; i++) { const d = step(way, l); if (!d) break; moved += d } }
		if (me.speed > 0.3 && moved < me.speed * dt * 0.4) { const s = Math.exp(-dt * 14); me.vx *= s; me.vz *= s } // a wall takes the speed away
		const h = place.height(me.x, me.z, me.y)
		if (me.air) {
			me.vy -= 11.5 * dt; me.y += me.vy * dt
			if (me.y <= h) { const v = -me.vy; me.y = h; me.air = false; me.vy = 0; flesh.bv[3] += v * (me.hop?.act === 'salta' ? 0.06 : 0.2); if (me.hop?.act === 'brinca') { me.hop = null; boy.corre.phase = 0.54 } else if (me.hop) me.hop.u = Math.max(me.hop.u, HOP.salta[1]); if (v > 1.5) { audio.once('salto', clamp(v * 0.12, 0.15, 1)); for (let i = 0; i < 3; i++) loose.puff(me.x + Math.sin(i * 2.1) * 0.18, h, me.z + Math.cos(i * 2.1) * 0.18, 0.3 + v * 0.05); shake(v * 0.004) } }
			if (me.air && me.hop) { // the pose follows the flight: how fast he rises, then how far he still has to fall
				const [a, b] = HOP[me.hop.act]; me.hop.top = Math.max(me.hop.top ?? me.y, me.y)
				const p = me.vy > 0 ? 0.5 - me.vy / 7 : 0.5 + 0.5 * Math.sqrt(clamp((me.hop.top - me.y) / Math.max(me.hop.top - h, 0.05), 0, 1)); me.hop.u = Math.max(me.hop.u, a + (b - a) * p)
			}
		} else if (me.y > h + 0.55) { me.air = true; me.vy = 0; me.hop = { act: 'salta', u: 0.45 } } // over an edge
		else if (me.y > h + 0.02) me.y = Math.max(h, me.y - (2.6 + me.speed) * dt); else me.y += (h - me.y) * Math.min(1, dt * 14)
		me.real = (me.real ?? 0) + (moved / Math.max(dt, 1e-3) - (me.real ?? 0)) * Math.min(1, dt * 8)
		if (me.hop && !me.hop.pre && !me.air) { me.hop.u += dt / people.kinds.salta.p.secs * 1.15; if (me.hop.u > 0.985 || me.hop.u > 0.74 && me.real > 1) me.hop = null } // and gets up again
		// Which loop, and how fast its feet must go so that they do not slide. One loop melts into the next.
		const act = me.hop ? me.hop.act : me.real < (me.act === 'nino' ? 0.3 : 0.18) ? 'nino' : me.real < (me.act === 'corre' ? 1.5 : 2.1) ? 'nino_anda' : 'corre'
		if (act !== me.act && (me.mix < 0.4 || me.hop)) { boy[act].phase = act === 'nino' ? 0 : boy[me.act].phase; boy[act].phase2 = boy[me.act].phase; people.blend(act, me.act); me.was = me.act; me.act = act; me.mix = 1 }
		me.mix = Math.max(0, me.mix - dt * (me.hop ? 9 : 5.5))
		const loop = boy[me.act]
		if (me.hop && me.act === me.hop.act) loop.phase = me.hop.u
		else if (me.act === 'corre' && me.real > 3) { const beat = Math.floor(loop.phase * 2); if (beat !== me.beat) { me.beat = beat; if (!inGrid(me.x, me.z)) loose.puff(me.x - Math.sin(me.yaw) * 0.2, me.y, me.z - Math.cos(me.yaw) * 0.2, 0.22 + Math.random() * 0.12) } }
		for (const [k, w] of Object.entries(boy)) { w.on = k === me.act && me.gone < 1; w.gone = me.gone; w.x = me.x; w.y = me.y; w.z = me.z; w.yaw = me.yaw; w.rate = k === 'salta' || k === 'brinca' ? 0 : k === 'nino' ? 1 : k === 'corre' ? clamp(me.real / 3.7, 0.55, 1.15) : clamp(me.real / 1.25, 0.6, 1.5); w.mix = ease(me.mix); w.body = flesh.b; w.sway = flesh.s; w.mouth = flesh.mouth }
		if (me.was) loop.phase2 += dt / people.kinds[me.was].p.secs * (me.was === 'nino' ? 1 : 0.8)
		// ---- his body follows what the ground and his feet do to it
		const s = Math.sin(me.yaw), c = Math.cos(me.yaw), f = Math.min(1, dt * 10); flesh.ax += ((me.vx - ox) / dt - flesh.ax) * f; flesh.az += ((me.vz - oz) / dt - flesh.az) * f
		const side = flesh.ax * c - flesh.az * s, fore = flesh.ax * s + flesh.az * c, { b, bv, s: sw, sv } = flesh
		const spring = (i, to, k, d) => { bv[i] += ((to - b[i]) * k - bv[i] * d) * dt; b[i] = clamp(b[i] + bv[i] * dt, -0.32, 0.32) }
		spring(0, clamp(side * 0.0085, -0.16, 0.16), 120, 15); spring(1, clamp(fore * 0.006 + me.real * 0.012 + Math.max(0, me.rise ?? 0) * 0.12 * Math.min(1, me.real), -0.14, 0.2), 120, 15)
		let see = eye.idle < 0.8 && !auto && me.real < 0.4 ? Math.atan2(Math.sin(eye.yaw + Math.PI - me.yaw), Math.cos(eye.yaw + Math.PI - me.yaw)) : 0; if (Math.abs(see) > 2) see = 0; spring(2, clamp(see, -0.85, 0.85) * 0.35, 40, 11); spring(3, 0, 210, 17); b[3] = clamp(b[3], -0.03, 0.13)
		const fall = me.air ? me.vy * 0.004 : 0
		for (let i = 0; i < 2; i++) { const to = -(i ? me.vx * s + me.vz * c : me.vx * c - me.vz * s) * 0.021 - (i ? fore : side) * 0.0035 - fall; sv[i] += ((to - sw[i]) * 85 - sv[i] * 7) * dt; sw[i] = clamp(sw[i] + sv[i] * dt, -0.12, 0.12) }
		// ---- the air he drags along: curtains and washing swing after him
		const g = U.uGust.value, w = me.air ? 0.5 : 1; me.gx = (me.gx ?? 0) + ((me.vx * 0.075 * w - g.x) * 60 - (me.gx ?? 0) * 5) * dt; me.gz = (me.gz ?? 0) + ((me.vz * 0.075 * w - g.z) * 60 - (me.gz ?? 0) * 5) * dt; g.x += me.gx * dt; g.z += me.gz * dt; U.uMe.value.set(me.x, me.y, me.z, 1)
		// Let one thumb be enough: the view swings round behind the boy by itself.
		eye.idle += dt
		if (head !== null && eye.idle > 0.9 && drag.id === null) { let d = me.yaw + Math.PI - eye.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); if (Math.abs(d) < 2.5 || auto) eye.yaw += d * Math.min(1, dt * (auto ? 2.2 : 1.25) * (eye.dist < 1.5 ? 2.4 : 1)) /* faster when a corner hides him */; const p = clamp(0.16 - (me.rise ?? 0) * 0.25, -0.05, 0.42); eye.pitch += (p - eye.pitch) * Math.min(1, dt * 1.1) }
	}

	// ------------------------------------------------------------ the camera behind him
	const at = new THREE.Vector3(), light5 = new Float32Array(5)
	/** How far back the camera can stand in direction d before a wall stops it. */
	function roomBehind(d, want) {
		const sky = !inGrid(me.x, me.z) && place.ceiling(me.x, me.z, me.y) > 99 // in the castle, porch roofs would hide the view
		const shut = (s) => { if (sky && place.ceiling(me.x + d[0] * (s + 0.45), me.z + d[2] * (s + 0.45), me.y) < me.y + 9) return true; const x = me.x + d[0] * s, z = me.z + d[2] * s, py = eye.hy + d[1] * s; return place.solid(x, z, 0.17, py) || py < place.height(x, z, me.y) + 0.16 }
		let s = 0.1; while (s < want && !shut(s)) s += 0.07
		if (s >= want) return want
		let a = Math.max(0.1, s - 0.07), b = s; for (let i = 0; i < 5; i++) { const m = (a + b) / 2; shut(m) ? (b = m) : (a = m) } // to the millimetre, or the view would tremble along a wall
		return Math.max(0.12, a)
	}
	const aim = (yaw, pitch) => { const cp = Math.cos(pitch); return [Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp] }
	/** Turns to someone the boy talks to: over one of his shoulders, with both in the picture if the walls allow it. */
	function face(w) {
		const to = Math.atan2(w.x - me.x, w.z - me.z), half = Math.atan(Math.tan(camera.fov * Math.PI / 360) * camera.aspect), gap = Math.hypot(w.x - me.x, w.z - me.z)
		let best = null
		for (const off of [0.62, -0.62, 0.45, -0.45, 0.3, -0.3, 0.16, -0.16, 0]) {
			const s = roomBehind(aim(to + Math.PI + off, 0.2), 2.1), a = Math.abs(Math.atan2(gap * Math.sin(off), s + gap * Math.cos(off))), score = Math.min(s, 1.8) + Math.abs(off) * 0.8 - (a > half * 0.62 ? 9 : 0)
			if (!best || score > best[0]) best = [score, off]
		}
		me.yaw = to; eye.gaze = to + Math.PI + best[1]; eye.tilt = 0.2
	}
	function follow(dt) {
		const r = info.rooms[place.room(me.x, me.z, me.y)], inside = r.c !== 99, grid = inGrid(me.x, me.z), want = (inside ? 2.1 : grid ? 3.2 : 4.6) * (eye.zoom ?? 1)
		const d = aim(eye.yaw, eye.pitch), y = me.y + (was ? 2.15 : 1.16) // from the wall walk, over the battlements
		eye.hy = eye.hy === undefined || Math.abs(eye.hy - y) > 2 ? y : eye.hy + (y - eye.hy) * Math.min(1, dt * (was ? 2 : 10))
		const s = roomBehind(d, want)
		eye.dist = s < eye.dist ? Math.min(s + 0.12, Math.max(s, eye.dist + (s - eye.dist) * Math.min(1, dt * 16))) : eye.dist + (s - eye.dist) * Math.min(1, dt * 2.6)
		const x = me.x + d[0] * eye.dist, z = me.z + d[2] * eye.dist
		at.set(x, Math.min(eye.hy + d[1] * eye.dist, place.ceiling(x, z, me.y) - 0.22), z)
		me.gone = clamp((me.gone ?? 0) + clamp(clamp((1.05 - eye.dist) / 0.45, 0, 1) - (me.gone ?? 0), -dt * 5, dt * 7), 0, 1) // he fades when the camera has no room
		return { inside, grid, x: me.x - d[0], y: eye.hy - d[1], z: me.z - d[2] }
	}
	/** Rises over the hill and comes down somewhere else, or just fades for those who prefer less motion. */
	async function travel(x, z, yaw, secs = 3.2, y) {
		stopAuto()
		const land = () => { me.x = x; me.z = z; me.y = place.height(x, z, y); me.vx = me.vy = me.vz = 0; me.air = false; me.hop = null; me.yaw = yaw; eye.yaw = yaw + Math.PI; eye.pitch = 0.16; eye.hy = undefined; eye.dist = 1.5; me.rise = 0 }
		if (calm) { $('fade').classList.add('on'); await wait(350); land(); $('fade').classList.remove('on'); return }
		const from = camera.position.clone(); land()
		await new Promise((done) => { fly = { t: 0, secs, from, done, high: Math.min(120, 14 + from.distanceTo(new THREE.Vector3(x, me.y, z)) * 0.4) } })
	}

	// ------------------------------------------------------------ the way up
	function castlePath() {
		const T = info.trail, stairs = [...info.way, info.look], k = T.reduce((b, p, i) => (Math.hypot(p[0] - me.x, p[1] - me.z) < Math.hypot(T[b][0] - me.x, T[b][1] - me.z) ? i : b), 0)
		if (inGrid(me.x, me.z)) { const r = place.route([me.x, me.z], T[0]); return r ? [...r.filter((_, i) => i % 2 === 0), ...T, ...stairs] : null }
		return Math.hypot(T[k][0] - me.x, T[k][1] - me.z) < 45 ? [...T.slice(k), ...stairs] : null
	}
	async function climb() {
		if (auto) return stopAuto()
		let path = castlePath()
		if (!path) { await travel(...start, 0); path = castlePath() }
		if (!path) return
		auto = { path, i: 0, stuck: 0 }; $('climb').setAttribute('aria-pressed', 'true'); $('climb').textContent = 'Parar'
	}
	function stopAuto() { auto = null; $('climb').setAttribute('aria-pressed', 'false'); $('climb').textContent = 'Subir al castillo' }

	// ------------------------------------------------------------ then and now
	/** Turns the view towards the valley where Cieza stands today. */
	const lookOut = () => { eye.tilt = undefined; eye.gaze = Math.atan2(info.look[0] - 150, info.look[1] + 1550); eye.idle = 0 }
	let today, hoy = 0, goal = 0
	const loadToday = () => (today ??= createToday(scene, info.castle).catch((e) => { today = undefined; throw e }))
	async function toggleToday() {
		$('hoy').disabled = true
		try { const mesh = await loadToday(); mesh.visible = true; goal = goal ? 0 : 1; audio.once('viaje', 0.8); $('hoy').textContent = goal ? 'Volver a 1243' : 'Ver la Cieza de hoy'; if (goal) lookOut() } catch { say('No se ha podido cargar la Cieza de hoy. Comprueba la conexión.', 4) }
		$('hoy').disabled = false
	}

	// ------------------------------------------------------------ words on the screen
	let shown = '', since = 0, pending = '', sub
	const say = (text, secs, who) => { clearTimeout(sub); $('caption').textContent = text; if (who) { const b = document.createElement('b'); b.textContent = who; $('caption').prepend(b, ' ') } $('caption').classList.add('on'); sub = setTimeout(() => $('caption').classList.remove('on'), secs * 1000) }
	const speak = (id) => { const d = audio.speak(id); say(VOICE[id], d || 8) }
	const nearTrail = (x, z) => info.trail.some((p) => Math.abs(p[0] - x) < 4 && Math.abs(p[1] - z) < 4)
	function where() {
		const r = info.rooms[place.room(me.x, me.z, me.y)]
		if (r.h === 'castillo') return [r.k, ...CASTLE[r.k]]
		if (String(r.h).startsWith('v')) return [`${r.h}${r.k}`, `${ROOM[r.k][0]} · Casa de vecinos`, r.k === 'hogar' ? ROOM.hogar[1] : 'Una casa imaginada, con la forma de las excavadas.']
		if (inGrid(me.x, me.z) && r.k !== 'fuera') return [`${r.h}${r.k}`, ROOM[r.k][0] + (r.h ? ` · Casa ${r.h}` : ''), (r.k === 'patio' || r.k === 'zaguan') && HOUSE[r.h] ? HOUSE[r.h] : ROOM[r.k][1]]
		const k = place.within(info.up, me.x, me.z) ? 'castillo' : place.within(info.low, me.x, me.z) ? 'albacar' : Math.hypot(me.x - info.cemetery[0], me.z - info.cemetery[1]) < 20 ? 'cementerio' : nearTrail(me.x, me.z) ? 'senda' : 'ladera'
		return [k, ...OUTSIDE[k]]
	}
	function label(dt) {
		const [id, name, text] = where()
		if (id !== pending) { pending = id; since = 0 } else since += dt
		if (since > 0.45 && id !== shown) { shown = id; $('place-name').textContent = name; $('place-text').textContent = text; const p = $('place'); p.classList.remove('on'); void p.offsetWidth; p.classList.add('on') }
	}

	// ------------------------------------------------------------ going in and out, and talking
	const talk = createTalk({ people, place, groups, audio, say }), crowd = createCrowd({ people, place, audio, talk })
	const loose = createLoose(scene, place, audio, (o) => { // something broke, and it was him
		const near = people.all.filter((w) => w.on && !w.main && !w.beast && Math.hypot(w.x - o.p.x, w.z - o.p.z) < 8 && place.sees(w.x, w.z, me.x, me.z)).sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))
		near.slice(0, 5).forEach((w) => { w.seenFor = 0 }); near.some((w) => talk.bark(w, 2, me))
	})
	loose.pieces(props.material('barro')); for (const [kind, p] of props.loose) loose.add(kind, p)
	const ahead = (d, l) => [d.x + d.nx * l, d.z + d.nz * l]
	let deed = null, whom = null, since2 = 0
	const follow2 = (path, done) => { if (!path?.length) return; stopAuto(); auto = { path, i: 0, stuck: 0, done } }
	function goIn(d) {
		if (d.home) return follow2([ahead(d, 1.7), ahead(d, 0.5), ahead(d, -0.5), ahead(d, -1.25)])
		const yard = info.rooms.findIndex((r) => r.h === d.h && r.k === 'patio'), s = place.spot(yard < 0 ? d.inner : yard, 0.8, place.random, place.posts.filter((p) => Math.hypot(p[0] - d.x, p[1] - d.z) < 14).map(([x, z, r]) => ({ x, z, r })))
		follow2(s && place.route([me.x, me.z], [s.x, s.z]))
	}
	/** The way up the tower from wherever in the upper enclosure the boy is. */
	function toTower(k) {
		const [a, b, c] = info.tower, near = (l) => l.slice(l.reduce((s, p, i) => (Math.hypot(p[0] - me.x, p[1] - me.z) < Math.hypot(l[s][0] - me.x, l[s][1] - me.z) ? i : s), 0)), W = info.way
		if (k === 'mirador') return follow2([...b, ...c])
		if (k === 'torre') return follow2([a.at(-1), ...b, ...c])
		follow2([...(me.y < lookY + 0.6 ? near([info.look, ...W.slice(1).reverse()]) : near([W[3], W[2], W[1]])), ...a, ...b, ...c])
	}
	const goOut = (d) => follow2(d.home ? [ahead(d, -1.2), ahead(d, -0.4), ahead(d, 0.6), ahead(d, 2)] : place.route([me.x, me.z], d.out))
	const signs = Array.from({ length: 4 }, () => { const b = document.createElement('button'); b.type = 'button'; b.className = 'sign'; b.tabIndex = -1; b.hidden = true; b.onclick = () => goIn(b.door); $('signs').append(b); return b }), spot3 = new THREE.Vector3()
	let way = null
	function offer(dt) {
		whom = talk.step(dt, me, [Math.cos(eye.yaw), -Math.sin(eye.yaw)])
		if ((since2 += dt) < 0.12) return
		since2 = 0
		const r = info.rooms[place.room(me.x, me.z, me.y)], inside = r.h !== 'castillo' && !['calle', 'cobertizo', 'fuera'].includes(r.k)
		const near = doors.filter((d) => d.main && Math.abs(d.y - me.y) < 3).map((d) => [Math.hypot(d.x - me.x, d.z - me.z), d]).sort((a, b) => a[0] - b[0])
		const door = inside ? doors.find((d) => d.main && d.h === r.h) : near[0]?.[0] < 2.8 ? near[0][1] : null
		const atDoor = door && Math.hypot(door.x - me.x, door.z - me.z) < 1.6 && (Math.sin(me.yaw) * door.nx + Math.cos(me.yaw) * door.nz) * (inside ? 1 : -1) > 0.75 // looking at a door counts for more than a neighbour beside it
		deed = whom && !atDoor ? { text: talk.label(whom), run: () => { const w = whom; talk.ask(w); face(w) } } : auto ? null : door ? (inside ? { text: 'Salir a la calle', run: () => goOut(door), quiet: true } : { text: door.home ? 'Entrar en la casa' : `Entrar en la casa ${door.h}`, run: () => goIn(door) }) : r.h === 'castillo' && ['torre', 'mirador'].includes(r.k) || place.within(info.up, me.x, me.z) && r.k !== 'azotea' ? { text: 'Subir a la torre', run: () => toTower(r.k), quiet: true } : null
		way = inside && whom && !atDoor && !auto ? door : null; $('exit').hidden = !way // talking to someone indoors never hides the way out
		$('deed').hidden = !deed; if (deed && $('deed').textContent !== deed.text) $('deed').textContent = deed.text
		$('deed').classList.toggle('soft', !!deed?.quiet)
		// Names over the doors that can be seen from here.
		const list = inside ? [] : near.filter(([d, o]) => d < 17 && d > 2 && (o.x - me.x) * o.nx + (o.z - me.z) * o.nz < 0.4 && place.sees(camera.position.x, camera.position.z, ...ahead(o, 0.35))).slice(0, signs.length)
		signs.forEach((b, i) => { b.door = list[i]?.[1]; if (b.door && b.textContent !== b.door.title) b.textContent = b.door.title })
	}
	function placeSigns() {
		for (const b of signs) {
			let show = false
			if (b.door) { spot3.set(b.door.x + b.door.nx * 0.2, b.door.y + 2.55, b.door.z + b.door.nz * 0.2).project(camera); show = spot3.z < 1 && Math.abs(spot3.x) < 0.9 && spot3.y < 0.72 && spot3.y > -0.6; if (show) b.style.transform = `translate(-50%, -100%) translate(${((spot3.x + 1) / 2 * innerWidth).toFixed(1)}px, ${((1 - spot3.y) / 2 * innerHeight).toFixed(1)}px)` }
			if (b.hidden === show) b.hidden = !show
		}
	}

	// ------------------------------------------------------------ one frame
	const lookY = place.height(...info.look)
	let most = Q.ratio // the finest picture this device has managed
	let last = 0, frame = 0, slow = 0, ratio = Q.first, sharper = 0, rested = 0, expo = 1, met = false, was = false
	function resize() { renderer.setPixelRatio(ratio); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.fov = baseFov() + (eye.wide ?? 0); camera.updateProjectionMatrix() }
	addEventListener('resize', resize); resize()
	const EXPOSE = { alba: 0.62, dia: 0.36, tarde: 0.46, noche: 2.6 }
	function tick(now) {
		if (sharper) { ratio = sharper; sharper = 0; resize() } // before drawing: a new size wipes the canvas
		const real = (now - last) / 1000, dt = Math.min(0.05, real || 0.016); last = now; frame++
		U.uTime.value += dt
		if (playing && !fly) walk(dt)
		if (eye.gaze !== undefined) { // stops as soon as the player looks or walks
			let d = eye.gaze - eye.yaw; d = Math.atan2(Math.sin(d), Math.cos(d))
			if (me.speed > 1.5 && !auto) eye.gaze = undefined
			else { eye.yaw += d * Math.min(1, dt * 1.6); eye.pitch += ((eye.tilt ?? 0.13) - eye.pitch) * Math.min(1, dt * 1.6); eye.idle = 0; if (Math.abs(d) < 0.01) eye.gaze = undefined }
		}
		const free = playing && !fly; crowd.step(dt, free ? me : null, camera.position, shake); loose.step(dt, free ? me : null); talk.speak(flesh)
		const f = follow(dt)
		if (fly) {
			fly.t += dt / fly.secs
			const t = Math.min(1, fly.t), e = ease(t), up = Math.sin(Math.PI * Math.min(1, t * 1.02)) ** 0.8 * fly.high
			camera.position.lerpVectors(fly.from, at, e); camera.position.y += up
			camera.lookAt(me.x + (f.x - me.x) * e, me.y + 1.1 + (f.y - me.y - 1.1) * e, me.z + (f.z - me.z) * e)
			if (t >= 1) { const d = fly.done; fly = null; d() }
		} else if (!playing && !query.has('v')) { // behind the title, a slow turn over the town
			const a = 2.2 + U.uTime.value * 0.025; camera.position.set(Math.sin(a) * 105 - 20, 52, Math.cos(a) * 105); camera.lookAt(-20, 0, 0)
		} else { jolt.v += (-jolt.x * 320 - jolt.v * 17) * dt; jolt.x += jolt.v * dt; camera.position.copy(at); camera.position.y -= jolt.x; camera.lookAt(f.x, f.y - jolt.x * 0.6, f.z); const wide = calm ? 0 : clamp((me.real ?? 0) - 2, 0, 2) * 1.6; eye.wide = (eye.wide ?? 0) + (wide - (eye.wide ?? 0)) * Math.min(1, dt * 2.5); if (Math.abs(eye.wide - (eye.seen ?? 0)) > 0.02) { eye.seen = eye.wide; camera.fov = baseFov() + eye.wide; camera.updateProjectionMatrix() } }
		camera.updateMatrixWorld(); light.dome.position.copy(camera.position)
		people.step(dt, camera, fly ? 70 : Q.reach); props.shade(people.all, camera.position); if (frame % 5 === 2) props.sprinkle(camera.position, small ? 9 : 15); if (frame % 12 === 1) { props.cull(camera.position, Q.green); world.cull(camera.position) }
		// Eyes get used to the dark of a room.
		place.light(me.x, me.z, light5, 0, me.y); const open = clamp(light5[0] ** 2 * 3, 0, 1), k = EXPOSE[moment] * (fly ? 1 : 1 + 2.7 * (1 - open) ** 1.6 * (moment === 'noche' ? 0 : 1)) / (1 + { alba: 6, dia: 0, tarde: 1.2, noche: 19 }[moment] * light5[4] ** 2)
		expo += (k - expo) * Math.min(1, dt * (frame < 5 ? 60 : 2)); renderer.toneMappingExposure = expo
		// The castle
		const far = Math.hypot(me.x - info.castle[0], me.z - info.castle[1]), tower = ['torre', 'mirador', 'azotea'].indexOf(info.rooms[place.room(me.x, me.z, me.y)].k), top = tower === 2 || Math.hypot(me.x - info.look[0], me.z - info.look[1]) < 12 && Math.abs(me.y - lookY) < 0.6
		if (playing && far < 170) loadToday().catch(() => {})
		if (playing) { const s = far < (song === 'castillo' ? 95 : 60) ? 'castillo' : moment === 'noche' ? 'noche' : 'calle'; if (s !== song) audio.song((song = s)) }
		$('hoy').hidden = !(top || goal); $('climb').hidden = top || tower >= 0 || !!way
		if (top && !met && playing) { met = true; speak('voz-castillo') }
		if (top && !was && playing && !fly) lookOut()
		was = top
		if (goal && !top && far > 60) toggleBack()
		if (hoy !== goal) { hoy = clamp(hoy + Math.sign(goal - hoy) * dt / (calm ? 0.6 : 5), 0, 1); U.uHoy.value = hoy; $('when').textContent = Math.round(THEN + (NOW - THEN) * Math.min(1, hoy * 1.6)); if (!hoy) today?.then((m) => { m.visible = false }) }
		if (playing && !fly) { offer(dt); placeSigns() } else for (const b of signs) b.hidden = true
		if (playing) { if (!fly) label(dt); if (frame % 2) map.draw(me.x, me.z, eye.yaw, auto?.path.slice(Math.max(0, auto.i - 1)), f.grid ? 26 : 70) }
		audio.step(dt, { x: camera.position.x, y: me.y + 1, z: camera.position.z, right: [Math.cos(eye.yaw), -Math.sin(eye.yaw)] }, { indoors: f.inside, high: clamp((me.y - 25) / 50, 0, 1), out: f.grid ? 0 : clamp(far < 60 ? 1 : 0.6, 0, 1), night: moment === 'noche' ? 1 : moment === 'alba' ? 0.35 : 0, speed: playing && !fly && !me.air ? me.real ?? 0 : 0 })
		if (small) renderer.shadowMap.needsUpdate = frame % 2 === 1 || me.speed > 0.05 || me.air || !!fly // at half the rate while he stands: on the move he would step out of his own shadow
		film.render(scene, camera, moment === 'noche' ? 1 : 0)
		// Keep it smooth: fewer pixels when frames take too long, more when there is room.
		if (playing && real < 0.4) { rested += real; slow += ((real > 1 / 34 ? 1 : real < 1 / 52 ? -0.35 : 0) - slow) * 0.03; if (slow > 0.55 && ratio > Q.floor) { sharper = Math.max(Q.floor, ratio * 0.86); slow = rested = 0; most = Math.min(most, ratio * 0.95) } else if (slow < -0.3 && rested > 6 && ratio < most) { sharper = Math.min(most, ratio * 1.08); slow = rested = 0 } }
	}
	const toggleBack = () => { goal = 0; $('hoy').textContent = 'Ver la Cieza de hoy' }

	// ------------------------------------------------------------ buttons
	const open = (id) => { keys.clear(); $(id).showModal() }
	$('deed').onclick = () => deed?.run(); addEventListener('keydown', (e) => { if (e.code === 'KeyE' && playing && !document.querySelector('dialog[open]')) deed?.run() })
	$('jump').addEventListener('pointerdown', (e) => { e.preventDefault(); keys.add('jump') }); $('jump').onclick = (e) => { if (!e.detail) keys.add('jump') } // at the touch, not when the thumb lifts
	$('climb').onclick = climb; $('exit').onclick = () => way && goOut(way); $('hoy').onclick = toggleToday; $('map').onclick = () => open('places'); $('about').onclick = () => open('info')
	for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) d.close() })
	$('luz').onclick = async () => { const ids = Object.keys(MOMENTS); $('fade').classList.add('on'); await wait(260); await setMoment(ids[(ids.indexOf(moment) + 1) % 4]); $('fade').classList.remove('on') }
	$('sound').onclick = () => { const off = $('sound').getAttribute('aria-pressed') === 'true'; $('sound').setAttribute('aria-pressed', String(!off)); $('sound').setAttribute('aria-label', off ? 'Activar el sonido' : 'Quitar el sonido'); audio.mute(off) }
	const room = (h, k) => info.rooms.findIndex((r) => r.h === h && r.k === k)
	/** A spot in a room with its back to the nearest wall, facing the longest view. */
	function stand(h, k) { const i = room(h, k), s = place.spot(i, 0.6, place.random, place.posts.map(([x, z, r]) => ({ x, z, r })).filter((p) => Math.hypot(p.x - info.rooms[i].x, p.z - info.rooms[i].z) < 8)); let best = 0, yaw = s.face; for (let a = 0; a < 6.28; a += 0.2) { let d = 0; while (d < 9 && !place.solid(s.x + Math.sin(a) * d, s.z + Math.cos(a) * d, 0.2)) d += 0.2; if (d > best) { best = d; yaw = a } } return [s.x, s.z, yaw] }
	const GO = { calle: () => [...start, 0], patio6: () => stand(6, 'patio'), casa10: () => stand(10, 'patio'), salon: () => stand(4, 'salon'), cocina: () => stand(3, 'cocina'), casa5: () => stand(5, 'patio'), castillo: () => [...info.look, Math.atan2(150 - info.look[0], -1550 - info.look[1])],
		puerta: () => { const g = info.trail.at(-1); return [...g, Math.PI] }, torre: () => { const h = place.halls.find((h) => h.k === 'mirador'); return [h.x, h.z, Math.PI, h.y] }, aljibe: () => { const h = place.halls.find((h) => h.k === 'aljibe'); return [...info.mouth, Math.atan2(h.x - info.mouth[0], h.z - info.mouth[1])] } }
	for (const d of doors.filter((d) => d.main && !d.home).sort((a, b) => a.h - b.h)) { // every excavated house, at its street door
		const b = document.createElement('button'); b.type = 'button'; b.textContent = d.h; b.setAttribute('aria-label', `Puerta de la casa ${d.h}`)
		b.onclick = () => { $('places').close(); const [x, z] = place.push(...d.out, 0.25); travel(x, z, Math.atan2(-d.nx, -d.nz)) }; $('houses').append(b)
	}
	for (const b of document.querySelectorAll('[data-go]')) b.onclick = () => { $('places').close(); const [x, z, yaw, y] = GO[b.dataset.go](); travel(x, z, yaw, 3.2, y) }

	async function enter() {
		$('enter').disabled = true; audio.start(); $('intro').classList.add('gone'); document.body.classList.add('playing')
		stage.focus()
		if (!query.has('v')) { await travel(...start, 0, 5.5) }
		playing = true; setTimeout(() => speak('voz-inicio'), 500)
	}
	return { setMoment, tick, enter, me, eye }
}

progress()
load().then(async (parts) => {
	const game = run(parts);
	await game.setMoment(MOMENTS[query.get('luz')] ? query.get('luz') : 'dia')
	// ?v=x,z,yaw,pitch opens on an exact view, for sharing one.
	const v = query.get('v')?.split(',').map(Number)
	if (v?.every(Number.isFinite)) { game.me.x = v[0]; game.me.z = v[1]; game.me.y = parts.place.height(v[0], v[1]); game.me.yaw = v[2] ?? 0; game.eye.yaw = (v[2] ?? 0) + Math.PI; game.eye.pitch = v[3] ?? 0.16 }
	await renderer.compileAsync(scene, camera)
	renderer.setAnimationLoop(game.tick)
	$('year').textContent = THEN; $('intro').classList.add('ready'); $('enter').disabled = false; $('enter').onclick = game.enter; $('enter').focus({ preventScroll: true })
}).catch((e) => {
	console.error(e)
	$('intro').classList.add('failed'); $('status').textContent = renderer.getContext() ? 'No se ha podido cargar Siyâsa. Comprueba la conexión y recarga la página.' : 'Tu navegador no puede mostrar gráficos 3D.'
})
