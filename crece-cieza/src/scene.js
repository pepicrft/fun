import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { loadLand, EDGE, HALF, REACH, CELL, SIDE, PAINT, hash, noise, smooth, mix, clamp } from './land.js'
import { City, FLOOR, MAX_HOUSES, MAX_TREES, WALL } from './city.js'
import * as M from './materials.js'
import { Detail } from './detail.js'

const color = (hex) => new THREE.Color(hex)
export const LIGHTS = {
	dia: { name: 'Día', sun: [0.62, 0.72, 0.5], light: '#fff1d8', power: 3.1, fill: '#bfe0f5', bounce: '#c9a883', ambient: 1.75, top: '#3f93d2', mid: '#bfe3f0', low: '#8cc4e2', halo: '#fff0cf', bright: '#ffffff', shade: '#a9c4de', glint: 0.5, night: 0 },
	tarde: { name: 'Atardecer', sun: [-0.86, 0.34, 0.42], light: '#ffcfa3', power: 4.6, fill: '#d9c8e2', bounce: '#b99484', ambient: 2.1, top: '#8d7fb3', mid: '#f3a883', low: '#a87ba3', halo: '#ffb46a', bright: '#ffdcc0', shade: '#b07d9d', glint: 0.8, night: 0.22 },
	noche: { name: 'Noche', sun: [0.5, 0.62, -0.55], light: '#a9bdff', power: 1.5, fill: '#7288c8', bounce: '#4a4468', ambient: 1.15, top: '#0a0f2c', mid: '#28356b', low: '#141a42', halo: '#5b6cae', bright: '#5e6fa8', shade: '#232c5c', glint: 0.18, night: 1 },
}

const CHUNK = 500 // metres per side of the pieces that are skipped when off screen
const CHUNKS = (HALF * 2) / CHUNK
const cell = (v) => clamp(Math.floor((v + HALF) / CHUNK), 0, CHUNKS - 1)

const texture = async (url, srgb) => {
	const t = await new THREE.TextureLoader().loadAsync(url)
	t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
	t.anisotropy = 8
	return t
}

export async function createScene(canvas) {
	const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
	renderer.toneMapping = THREE.ACESFilmicToneMapping
	renderer.toneMappingExposure = 0.92
	renderer.shadowMap.enabled = true
	renderer.shadowMap.type = THREE.PCFShadowMap
	renderer.shadowMap.autoUpdate = false
	const phone = matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) < 700
	const big = !phone && renderer.capabilities.maxTextureSize >= 4096
	const [photo, mask] = await Promise.all([texture(big ? 'foto.webp' : 'foto-m.webp', true), texture('mapa.png', false)])
	const land = await loadLand(mask.image)
	return new Scene(renderer, canvas, land, photo, mask, big)
}

