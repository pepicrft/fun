import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { loadFigure, skinMaterial } from './figure.js'
import { buildHair, buildBeard, buildCrown, hairMaterial } from './hair.js'
import * as R from './regalia.js'
import * as T from './textures.js'

const PLACES = {
	calle: { env: 'dia', envI: 1.0, bgI: 0.9, blur: 0.05, turn: 2.2, key: ['#ffe9cc', 3.0, [2.2, 4.4, 3.4]], fill: ['#a9c4ff', 0.3], exposure: 0.92, bloom: 0.10 },
	noche: { env: 'noche', envI: 0.5, bgI: 0.32, blur: 0.04, turn: 2.6, key: ['#ffc98f', 2.3, [-1.6, 3.6, 3.6]], fill: ['#5877c8', 0.5], exposure: 0.85, bloom: 0.2 },
	templo: { env: 'ermita', envI: 0.75, bgI: 0.6, blur: 0.06, turn: 1.6, key: ['#ffdcae', 3.0, [1.8, 4.2, 3.2]], fill: ['#c9d8ff', 0.3], exposure: 0.9, bloom: 0.14 },
	estudio: { env: 'ermita', envI: 0.34, bgI: 0, blur: 0, turn: 1.6, key: ['#ffe3c2', 4.2, [2.0, 4.0, 2.8]], fill: ['#8fa8ff', 0.7], exposure: 1.0, bloom: 0.1 }
}

const VIEWS = {
	rostro: { at: [-0.03, 1.665, 0.02], from: [-0.12, 1.55, 1.0], span: 0.62 },
	torso: { at: [0, 1.38, 0], from: [0.25, 1.30, 1.6], span: 0.95 },
	falda: { at: [0, 0.90, 0], from: [0.25, 0.87, 1.7], span: 0.95 },
	cruz: { at: [0, 1.62, 0], from: [0.35, 1.35, 3], span: 1.95 },
	todo: { at: [0, 0.94, 0], from: [0.55, 0.55, 4], span: 2.8 }
}

const FLOWERS = { rosas: ['rose', '#9d0616', '#c21a2a'], blancas: ['rose', '#efe6d6', '#fffaf0'], lirios: ['lily', '#e9b50c', '#f7d64a'], moradas: ['lily', '#4c1c86', '#7e4bc0'], melocoton: ['rose', '#e58fa3', '#f6c1cb'] }

