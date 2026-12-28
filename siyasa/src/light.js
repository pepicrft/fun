import * as THREE from 'three'
import { SunLight } from 'three/addons/lights/SunLight.js'

/** The four moments of the day. sun is its strength, air the colour of the haze, k the exposure. */
export const MOMENTS = {
	alba: { name: 'Alba', sun: 3.4, tint: [1, 0.66, 0.42], env: 1.05, air: [0.62, 0.5, 0.42], fog: 0.0011, k: 1.0, lamp: 0.55 },
	dia: { name: 'Mañana', sun: 6.4, tint: [1, 0.93, 0.82], env: 1.25, air: [0.6, 0.72, 0.9], fog: 0.00036, k: 1.0, lamp: 0.07 },
	tarde: { name: 'Tarde', sun: 5, tint: [1, 0.74, 0.48], env: 1.1, air: [0.72, 0.62, 0.5], fog: 0.0008, k: 1.0, lamp: 0.25 },
	noche: { name: 'Noche', sun: 0.16, tint: [0.6, 0.75, 1], env: 0.05, air: [0.012, 0.017, 0.03], fog: 0.0012, k: 1, lamp: 1 },
}
const LAMP = new THREE.Color(1, 0.5, 0.17).multiplyScalar(9)

/** Shared by every material: what the baked numbers are multiplied by. */
export const U = {
	uBounce: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
	uLamp: { value: new THREE.Color() },
	uTime: { value: 0 },
	uMe: { value: new THREE.Vector4(0, -99, 0, 0) }, uGust: { value: new THREE.Vector3() }, // where the boy is, and the air he drags along
	uHoy: { value: 0 }, tHoy: { value: null }, // today's Cieza: how far it has appeared, and its aerial photo
	tC: { value: null }, tN: { value: null },
}