class Scene {
	constructor(renderer, canvas, land, photo, mask, big) {
		Object.assign(this, { renderer, land, big })
		this.simple = big ? 2000 : 800 // metres from which trees are drawn with fewer triangles
		this.city = new City(land)
		this.time = 0
		this.scene = new THREE.Scene()
		this.camera = new THREE.PerspectiveCamera(36, 1, 10, 30000)
		this.scene.fog = new THREE.Fog('#fff', 3500, 15000)
		this.still = matchMedia('(prefers-reduced-motion: reduce)').matches

		this.detail = new Detail(renderer, big ? 4096 : 2048)
		const paint = new THREE.DataTexture(land.paint, PAINT, PAINT)
		paint.magFilter = paint.minFilter = THREE.LinearFilter
		this.paint = paint
		const edge = new THREE.DataTexture(Uint16Array.from(land.edge, THREE.DataUtils.toHalfFloat), land.edge.length, 1, THREE.RedFormat, THREE.HalfFloatType)
		edge.magFilter = edge.minFilter = THREE.LinearFilter
		edge.wrapS = THREE.RepeatWrapping
		for (const t of [paint, edge]) t.needsUpdate = true
		M.shared.uPhoto.value = photo; M.shared.uMask.value = mask; M.shared.uPaint.value = paint; M.shared.uEdge.value = edge; M.shared.uLeaves.value = leafTexture()

		const add = (geometry, material, { cast = true, receive = true, depth } = {}) => {
			const m = new THREE.Mesh(geometry, material)
			m.castShadow = cast; m.receiveShadow = receive; m.frustumCulled = !!geometry.boundingSphere
			if (depth) m.customDepthMaterial = depth
			this.scene.add(m)
			return m
		}
		this.sky = add(new THREE.SphereGeometry(1, 48, 32), M.skyMaterial(), { cast: false, receive: false })
		this.sky.renderOrder = -1
		const ground = M.terrainMaterial(), town = M.realMaterial(), leaves = M.treeMaterial(), depth = M.treeDepth()
		this.ground = terrain(land).map(([near, far]) => ({ near, far, mesh: add(near, ground) }))
		this.rock = M.rockMaterial()
		add(underside(land), this.rock)
		for (const g of realBuildings(land)) add(g, town)

		this.houses = instances(prism(), { iA: 4, iB: 4, iC: 4, iD: 4 }, MAX_HOUSES)
		add(this.houses, M.prismMaterial(), { depth: M.prismDepth() })
		const landmarks = instances(prism(), { iA: 4, iB: 4, iC: 4, iD: 4 }, 24)
		monuments(land).forEach((h) => pushHouse(landmarks, h, -10))
		add(landmarks, M.prismMaterial(), { depth: M.prismDepth() })

		const t = land.map.trees, full = tree(), plain = distantTree(), groves = new Map()
		const step = big ? 1 : 2
		for (let i = 0; i < t.length / 3; i += step) {
			const x = t[i * 3] / 10 - HALF, z = t[i * 3 + 1] / 10 - HALF, k = cell(z) * CHUNKS + cell(x)
			if (land.outside(x, z) < -6) groves.set(k, [...(groves.get(k) ?? []), { iA: [x, land.real(x, z) - 0.3, z, t[i * 3 + 2] / 11], iB: [hash(i, 2) * 0.99, -10] }])
		}
		this.groves = [...groves].map(([k, list]) => {
			const near = instances(full, { iA: 4, iB: 2 }, list.length)
			for (const one of list) push(near, one)
			near.boundingSphere = bounds(land, k)
			const far = sharing(near, plain)
			return { near, far, mesh: add(near, leaves, { depth }) }
		})
		this.trees = instances(full, { iA: 4, iB: 2 }, MAX_TREES)
		this.planted = { near: this.trees, far: sharing(this.trees, plain), mesh: add(this.trees, leaves, { depth }) }

		this.newLand = M.newLandMaterial()
		this.chunks = new Map()
		this.dirty = new Set()

		this.fall = add(waterfall(land), M.fallMaterial(), { cast: false, receive: false })
		this.fall.renderOrder = 1
		this.clouds = add(puffs(), M.cloudMaterial(), { cast: false, receive: false })
		this.clouds.renderOrder = 2

		this.sun = new THREE.DirectionalLight()
		this.sun.castShadow = true
		this.sun.shadow.mapSize.setScalar(big ? 4096 : 2048)
		this.fill = new THREE.HemisphereLight()
		this.scene.add(this.sun, this.sun.target, this.fill)

		const ring = new THREE.BufferGeometry()
		ring.setAttribute('position', new THREE.BufferAttribute(new Float32Array(97 * 3), 3))
		this.ring = new THREE.Line(ring, new THREE.LineBasicMaterial({ color: '#fff', depthTest: false, transparent: true, fog: false, toneMapped: false }))
		this.ring.frustumCulled = false; this.ring.renderOrder = 5; this.ring.visible = false
		this.scene.add(this.ring)

		const c = (this.controls = new OrbitControls(this.camera, canvas))
		c.enableDamping = !this.still
		c.dampingFactor = 0.09
		c.minDistance = 160; c.maxDistance = 7500
		c.maxPolarAngle = 1.95
		c.zoomToCursor = true
		new ResizeObserver(() => this.resize()).observe(canvas)
		this.resize()
		this.home()
		this.setLight('dia')
	}

	resize() {
		const { clientWidth: w, clientHeight: h } = this.renderer.domElement
		if (!w || !h) return
		this.ratio ??= Math.min(devicePixelRatio, this.big ? 2 : 1.75)
		this.renderer.setPixelRatio(this.ratio)
		this.renderer.setSize(w, h, false)
		this.camera.aspect = w / h
		this.camera.fov = w < h ? 50 : 36
		this.camera.updateProjectionMatrix()
	}

	setLight(id) {
		const l = LIGHTS[id], u = M.shared
		this.light = id
		u.uSun.value.set(...l.sun).normalize()
		u.uNight.value = l.night
		u.uGlint.value.set(l.light).multiplyScalar(l.glint)
		this.sun.color.set(l.light); this.sun.intensity = l.power
		this.fill.color.set(l.fill); this.fill.groundColor.set(l.bounce); this.fill.intensity = l.ambient
		this.scene.fog.color.set(l.mid).lerp(color(l.low), 0.35)
		const sky = this.sky.material.uniforms, cloud = this.clouds.material.uniforms
		sky.uTop.value.set(l.top); sky.uMid.value.set(l.mid); sky.uLow.value.set(l.low); sky.uHalo.value.set(l.halo)
		cloud.uBright.value.set(l.bright); cloud.uShade.value.set(l.shade); this.fall.material.uniforms.uBright.value.set(l.bright)
		this.shadowKey = null
	}

	setView({ x, z, d, az, pol }) {
		const t = this.controls.target.set(x, clamp(this.land.height(x, z), -50, 200), z)
		this.camera.position.setFromSphericalCoords(d, pol, az).add(t)
		this.controls.update()
	}

	/** The whole island, from further back on a narrow screen. */
	home() { this.setView({ x: 60, z: 260, d: this.camera.aspect < 1 ? 7200 : 5300, az: 0.5, pol: 1.14 }) }