export async function createWorld(canvas, base, onProgress) {
	const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' })
	const coarse = matchMedia('(pointer: coarse)').matches
	renderer.setPixelRatio(Math.min(devicePixelRatio, coarse ? 1.75 : 2))
	renderer.toneMapping = THREE.ACESFilmicToneMapping
	renderer.shadowMap.enabled = true
	renderer.shadowMap.type = THREE.PCFShadowMap
	const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(28, 1, 0.05, 40)
	const controls = new OrbitControls(camera, canvas)
	Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, minDistance: 0.55, maxDistance: 11, minPolarAngle: 0.55, maxPolarAngle: 1.9, enablePan: false, rotateSpeed: 0.75 })

	const tl = new THREE.TextureLoader()
	let done = 0
	const track = (p) => p.then((v) => { onProgress(++done / 4); return v })
	const [fig, skinMap, lips] = await Promise.all([track(loadFigure(base)), track(tl.loadAsync(base + 'skin.webp')), track(tl.loadAsync(base + 'lips.webp'))])
	for (const t of [skinMap, lips]) t.anisotropy = 8

	const root = new THREE.Group(); scene.add(root)
	const add = (g, m, cast = true) => { const o = new THREE.Mesh(g, m); o.castShadow = cast; o.receiveShadow = true; root.add(o); return o }
	const metal = (color, roughness = 0.24, extra = {}) => new THREE.MeshPhysicalMaterial({ color, metalness: 1, roughness, ...extra })
	const GOLD = '#f0b859', SILVER = '#d5d8dd'

	// ---- the carving
	const skin = skinMaterial({ skin: skinMap, lips }), su = skin.userData.uniforms
	su.uHead.value.copy(fig.headInv)
	add(fig.geometry, skin)
	const eyeMat = new THREE.MeshPhysicalMaterial({ color: '#1c100a', roughness: 0.12, clearcoat: 1 })
	for (const [x, y, z, r] of fig.lm.eyes) add(new THREE.SphereGeometry(r * 0.93, 24, 18).translate(x, y, z), eyeMat, false)
	const hairMat = hairMaterial(), hair = add(new THREE.BufferGeometry(), hairMat), beard = add(new THREE.BufferGeometry(), hairMat)
	const thornMat = new THREE.MeshPhysicalMaterial({ color: '#6b4526', roughness: 0.55 }), crown = add(R.merge(buildCrown(fig)), thornMat)

	// ---- the cross touches the back; hands and foot are nailed to it
	let back = 1
	for (const build of [1, -1, 0]) {
		fig.shape(build)
		for (let i = 0; i < fig.pos.length; i += 3) if (Math.abs(fig.pos[i]) < 0.17 && fig.pos[i + 1] < 1.45 && fig.pos[i + 1] > 0.8) back = Math.min(back, fig.pos[i + 2])
	}
	const palm = new THREE.Vector3(...fig.lm.wristL).lerp(new THREE.Vector3(...fig.lm.handL), 0.5)
	const TOP = -0.13 // upper deck of the float, below the hanging feet
	const postZ = back - 0.010, beam = { r: 0.038, y: palm.y - 0.004, z: palm.z - 0.052 }
	const finish = { oro: metal(GOLD, 0.2), plata: metal(SILVER, 0.22), madera: new THREE.MeshPhysicalMaterial({ map: T.wood(), roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.4 }) }
	const cr = R.cross(beam, postZ, TOP - 0.02), shaft = add(cr.shaft, finish.oro), trim = add(cr.trim, finish.oro)
	add(R.nails(fig), metal('#3a3432', 0.45)); const rest = add(R.footrest(fig, postZ), finish.oro)
	const plaque = R.inri(beam.y + 0.262, postZ + 0.010)
	add(plaque.plate, metal(SILVER, 0.3, { bumpMap: T.repousse('inri'), bumpScale: 6 })); const beads = add(plaque.beads, finish.oro)
	const bu = R.burst({ x: 0, y: beam.y - 0.005, z: Math.max(postZ, beam.z + beam.r) + 0.004 })
	const rayMat = metal(GOLD, 0.22), discMat = metal(GOLD, 0.3, { bumpMap: T.repousse('disc'), bumpScale: 9 })
	const rays = add(bu.rays, rayMat), disc = add(bu.disc, discMat)
	const laceTex = T.lace(), laceMat = new THREE.MeshPhysicalMaterial({ alphaMap: laceTex, transparent: true, alphaTest: 0.10, side: THREE.DoubleSide, roughness: 0.85, sheen: 0.4 })
	const lace = add(R.laceCloth(beam), laceMat)
	lace.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, alphaMap: laceTex, alphaTest: 0.4, side: THREE.DoubleSide })
	const [cA, cB] = R.cords(beam, -0.05), cordRed = add(cA, new THREE.MeshStandardMaterial({ color: '#7d0a18', roughness: 0.6 })), cordGold = add(cB, metal('#c98f34', 0.42))

	// ---- tonelete
	const cloth = new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide, metalness: 1, roughness: 1, bumpScale: 7, sheenRoughness: 0.38 })
	const thread = metal(GOLD, 0.4), skirt = add(new THREE.BufferGeometry(), cloth), belt = add(new THREE.BufferGeometry(), thread), braid = add(new THREE.BufferGeometry(), thread)
	let strands = null

	// ---- float
	const float = new THREE.Group(); root.add(float)
	const gilt = metal(GOLD, 0.34, { bumpMap: T.repousse('band'), bumpScale: 9 })
	const put = (g, m) => { const o = add(g, m); float.add(o); return o }
	put(R.base(TOP - 0.17), gilt)
	const lamp = R.candelabra(TOP - 0.17); put(lamp.metal, metal(GOLD, 0.22))
	const latt = T.lattice(); latt.repeat.set(3, 1.2)
	const glassMat = new THREE.MeshPhysicalMaterial({ roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.1, bumpMap: latt, bumpScale: 3, side: THREE.DoubleSide, emissiveIntensity: 0 })
	put(lamp.glass, glassMat)
	const flames = new THREE.InstancedMesh(new THREE.SphereGeometry(0.014, 10, 8).scale(1, 2, 1), new THREE.MeshBasicMaterial({ color: '#ffd9a0' }), lamp.seats.length)
	lamp.seats.forEach((p, i) => flames.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z))); float.add(flames)
	const glow = [[-0.62, 0.28, 0.62], [0.62, 0.28, 0.62], [-0.6, 0.6, -0.3], [0.6, 0.6, -0.3]].map((p) => { const l = new THREE.PointLight('#ffb070', 0, 4, 1.8); l.position.set(...p); float.add(l); return l })
	const drapeG = new THREE.CylinderGeometry(1, 1, 0.6, 360, 1, true), dp = drapeG.attributes.position
	for (let i = 0; i < dp.count; i++) { const a = Math.atan2(dp.getZ(i), dp.getX(i)), e = 0.3, f = 1 + 0.012 * Math.sin(a * 90), c = Math.cos(a), s = Math.sin(a); dp.setX(i, Math.sign(c) * Math.abs(c) ** e * 0.655 * f); dp.setZ(i, Math.sign(s) * Math.abs(s) ** e * 0.465 * f) }
	drapeG.computeVertexNormals()
	put(drapeG.translate(0, TOP - 0.47 - 0.30, 0), new THREE.MeshPhysicalMaterial({ color: '#4d0410', roughness: 0.9, sheen: 1, sheenColor: new THREE.Color('#b3203a'), sheenRoughness: 0.4, side: THREE.DoubleSide }))
	const spots = R.bouquet(TOP), bloomGeo = { rose: R.rose(), lily: R.lily() }
	const petalMat = new THREE.MeshPhysicalMaterial({ roughness: 0.62, side: THREE.DoubleSide, sheen: 0.5 }), leafMat = new THREE.MeshPhysicalMaterial({ color: '#23431c', roughness: 0.5, side: THREE.DoubleSide })
	const leaves = new THREE.InstancedMesh(R.leafGeo(), leafMat, spots.leaves.length); spots.leaves.forEach((m, i) => leaves.setMatrixAt(i, m)); leaves.castShadow = leaves.receiveShadow = true; float.add(leaves)
	let blooms = null
	const stand = add(R.base(TOP - 0.17).scale(0.55, 1, 0.6), finish.madera)
	const ground = new THREE.Mesh(new THREE.CircleGeometry(4, 48).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.45 })); ground.position.y = TOP - 1.07; ground.receiveShadow = true; scene.add(ground)

	// ---- light
	const key = new THREE.DirectionalLight('#fff', 3); key.castShadow = true
	key.shadow.mapSize.setScalar(coarse ? 2048 : 4096); key.shadow.bias = -0.0003; key.shadow.normalBias = 0.006; key.shadow.radius = 2.5
	Object.assign(key.shadow.camera, { left: -1.5, right: 1.5, top: 1.9, bottom: -1.9, near: 0.5, far: 12 }); key.target.position.set(0, 0.8, 0)
	const rim = new THREE.DirectionalLight('#a9c4ff', 0.4); rim.position.set(-3, 2.5, -2.5)
	scene.add(key, key.target, rim)
	const envs = {}, pmrem = new THREE.PMREMGenerator(renderer), hdr = new HDRLoader()
	const loadEnv = (name) => (envs[name] ??= hdr.loadAsync(base + 'env/' + name + '.hdr').then((t) => { 
		t.mapping = THREE.EquirectangularReflectionMapping
		const env = pmrem.fromEquirectangular(t).texture, top = THREE.DataUtils.toHalfFloat(2.2), d = t.image.data
		// Lamps and sun still light the scene, but must not flare in the backdrop.
		for (let i = 0; i < d.length; i++) if (d[i] > top && i % 4 !== 3) d[i] = top
		t.needsUpdate = true
		return { bg: t, env }
	 }).catch((e) => { delete envs[name]; throw e }))

	// ---- frame
	const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 })), bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.1, 0.55, 1.0)
	composer.addPass(new RenderPass(scene, camera)); composer.addPass(bloom); composer.addPass(new OutputPass())
	let dirty = true, fly = null, view = VIEWS.todo, inset = { top: 0, right: 0, bottom: 0 }, raf = 0
	const invalidate = () => { dirty = true }
	controls.addEventListener('change', invalidate); controls.addEventListener('start', () => (fly = null))

	function frame(v) {
		const w = canvas.clientWidth, h = canvas.clientHeight, fw = Math.max(80, w - inset.right), fh = Math.max(80, h - inset.bottom - inset.top)
		const t = Math.tan((camera.fov * Math.PI) / 360) * 2
		// Fit the subject in the part of the canvas the panel leaves free.
		const dist = Math.max((v.span / t) * (h / fh), ((v.span * 0.70) / t) * (h / fw)) * 1.04
		const at = new THREE.Vector3(...v.at), dir = new THREE.Vector3(...v.from).sub(at).normalize()
		return { at, pos: at.clone().addScaledVector(dir, dist) }
	}
	function resize() {
		const w = canvas.clientWidth, h = canvas.clientHeight
		if (!w || !h) return
		renderer.setSize(w, h, false); composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h)
		camera.aspect = w / h
		camera.setViewOffset(w, h, inset.right / 2, (inset.bottom - inset.top) / 2, w, h)
		camera.updateProjectionMatrix(); invalidate()
	}
	function focus(name, instant) {
		view = VIEWS[name] ?? view
		const to = frame(view)
		if (instant || matchMedia('(prefers-reduced-motion: reduce)').matches) { controls.target.copy(to.at); camera.position.copy(to.pos); fly = null; invalidate() }
		else fly = { t0: performance.now(), a: controls.target.clone(), p: camera.position.clone(), to }
	}
	const tick = (now) => {
		raf = requestAnimationFrame(tick)
		if (fly) {
			const u = Math.min(1, Math.max(0, (now - fly.t0) / 900)), e = 1 - Math.pow(1 - u, 4)
			controls.target.lerpVectors(fly.a, fly.to.at, e); camera.position.lerpVectors(fly.p, fly.to.pos, e); dirty = true
			if (u === 1) fly = null
		}
		controls.update()
		if (dirty) { dirty = false; composer.render() }
	}

	const swap = (mesh, g) => { mesh.geometry.dispose(); mesh.geometry = g }
	// Each group rebuilds only when one of its settings changes.
	const groups = [
		[['complexion'], (s) => fig.shape(s.complexion)],
		[['piel', 'sangre', 'patina', 'barniz', 'barba', 'peloColor'], (s) => {
			su.uTone.value.set(s.piel); su.uBlood.value = s.sangre; su.uPatina.value = s.patina; su.uBeard.value = s.barba === 'no' ? 0 : 1; su.uHair.value.set(s.peloColor).multiplyScalar(0.55)
			skin.roughness = 0.66 - 0.40 * s.barniz; skin.clearcoat = s.barniz * 0.75; skin.clearcoatRoughness = 0.42 - 0.24 * s.barniz
			hairMat.color.set(s.peloColor)
		}],
		[['pelo', 'peloLargo', 'peloOnda', 'peloVolumen'], (s) => swap(hair, buildHair(fig, { style: s.pelo, length: s.peloLargo, wave: s.peloOnda, volume: s.peloVolumen }))],
		[['barba', 'peloOnda'], (s) => { const g = buildBeard(fig, { style: s.barba, wave: 0.4 + 0.6 * s.peloOnda }); beard.visible = !!g; if (g) swap(beard, g) }],
		[['corona'], (s) => { const raw = s.corona === 'natural'; crown.visible = s.corona !== 'no'; thornMat.color.set(s.corona === 'oro' ? GOLD : s.corona === 'plata' ? SILVER : '#6b4526'); thornMat.metalness = raw ? 0 : 1; thornMat.roughness = raw ? 0.6 : 0.25 }],
		[['bordado', 'telaColor', 'tela', 'hilo'], (s) => {
			for (const k of ['map', 'bumpMap', 'roughnessMap']) cloth[k]?.dispose()
			const t = T.embroidery({ design: s.bordado, fabric: s.telaColor, thread: s.hilo, cloth: s.tela })
			cloth.map = t.map; cloth.bumpMap = t.bump; cloth.roughnessMap = cloth.metalnessMap = t.orm
			cloth.sheen = s.tela === 'velvet' ? 1 : s.tela === 'satin' ? 0.3 : 0.15; cloth.sheenColor.set(s.telaColor).lerp(new THREE.Color('#fff'), 0.03); cloth.needsUpdate = true
			thread.color.set(s.hilo)
		}],
		[['complexion', 'faldaLargo', 'faldaVuelo', 'flecos'], (s) => {
			const k = R.skirt(fig, { length: s.faldaLargo, flare: s.faldaVuelo, postZ })
			swap(skirt, k.geometry); swap(belt, k.belt)
			if (strands) { root.remove(strands); strands.geometry.dispose(); strands.dispose() }
			const f = R.fringe(k.hem); swap(braid, f.braid)
			strands = f.strands; strands.material = thread; strands.castShadow = strands.receiveShadow = true; strands.visible = s.flecos === 'si'; root.add(strands)
		}],
		[['cruz'], (s) => { shaft.material = rest.material = finish[s.cruz]; trim.material = beads.material = s.cruz === 'plata' ? finish.plata : finish.oro }],
		[['rafaga'], (s) => { rays.visible = disc.visible = s.rafaga !== 'no'; for (const m of [rayMat, discMat]) m.color.set(s.rafaga === 'plata' ? SILVER : GOLD) }],
		[['encaje'], (s) => { lace.visible = s.encaje !== 'no'; if (lace.visible) { laceMat.color.set(s.encaje); laceMat.sheenColor.set(s.encaje) } }],
		[['cordones'], (s) => { cordRed.visible = cordGold.visible = s.cordones === 'si' }],
		[['trono'], (s) => { float.visible = s.trono === 'si'; stand.visible = !float.visible }],
		[['flores'], (s) => {
			if (blooms) { float.remove(blooms); blooms.dispose(); blooms = null }
			leaves.visible = s.flores !== 'no'
			if (!leaves.visible) return
			const [kind, a, b] = FLOWERS[s.flores], ca = new THREE.Color(a), cb = new THREE.Color(b), c = new THREE.Color()
			blooms = new THREE.InstancedMesh(bloomGeo[kind], petalMat, spots.blooms.length); blooms.castShadow = blooms.receiveShadow = true
			spots.blooms.forEach((m, i) => { blooms.setMatrixAt(i, m); blooms.setColorAt(i, c.lerpColors(ca, cb, (i * 0.618) % 1)) }); float.add(blooms)
		}],
		[['tulipas', 'luces', 'escena'], (s) => {
			const on = s.luces === 'si', dark = s.escena === 'noche' || s.escena === 'estudio'
			glassMat.color.set(s.tulipas); glassMat.emissive.set(s.tulipas).lerp(new THREE.Color('#ff9a4a'), 0.35); const e = glassMat.emissive; glassMat.emissiveIntensity = on ? (dark ? 0.55 : 0.4) / (0.25 + 0.2126 * e.r + 0.7152 * e.g + 0.0722 * e.b) * 0.6 : 0
			flames.visible = on; for (const l of glow) { l.intensity = on ? (dark ? 0.9 : 0.4) : 0; l.color.set('#ffb877').lerp(new THREE.Color(s.tulipas), 0.28) }
		}]
	]

	let place = 0
	async function setPlace(name) {
		const p = PLACES[name], id = ++place, e = await loadEnv(p.env)
		if (id !== place) return
		scene.environment = e.env; scene.environmentIntensity = p.envI; scene.environmentRotation.y = scene.backgroundRotation.y = p.turn
		scene.background = p.bgI ? e.bg : new THREE.Color('#070506'); scene.backgroundIntensity = p.bgI || 1; scene.backgroundBlurriness = p.blur
		key.color.set(p.key[0]); key.intensity = p.key[1]; key.position.set(...p.key[2]); rim.color.set(p.fill[0]); rim.intensity = p.fill[1] * 2
		renderer.toneMappingExposure = p.exposure; bloom.strength = p.bloom; ground.visible = !!p.bgI; invalidate()
	}

	let current = {}
	async function apply(state) {
		const prev = current
		current = { ...state }
		for (const [keys, run] of groups) if (keys.some((k) => prev[k] !== state[k])) run(state)
		invalidate()
		if (prev.escena !== state.escena) await setPlace(state.escena)
	}

	return {
		renderer, composer, render: () => composer.render(), apply, focus, scene, camera, controls, fig,
		setInset(i) { inset = i; resize() },
		start() { cancelAnimationFrame(raf); raf = requestAnimationFrame(tick) },
		photo() {
			// Portrait shot without the panel offset, from the angle on screen.
			const fov = camera.fov, pr = renderer.getPixelRatio(), h = canvas.clientHeight
			const tall = (h - inset.bottom - inset.top) / h
			camera.clearViewOffset(); camera.aspect = 3 / 4
			camera.fov = (2 * Math.atan(Math.tan((fov * Math.PI) / 360) * Math.max(0.45, tall)) * 180) / Math.PI
			camera.updateProjectionMatrix(); renderer.setPixelRatio(1); renderer.setSize(1080, 1440, false); composer.setPixelRatio(1); composer.setSize(1080, 1440); composer.render()
			const blob = new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('No se pudo crear la foto'))), 'image/jpeg', 0.94))
			camera.fov = fov; renderer.setPixelRatio(pr); resize()
			return blob
		}
	}
}