export async function createLight(scene, renderer, suns) {
	const data = await (await fetch('luz.json')).json()
	const pmrem = new THREE.PMREMGenerator(renderer), loader = new THREE.TextureLoader()
	const sun = new SunLight(0xffffff, 1)
	sun.castShadow = true
	sun.shadow.camera.near = 0.5; sun.shadow.camera.far = 190
	sun.shadow.bias = -0.00012; sun.shadow.normalBias = 0.035; sun.shadow.radius = 1.6
	scene.add(sun)
	scene.fog = new THREE.FogExp2(0xffffff, 0.001)

	const dome = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), new THREE.ShaderMaterial({
		side: THREE.BackSide, depthWrite: false, fog: false,
		uniforms: { map: { value: null }, turn: { value: 0 }, air: { value: new THREE.Color() }, gain: { value: 1 }, stars: { value: 0 }, glow: { value: new THREE.Color() }, to: { value: new THREE.Vector3() } },
		vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.); gl_Position.z = gl_Position.w * .99999; }',
		fragmentShader: `uniform sampler2D map; uniform float turn, gain, stars; uniform vec3 air, glow, to; varying vec3 d;
			void main(){ vec3 n = normalize(d); float el = asin(clamp(n.y, -1., 1.)) / 1.5708;
				vec2 uv = vec2(fract(atan(n.x, -n.z) / 6.28318 + turn), clamp(el * .985 + .012, .006, .998));
				vec3 c = textureLod(map, uv, 0.).rgb; c = -log(1. - min(c, vec3(.985))) * gain;
				c = mix(vec3(dot(c, vec3(.25, .6, .15))), c, .66) * 1.1; // skies are photographed far bluer than they look over dry land
				if (stars > 0.) { vec3 g = n * 170., i = floor(g), r = fract(sin(vec3(dot(i, vec3(12.99, 78.23, 37.72)), dot(i, vec3(39.35, 11.14, 83.16)), dot(i, vec3(73.16, 52.24, 9.15)))) * 43758.55); c += stars * step(.93, r.x) * smoothstep(.30, .05, length(fract(g) - .3 - .4 * r)) * (.25 + r.y * r.y) * mix(vec3(1., .85, .7), vec3(.75, .87, 1.), r.z); }
				c = mix(air, c, smoothstep(-.01, .11, n.y));
				float s = max(dot(n, to), 0.); c += glow * (pow(s, 900.) * 3. + pow(s, 40.) * .12 + pow(s, 6.) * .03);
				gl_FragColor = vec4(c, 1.); }`,
	}))
	dome.renderOrder = -1; dome.frustumCulled = false
	scene.add(dome)

	const made = {}
	async function make(id) {
		if (made[id]) return made[id]
		const s = data.skies[id], px = Uint8Array.from(atob(s.rgbe), (c) => c.charCodeAt(0)), f = new Float32Array(64 * 32 * 4)
		for (let i = 0; i < 64 * 32; i++) { const e = 2 ** (px[i * 4 + 3] - 128) / 255; for (let c = 0; c < 3; c++) f[i * 4 + c] = px[i * 4 + c] * e / s.mean; f[i * 4 + 3] = 1 }
		// Turn the photograph so that its sun stands where the real one does.
		const az = suns[id === 'noche' ? 'dia' : id][0] / 360, turned = new Float32Array(f.length), shift = Math.round((s.sun[0] - az) * 64)
		for (let y = 0; y < 32; y++) for (let x = 0; x < 64; x++) {
			// three.js looks up u = atan(z, x) / 2pi + 0.5; ours is measured clockwise from north.
			const north = ((x + 0.5) / 64 - 0.5) * 360 + 90, from = ((Math.round(north / 360 * 64 - 0.5) + shift) % 64 + 64) % 64
			for (let c = 0; c < 4; c++) turned[((31 - y) * 64 + x) * 4 + c] = f[(y * 64 + from) * 4 + c]
		}
		const eq = new THREE.DataTexture(turned, 64, 32, THREE.RGBAFormat, THREE.FloatType)
		eq.mapping = THREE.EquirectangularReflectionMapping; eq.minFilter = eq.magFilter = THREE.LinearFilter; eq.needsUpdate = true
		const env = pmrem.fromEquirectangular(eq).texture; eq.dispose()
		const sky = await loader.loadAsync(`cielo-${id}.webp`)
		sky.colorSpace = THREE.SRGBColorSpace; sky.wrapS = THREE.RepeatWrapping; sky.generateMipmaps = false; sky.minFilter = THREE.LinearFilter
		return (made[id] = { env, sky, turn: s.sun[0] - az, gain: 1 / (s.gain * s.mean) })
	}

	const dir = new THREE.Vector3()
	async function set(id) {
		const m = MOMENTS[id], t = await make(id), a = suns[id === 'noche' ? 'dia' : id].map((v) => v * Math.PI / 180)
		dir.set(Math.sin(a[0]) * Math.cos(a[1]), Math.sin(a[1]), -Math.cos(a[0]) * Math.cos(a[1]))
		sun.position.copy(dir); sun.color.setRGB(...m.tint); sun.intensity = m.sun
		scene.environment = t.env; scene.environmentIntensity = m.env
		scene.fog.color.setRGB(...m.air).multiplyScalar(id === 'noche' ? 1 : m.env); scene.fog.density = m.fog
		const u = dome.material.uniforms
		u.map.value = t.sky; u.turn.value = t.turn; u.gain.value = t.gain * m.env * (id === 'noche' ? 1.6 : 0.7); u.stars.value = id === 'noche' ? 0.45 : 0; u.air.value.copy(scene.fog.color).convertLinearToSRGB() // the dome writes screen colours, as fog does
		u.to.value.copy(dir)
		u.glow.value.setRGB(...m.tint).multiplyScalar(id === 'noche' ? 0 : m.sun * 0.5)
		const k = ['alba', 'dia', 'tarde'].indexOf(id === 'noche' ? 'dia' : id)
		U.uBounce.value.forEach((v, i) => v.set(...m.tint).multiply(new THREE.Vector3(1, 0.93, 0.8)).multiplyScalar(i === k ? m.sun : 0))
		U.uLamp.value.copy(LAMP).multiplyScalar(m.lamp)
		return m
	}
	return { set, sun, dir, dome }
}

/** GLSL that swaps the flat ambient term for the baked one. Needs vec4 bake (sky, three suns) and float lampB. */
export const BAKED_LIGHT = /* glsl */`
	vec3 skyIrradiance = getIBLIrradiance( geometryNormal ) * vec3( 1.05, .97, .83 ) * bake.x; // a camera would balance the blue of the shade
	// The bake stops after four bounces. The rest of the light is even and warm.
	vec3 rest = ( uBounce[0] + uBounce[1] + uBounce[2] ) * vec3( .034, .027, .020 ) + skyIrradiance * .12;
	vec3 bounced = ( uBounce[0] * bake.y + uBounce[1] * bake.z + uBounce[2] * bake.w ) * 1.5 + rest;
	irradiance += skyIrradiance + bounced + uLamp * lampB;
	radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness ) * min( 1.0, bake.x * 1.4 ) + ( bounced + uLamp * lampB ) * RECIPROCAL_PI * .5;`