	getView() {
		const { target } = this.controls
		return { x: target.x, z: target.z, d: this.controls.getDistance(), az: this.controls.getAzimuthalAngle(), pol: this.controls.getPolarAngle() }
	}

	/** Where a pointer lands on the ground, in map metres. */
	pick(clientX, clientY) {
		const b = this.renderer.domElement.getBoundingClientRect()
		const p = new THREE.Vector3(((clientX - b.left) / b.width) * 2 - 1, 1 - ((clientY - b.top) / b.height) * 2, 0.5).unproject(this.camera)
		return this.land.hit(this.camera.position, p.sub(this.camera.position).normalize())
	}

	showRing(p, r, hex) {
		this.ring.visible = !!p
		if (!p) return
		const a = this.ring.geometry.attributes.position
		for (let i = 0; i <= 96; i++) {
			const x = p.x + Math.cos((i / 48) * Math.PI) * r, z = p.z + Math.sin((i / 48) * Math.PI) * r
			a.setXYZ(i, x, this.land.height(x, z) + 3, z)
		}
		a.needsUpdate = true
		this.ring.material.color.set(hex)
	}

	/** One brush segment. tool is a style index, or -1 to erase. */
	stroke(a, b, { style, r, level }, born) {
		const box = this.land.brush(a.x, a.z, b.x, b.z, r, style)
		// Send only the painted rows to the GPU, not the whole 4 MB.
		const [p0, q0, p1, q1] = box.map((v, k) => clamp(Math[k < 2 ? 'floor' : 'ceil'](((v + REACH) / (REACH * 2)) * PAINT), 0, PAINT - 1))
		for (let q = q0; q <= q1; q++) this.paint.addUpdateRange((q * PAINT + p0) * 4, (p1 - p0 + 1) * 4)
		this.paint.needsUpdate = true
		const [i0, j0, i1, j1] = box.map((v) => clamp(Math.floor((v + REACH) / CELL / 32), 0, 15))
		for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.dirty.add(j * 64 + i)
		const gone = this.city.remove(a.x, a.z, b.x, b.z, r + 8, style)
		const made = style < 0 ? [] : this.city.grow(a.x, a.z, b.x, b.z, r, style, level, born)
		if (gone || made.replaced) this.stale = true
		else if (!this.stale) for (const lot of made) this.addLot(lot)
		for (const lot of made) this.awake = Math.max(this.awake ?? 0, lot.born + 1)
		this.shadowKey = null
	}

	addLot(lot) {
		for (const h of lot.houses) pushHouse(this.houses, h, lot.born)
		for (const [x, y, z, size, kind] of lot.trees) push(this.trees, { iA: [x, y, z, size], iB: [kind, lot.born] })
	}

	/** Back to the real Cieza. */
	clear() {
		this.city.clear(); this.land.clear()
		this.paint.needsUpdate = this.stale = this.repaint = true
		for (const k of this.chunks.keys()) this.dirty.add(k)
		this.shadowKey = null
	}

	/** Applies pending edits to the GPU buffers. */
	flush() {
		if (this.repaint) { this.repaint = false; this.paint.clearUpdateRanges() }
		if (this.stale) {
			this.stale = false
			this.houses.instanceCount = this.trees.instanceCount = 0
			for (const lot of this.city.lots.values()) this.addLot(lot)
		}
		for (const g of [this.houses, this.trees]) {
			const { from } = g.userData
			if (from === undefined) continue
			for (const a of Object.values(g.attributes)) if (a.isInstancedBufferAttribute) a.addUpdateRange(from * a.itemSize, (g.instanceCount - from) * a.itemSize)
			g.userData.from = undefined
		}
		for (const k of this.dirty) {
			const geometries = chunk(this.land, k % 64, Math.floor(k / 64)), old = this.chunks.get(k)
			old?.forEach((m) => { this.scene.remove(m); m.geometry.dispose() })
			this.chunks.delete(k)
			if (!geometries) continue
			const pair = geometries.map((g, i) => {
				const m = new THREE.Mesh(g, i ? this.rock : this.newLand)
				m.castShadow = m.receiveShadow = true
				this.scene.add(m)
				return m
			})
			this.chunks.set(k, pair)
		}
		this.dirty.clear()
	}

	/** Swaps in simple trees where the full ones would be a few pixels tall. */
	thin() {
		const eye = this.camera.position
		for (const { near, far, mesh } of this.groves) mesh.geometry = near.boundingSphere.distanceToPoint(eye) > this.simple ? far : near
		// The whole island on a phone: every other terrain sample is enough.
		const wide = !this.big && this.controls.getDistance() > 3500
		for (const { near, far, mesh } of this.ground) mesh.geometry = wide ? far : near
		const { near, far, mesh } = this.planted
		far.instanceCount = near.instanceCount
		mesh.geometry = this.controls.getDistance() > this.simple * 1.6 ? far : near
	}

	/** Shadows cover what the camera looks at, and are redrawn only when that changes. */
	aimSun() {
		const { target } = this.controls, d = this.controls.getDistance()
		const span = clamp(d * 0.85, 420, 2700), step = span / 6
		const x = Math.round(target.x / step) * step, z = Math.round(target.z / step) * step, s = Math.round(Math.log2(span) * 3)
		const growing = this.time < (this.awake ?? 0) && Math.floor(this.time * 12)
		const key = [x, z, s, growing].join()
		if (key === this.shadowKey) return
		this.shadowKey = key
		const half = 2 ** (s / 3) * 1.15, { camera } = this.sun.shadow
		this.sun.target.position.set(x, 60, z)
		this.sun.position.copy(M.shared.uSun.value).multiplyScalar(5000).add(this.sun.target.position)
		this.sun.target.updateMatrixWorld()
		Object.assign(camera, { left: -half, right: half, top: half, bottom: -half, near: 1000, far: 9500 })
		camera.updateProjectionMatrix()
		this.sun.shadow.normalBias = half / (this.big ? 700 : 400)
		this.sun.shadow.bias = -0.0004
		this.renderer.shadowMap.needsUpdate = true
	}

	frame(dt) {
		this.time += dt
		M.shared.uTime.value = this.time
		const { controls, camera } = this
		controls.update()
		// Keep the target near the map and the camera out of the ground.
		const t = controls.target, r = Math.hypot(t.x, t.z)
		if (r > 3600) { t.x *= 3600 / r; t.z *= 3600 / r }
		t.y = clamp(t.y, -300, 420)
		if (this.land.outside(camera.position.x, camera.position.z) < 0 && camera.position.y > -40)
			camera.position.y = Math.max(camera.position.y, this.land.real(camera.position.x, camera.position.z) + 12)
		const d = controls.getDistance()
		camera.near = clamp(d * 0.03, 4, 120); camera.updateProjectionMatrix()
		// The ground in view starts a little nearer than the point the camera looks at.
		const lean = Math.min(0.2, 260 / d)
		this.detail.update(mix(t.x, camera.position.x, lean), mix(t.z, camera.position.z, lean), d, dt)
		this.flush()
		this.thin()
		this.aimSun()
		this.sortClouds(this.still ? 0 : this.time)
		this.renderer.render(this.scene, camera)
	}

	/** Lowers the resolution when the device cannot keep up. */
	ease() { this.ratio = Math.max(0.75, this.ratio * 0.8); this.resize() }

	sortClouds(time) {
		const g = this.clouds.geometry, { puffs } = g.userData, eye = this.camera.position
		const c = Math.cos(time * 0.004), s = Math.sin(time * 0.004)
		for (const p of puffs) { p.wx = p.x * c - p.z * s; p.wz = p.x * s + p.z * c; p.far = (p.wx - eye.x) ** 2 + (p.y - eye.y) ** 2 + (p.wz - eye.z) ** 2 }
		puffs.sort((a, b) => b.far - a.far)
		puffs.forEach((p, i) => { g.attributes.iPuff.setXYZW(i, p.wx, p.y, p.wz, p.size); g.attributes.iLook.setXY(i, p.seed, p.lift) })
		g.attributes.iPuff.needsUpdate = g.attributes.iLook.needsUpdate = true
	}

	/** Screen position of a map point, or null when it is off screen or behind a hill. */
	project(x, z, up) {
		const y = this.land.height(x, z) + up, p = new THREE.Vector3(x, y, z), eye = this.camera.position
		for (let i = 1; i < 40; i++) {
			const t = i / 40, sx = mix(x, eye.x, t), sz = mix(z, eye.z, t)
			if (this.land.outside(sx, sz) < 0 && mix(y, eye.y, t) < this.land.real(sx, sz)) return null
		}
		p.project(this.camera)
		const { clientWidth: w, clientHeight: h } = this.renderer.domElement
		return p.z < 1 && Math.abs(p.x) < 0.95 && Math.abs(p.y) < 0.9 ? [((p.x + 1) / 2) * w, ((1 - p.y) / 2) * h] : null
	}

	photo() {
		this.ring.visible = false
		this.renderer.render(this.scene, this.camera)
		return new Promise((done) => this.renderer.domElement.toBlob(done, 'image/png'))
	}
}

function buffer(position, extra = {}, index) {
	const g = new THREE.BufferGeometry()
	g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
	for (const [k, [a, n]] of Object.entries(extra)) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n))
	if (index) g.setIndex(index)
	return g
}

function terrain(land) {
	const n = 401, position = new Float32Array(n * n * 3), index = Array.from({ length: CHUNKS ** 2 }, () => [[], []])
	for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++) {
		const x = i * 10 - HALF, z = j * 10 - HALF
		position[k++] = x; position[k++] = land.real(x, z); position[k++] = z
		if (i && j && land.outside(x - 5, z - 5) < 20) { const c = j * n + i, a = c - n - 1; const [fine, coarse] = index[cell(z - 5) * CHUNKS + cell(x - 5)]; fine.push(a, c - 1, c, a, c, a + 1); if (i % 2 === 0 && j % 2 === 0) { const b = a - n - 1; coarse.push(b, c - 2, c, b, c, b + 2) } }
	}
	const g = buffer(position, {}, index.flatMap((k) => k[0]))
	g.computeVertexNormals()
	return index.map((both, k) => both.map((list) => {
		const part = new THREE.BufferGeometry()
		Object.assign(part.attributes, g.attributes)
		part.setIndex(new THREE.Uint32BufferAttribute(list, 1))
		part.boundingSphere = bounds(land, k)
		return part
	}))
}

/** A cliff all round, then rock that tapers to a few ragged points. */
function underside(land) {
	const around = EDGE, rings = 22, position = [], index = []
	for (let k = 0; k <= rings; k++) for (let i = 0; i < around; i++) {
		const a = (i / around) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), R = land.edge[i] + 0.5, top = land.rims[0][i]
		const t = Math.max(0, k - 2) / (rings - 2), r = R * (k < 2 ? 1 : (1 - t) ** 0.85)
		const x = c * r, z = s * r
		const crag = noise(x / 420, z / 420, 31) * 0.62 + noise(x / 150, z / 150, 32) * 0.28 + noise(x / 55, z / 55, 33) * 0.1
		const depth = k === 0 ? 0 : k === 1 ? 16 : 70 + 170 * noise(c * 9 + 9, s * 9 + 9, 34) + 2100 * t ** 0.62 * crag ** 1.6
		position.push(x, mix(top, Math.min(top, 10), smooth(0, 0.3, t)) - depth, z)
		if (k) { const p = (k - 1) * around + i, q = (k - 1) * around + ((i + 1) % around); index.push(p, q, q + around, p, q + around, p + around) }
	}
	const g = buffer(position, {}, index)
	g.computeVertexNormals()
	return g
}

function realBuildings(land) {
	const { heads, corners, courts } = land.map
	const parts = Array.from({ length: CHUNKS ** 2 }, () => ({ position: [], normal: [], face: [], tall: [] }))
	let at = 0, id = 0, court = 0, position, normal, face, tall
	const vertex = (x, y, z, nx, ny, nz, u, h, look, surface, t) => { position.push(x, y, z); normal.push(nx, ny, nz); face.push(u, h, look, surface); tall.push(t) }
	for (let b = 0; b < heads.length; b += 5, id++) {
		const floors = heads[b], tiled = heads[b + 1], n = heads[b + 2], pts = [], holes = []
		let ground = 0, low = Infinity, outside = false
		for (let i = 0; i < n; i++, at++) {
			const x = corners[at * 2] / 10 - HALF, z = corners[at * 2 + 1] / 10 - HALF, y = land.real(x, z)
			pts.push(new THREE.Vector2(x, z)); ground += y / n; low = Math.min(low, y)
			outside ||= land.outside(x, z) > -4
		}
		for (let k = 0; k < heads[b + 3]; k++) {
			const ring = []
			for (let i = courts[court++]; i > 0; i--, at++) ring.push(new THREE.Vector2(corners[at * 2] / 10 - HALF, corners[at * 2 + 1] / 10 - HALF))
			holes.push(ring)
		}
		if (outside) continue
		;({ position, normal, face, tall } = parts[cell(pts[0].y) * CHUNKS + cell(pts[0].x)])
		const T = heads[b + 4] / 4 + (hash(id, 5) - 0.5) * 0.4, top = ground + T, base = low - 1.5
		// Rows of windows follow the floors, except in halls and churches, which are far taller than their floors.
		const rows = T / floors > 4.6 ? Math.round(T / 3.6) : floors, scale = (rows * FLOOR) / T
		const look = (floors > 3 ? WALL.block : rows > floors && T > 8 ? WALL.stone : WALL.plaster) + hash(id, 6) * 0.99
		for (const ring of [pts, ...holes]) for (let i = 0; i < ring.length; i++) {
			const a = ring[i], c = ring[(i + 1) % ring.length], l = a.distanceTo(c) || 1, nx = -(c.y - a.y) / l, nz = (c.x - a.x) / l
			for (const [p, y, u] of [[a, base, 0], [c, base, l], [c, top, l], [a, base, 0], [c, top, l], [a, top, 0]]) vertex(p.x, y, p.y, nx, 0, nz, u, (y - ground) * scale, look, 0, rows * FLOOR)
		}
		if (tiled) {
			// Ridge along the longer side.
			const q = pts[0].distanceTo(pts[1]) + pts[2].distanceTo(pts[3]) > pts[1].distanceTo(pts[2]) + pts[3].distanceTo(pts[0]) ? [pts[3], pts[0], pts[1], pts[2]] : pts
			const r0 = q[0].clone().add(q[1]).multiplyScalar(0.5), r1 = q[2].clone().add(q[3]).multiplyScalar(0.5), high = top + Math.min(2.4, q[0].distanceTo(q[1]) * 0.17)
			const A = new THREE.Vector3(), B = new THREE.Vector3()
			const tri = (surface, ...ps) => {
				A.set(ps[1][0].x - ps[0][0].x, ps[1][1] - ps[0][1], ps[1][0].y - ps[0][0].y); B.set(ps[2][0].x - ps[0][0].x, ps[2][1] - ps[0][1], ps[2][0].y - ps[0][0].y)
				A.cross(B).normalize()
				for (const [p, y] of ps) vertex(p.x, y, p.y, A.x, A.y, A.z, 0, T + 1, look, surface, T)
			}
			const [c0, c1, c2, c3] = q.map((p) => [p, top]), R0 = [r0, high], R1 = [r1, high]
			tri(1, c3, c0, R0); tri(1, c3, R0, R1); tri(1, c1, c2, R1); tri(1, c1, R1, R0); tri(0, c0, c1, R0); tri(0, c2, c3, R1)
		} else for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(pts, holes)) {
			const all = holes.length ? [pts, ...holes].flat() : pts
			const flip = (all[j].x - all[i].x) * (all[k].y - all[i].y) - (all[j].y - all[i].y) * (all[k].x - all[i].x) > 0
			for (const v of flip ? [i, k, j] : [i, j, k]) vertex(all[v].x, top, all[v].y, 0, 1, 0, 0, T, look, 1, T)
		}
	}
	return parts.map((p, k) => {
		const g = buffer(p.position, { normal: [p.normal, 3], aFace: [p.face, 4], aTall: [p.tall, 1] })
		g.boundingSphere = bounds(land, k)
		return g
	})
}

/** A sphere around one piece of the map, with room for buildings that cross its border. */
function bounds(land, k) {
	const x = (k % CHUNKS) * CHUNK - HALF, z = Math.floor(k / CHUNKS) * CHUNK - HALF
	let low = Infinity, high = -Infinity
	for (let i = 0; i <= CHUNK; i += 20) for (let j = 0; j <= CHUNK; j += 20) { const y = land.real(x + i, z + j); low = Math.min(low, y); high = Math.max(high, y) }
	return new THREE.Sphere(new THREE.Vector3(x + CHUNK / 2, (low + high) / 2 + 10, z + CHUNK / 2), Math.hypot(CHUNK * 0.71 + 40, (high - low) / 2 + 40))
}

/** Basílica de la Asunción's tower and the castle on La Atalaya, which the Catastro has as flat blocks or not at all. */
function monuments(land) {
	const out = []
	const box = (x, z, w, d, angle, floors, roof, seed) => {
		const c = Math.cos(angle), s = Math.sin(angle), q = [[-w, -d], [-w, d], [w, d], [w, -d]].map(([u, v]) => [x + (u * c - v * s) / 2, z + (u * s + v * c) / 2])
		const hs = q.map(([a, b]) => land.height(a, b)), ground = (Math.min(...hs) + Math.max(...hs)) / 2
		out.push([...q.flat(), Math.min(...hs) - 3, ground + floors * FLOOR, roof, WALL.stone + seed, floors, ground])
	}
	const at = (e, n) => [e - 638200, 4233500 - n]
	const [bx, bz] = at(637617.5, 4233267.5) // 35 m tall in the LiDAR survey
	box(bx, bz, 7.5, 7.5, -0.5, 9.5, -5.5, 0.3)
	const [cx, cz] = at(637849, 4232126)
	for (const [dx, dz, w, d] of [[0, -14, 44, 2.5], [0, 14, 44, 2.5], [-22, 0, 2.5, 28], [22, 0, 2.5, 28]]) box(cx + dx, cz + dz, w, d, 0, 2, 0, 0.7)
	for (const [dx, dz] of [[-22, -14], [22, -14], [-22, 14], [22, 14]]) box(cx + dx, cz + dz, 8, 8, 0, 3.4, 0, 0.8)
	box(cx - 6, cz, 12, 12, 0, 5, 0, 0.75)
	return out
}

function instances(geometry, attributes, max) {
	const g = new THREE.InstancedBufferGeometry()
	g.index = geometry.index
	Object.assign(g.attributes, geometry.attributes)
	for (const [k, n] of Object.entries(attributes)) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(max * n), n))
	g.instanceCount = 0
	return g
}

/** Another shape for the same instances, without copying them. */
function sharing(g, geometry) {
	const other = new THREE.InstancedBufferGeometry()
	Object.assign(other.attributes, geometry.attributes)
	for (const [k, a] of Object.entries(g.attributes)) if (a.isInstancedBufferAttribute) other.setAttribute(k, a)
	other.instanceCount = g.instanceCount
	other.boundingSphere = g.boundingSphere
	return other
}

function push(g, values) {
	const i = g.instanceCount++
	for (const [k, v] of Object.entries(values)) {
		const a = g.attributes[k]
		a.array.set(v, i * a.itemSize)
		a.needsUpdate = true
	}
	g.userData.from = Math.min(g.userData.from ?? i, i)
}
const pushHouse = (g, h, born) => push(g, { iA: h.slice(0, 4), iB: h.slice(4, 8), iC: h.slice(8, 12), iD: [born, h[12], h[13], 0] })

/** Corner numbers: 0-3 base, 4-7 top, 8 and 9 the ridge. The shader places them. */
function prism() {
	const corner = [], facet = []
	const face = (roof, abc, ...points) => points.forEach((p) => { corner.push(p, 0, 0, 0); facet.push(...abc, roof) })
	for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; face(0, [i, j, j + 4], i, j, j + 4, i, j + 4, i + 4) }
	face(1, [7, 4, 8], 7, 4, 8, 7, 8, 9)
	face(1, [5, 6, 9], 5, 6, 9, 5, 9, 8)
	face(0.2, [4, 5, 8], 4, 5, 8)
	face(0.2, [6, 7, 9], 6, 7, 9)
	return buffer(new Array(corner.length / 4 * 3).fill(0), { aCorner: [corner, 4], aFacet: [facet, 4] })
}

/** Crossed cards of leaves around a core, on a three-sided trunk. */
function tree() {
	const position = [], normal = [], leaf = [], centre = new THREE.Vector3(0, 0.66, 0)
	const vertex = (p, n, u, v) => { position.push(p.x, p.y, p.z); normal.push(n.x, n.y, n.z); leaf.push(u, v) }
	const core = new THREE.IcosahedronGeometry(0.33, 0).attributes.position, p = new THREE.Vector3()
	for (let i = 0; i < core.count; i++) { p.fromBufferAttribute(core, i); vertex(p.clone().multiply({ x: 1, y: 0.8, z: 1 }).add(centre), p.clone().normalize(), -1, 0) }
	for (let k = 0; k < 9; k++) {
		const turn = k * 2.4, rise = 1 - (2 * (k + 0.5)) / 9, out = Math.sqrt(1 - rise * rise)
		const facing = new THREE.Vector3(Math.cos(turn) * out, rise, Math.sin(turn) * out)
		const middle = facing.clone().multiply({ x: 0.24, y: 0.2, z: 0.24 }).add(centre)
		const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), facing), size = 0.36 + 0.07 * hash(k, 3)
		const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => ({ u: (x + 1) / 2, v: (y + 1) / 2, p: new THREE.Vector3(x * size, y * size, 0).applyQuaternion(q).add(middle) }))
		for (const i of [0, 1, 2, 0, 2, 3]) { const c = corners[i], n = c.p.clone().sub(centre).normalize(); n.y += 0.25; vertex(c.p, n.normalize(), c.u, c.v) }
	}
	for (let i = 0; i < 3; i++) {
		const [a, b] = [i, i + 1].map((k) => new THREE.Vector3(Math.cos((k / 3) * Math.PI * 2), 0, Math.sin((k / 3) * Math.PI * 2)))
		for (const [n, y] of [[a, 0], [b, 0.45], [b, 0], [a, 0], [a, 0.45], [b, 0.45]]) vertex(n.clone().multiplyScalar(0.035).setY(y), n, -2, 0)
	}
	return buffer(position, { normal: [normal, 3], aLeaf: [leaf, 2] })
}

/** Eight solid triangles, for trees a few pixels tall. */
function distantTree() {
	const { position } = new THREE.OctahedronGeometry(1, 0).attributes, at = [], normal = [], leaf = []
	for (let i = 0; i < position.count; i++) {
		const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)]
		at.push(x * 0.56, 0.62 + y * 0.5, z * 0.56); normal.push(x, y + 0.25, z); leaf.push(-1, 0)
	}
	return buffer(at, { normal: [normal, 3], aLeaf: [leaf, 2] })
}

/** A round spray of leaves. Red holds the brightness of each leaf. */
function leafTexture() {
	const size = 256, c = Object.assign(document.createElement('canvas'), { width: size, height: size }).getContext('2d')
	for (let i = 0; i < 620; i++) {
		const a = hash(i, 1, 90) * Math.PI * 2, r = Math.sqrt(hash(i, 2, 90)) * (0.72 + 0.28 * hash(Math.floor(a * 2.2), 5, 90)) * 118, l = 0.5 + 0.5 * hash(i, 3, 90) * (0.55 + 0.45 * i / 620)
		c.save()
		c.translate(size / 2 + Math.cos(a) * r, size / 2 + Math.sin(a) * r); c.rotate(hash(i, 4, 90) * 6.28)
		c.fillStyle = `rgb(${l * 255},0,0)`
		c.beginPath(); c.ellipse(0, 0, 9, 4.6, 0, 0, 6.3); c.fill(); c.restore()
	}
	const t = new THREE.CanvasTexture(c.canvas)
	t.premultiplyAlpha = true
	t.anisotropy = 4
	return t
}

/** Land added in one 512 m square: the top and the rock below it, or null when there is none. */
function chunk(land, ci, cj) {
	const top = [], normal = [], rock = [], n = 32
	const at = (i, j) => {
		const x = i * CELL - REACH, z = j * CELL - REACH, inside = i >= 0 && j >= 0 && i < SIDE && j < SIDE
		const grown = inside ? land.field[j * SIDE + i] : -1e3
		return { x, z, grown, f: Math.min(grown, land.outside(x, z) + 14) }
	}
	const finish = (p) => {
		p.y = land.height(p.x, p.z) - (land.outside(p.x, p.z) < 4 ? 1.2 : 0)
		const deep = Math.max(0, p.grown), crag = noise(p.x / 60, p.z / 60, 35) * 0.65 + noise(p.x / 23, p.z / 23, 36) * 0.35
		p.b = p.y - 9 - 5 * crag - 2.1 * deep ** 0.94 * (0.35 + crag)
		const e = 6
		p.nx = (land.height(p.x - e, p.z) - land.height(p.x + e, p.z)) / (2 * e); p.nz = (land.height(p.x, p.z - e) - land.height(p.x, p.z + e)) / (2 * e)
		return p
	}
	const emit = (list, p, y) => list.push(p.x, y, p.z)
	const cross = (a, b) => { const t = a.f / (a.f - b.f); return finish({ x: mix(a.x, b.x, t), z: mix(a.z, b.z, t), grown: mix(a.grown, b.grown, t), rim: true }) }
	for (let j = cj * n; j < (cj + 1) * n; j++) for (let i = ci * n; i < (ci + 1) * n; i++) {
		const c = [at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j)]
		if (c.every((p) => p.f <= 0)) continue
		const poly = []
		for (let k = 0; k < 4; k++) {
			const a = c[k], b = c[(k + 1) % 4]
			if (a.f > 0) poly.push(finish(a))
			if (a.f > 0 !== b.f > 0) poly.push(cross(a, b))
		}
		for (let k = 1; k < poly.length - 1; k++) {
			for (const p of [poly[0], poly[k], poly[k + 1]]) { emit(top, p, p.y); normal.push(p.nx, 1, p.nz) }
			for (const p of [poly[0], poly[k + 1], poly[k]]) emit(rock, p, p.b)
		}
		for (let k = 0; k < poly.length; k++) {
			const a = poly[k], b = poly[(k + 1) % poly.length]
			if (!a.rim || !b.rim) continue
			emit(rock, a, a.y); emit(rock, a, a.b); emit(rock, b, b.b); emit(rock, a, a.y); emit(rock, b, b.b); emit(rock, b, b.y)
		}
	}
	if (!top.length) return null
	const ground = buffer(top, { normal: [normal, 3] }), below = buffer(rock)
	below.computeVertexNormals()
	return [ground, below]
}

/** The Segura leaves the map to the south, so there it falls off the island. */
function waterfall(land) {
	let best = null
	const n = land.edge.length, wet = (i) => { const a = (i / n) * Math.PI * 2, r = land.edge[i] - 6; return land.taken(Math.cos(a) * r, Math.sin(a) * r) & 1 }
	for (let i = n / 8; i < (n * 3) / 8; i++) if (wet(i)) { let j = i; while (wet(j + 1)) j++; if (!best || j - i > best[1] - best[0]) best = [i, j]; i = j }
	const position = [], uv = [], index = []
	if (best) {
		const [a, b] = best.map((i, k) => { const t = ((i + (k ? 0.5 : -0.5)) / n) * Math.PI * 2; return [Math.cos(t), Math.sin(t)] })
		const R = land.edge[best[0]], y = land.real(a[0] * (R - 8), a[1] * (R - 8)) + 0.5
		for (let k = 0; k <= 24; k++) for (const [p, u] of [[a, 0], [b, 1]]) {
			const t = k / 24, r = R - 2 + 46 * Math.sqrt(t)
			position.push(p[0] * r, y - 620 * t * t, p[1] * r); uv.push(u, t)
			if (k && u) { const q = k * 2; index.push(q - 2, q, q + 1, q - 2, q + 1, q - 1) }
		}
	}
	return buffer(position, { uv: [uv, 2] }, index)
}

function puffs() {
	const list = []
	for (let c = 0; c < 46; c++) {
		const a = hash(c, 1, 50) * Math.PI * 2, far = 2700 + hash(c, 2, 50) * 5200, size = 170 + hash(c, 3, 50) * 330
		const low = hash(c, 4, 50) < 0.72, y = low ? -950 + hash(c, 5, 50) * 700 : 500 + hash(c, 5, 50) * 700
		for (let k = 0, n = 7 + Math.floor(hash(c, 6, 50) * 6); k < n; k++) {
			const s = hash(c * 32 + k, 7, 50), side = (k / (n - 1) - 0.5) * 2, r = size * (0.55 + 0.5 * s) * (1.15 - 0.6 * Math.abs(side)), lift = hash(c * 32 + k, 8, 50)
			list.push({ x: Math.cos(a) * far - Math.sin(a) * side * size * 1.9, z: Math.sin(a) * far + Math.cos(a) * side * size * 1.9 + (s - 0.5) * size, y: y + lift * size * 0.6 * (1 - Math.abs(side)), size: r, seed: s, lift: lift * 0.7 - 0.15 })
		}
	}
	const g = instances(buffer([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], {}, [0, 1, 2, 0, 2, 3]), { iPuff: 4, iLook: 2 }, list.length)
	g.instanceCount = list.length
	g.userData.puffs = list
	return g
}
