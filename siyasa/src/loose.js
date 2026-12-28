import * as THREE from 'three'
import { U } from './light.js'

// Things light enough to be kicked: radius at the foot and at the top, height, mass, bounce, sound, and how hard a knock breaks them.
export const LOOSE = {
	cesto: [0.16, 0.2, 0.26, 0.7, 0.25, 'cesta'], serón: [0.22, 0.28, 0.42, 1.5, 0.2, 'cesta'], soga: [0.18, 0.18, 0.12, 0.8, 0.1, 'cesta'], manojo: [0.09, 0.09, 0.1, 0.5, 0.1, 'cesta'],
	cantaro: [0.09, 0.12, 0.38, 1.5, 0.22, 'barro', 3], jarrita: [0.04, 0.055, 0.17, 0.3, 0.25, 'barro', 2.7], alcadafe: [0.18, 0.28, 0.18, 2.4, 0.15, 'barro', 3.2],
}
// Too heavy to kick: he walks round them. Only counted once everything has its place, so that nothing moves house because of them.
export const HEAVY = { maceta: 0.12, saco: 0.2, rollo: 0.1, tinaja: 0.28, molino: 0.22, arca: 0.3, mesa: 0.3, puesto: 0, piedra: 0.17, hogar: 0.24 }
const G = 9.8, STEP = 1 / 120

/** Real bodies for the baskets, jugs and ropes that lie about: they tip, roll, bounce and, if they are clay, break. */
export function createLoose(scene, place, audio, onBreak) {
	const cells = new Map(), awake = [], v3 = () => new THREE.Vector3(), a = v3(), b = v3(), r = v3(), n = v3(), u = v3(), t = v3(), one = new THREE.Object3D(), q = new THREE.Quaternion(), off = v3()
	const key = (x, z) => Math.floor(x / 2) * 8192 + Math.floor(z / 2)
	const rest = (o) => { const k = key(o.p.x, o.p.z); cells.has(k) ? cells.get(k).push(o) : cells.set(k, [o]) }

	function body(kind, [r0, r1, h, m, e, sound, frail], s) {
		const o = { kind, sound, frail, e, m, h: h * s, R: Math.max(r0, r1) * s, p: v3(), v: v3(), w: v3(), q: new THREE.Quaternion(), hull: [], still: 0, s }
		for (let i = 0; i < 7; i++) { const c = Math.cos(i * 0.8976), d = Math.sin(i * 0.8976); o.hull.push(new THREE.Vector3(c * r0 * s, -h * s / 2, d * r0 * s), new THREE.Vector3(c * r1 * s, h * s / 2 * (kind === 'cantaro' ? 0.55 : 1), d * r1 * s)) }
		if (kind === 'cantaro') o.hull.push(new THREE.Vector3(0.05 * s, h * s / 2, 0), new THREE.Vector3(-0.05 * s, h * s / 2, 0))
		const side = m * (3 * o.R ** 2 + o.h ** 2) / 12, up = m * o.R ** 2 / 2; o.inv = new THREE.Vector3(1 / side, 1 / up, 1 / side); o.ground = new Float32Array(o.hull.length)
		return o
	}
	/** Takes over something that props.js has already drawn. p is its entry there: mesh and place in it. */
	function add(kind, p) {
		const o = body(kind, LOOSE[kind], p.size)
		o.q.setFromAxisAngle(a.set(0, 1, 0), p.yaw); o.p.set(p.x, p.y + o.h / 2, p.z); o.mesh = p.mesh; o.i = p.i; o.li = p.li; o.aux = p.aux; o.shade = p.contact
		rest(o)
	}
	const worldInv = (o, x) => { q.copy(o.q).invert(); return x.applyQuaternion(q).multiply(o.inv).applyQuaternion(o.q) }
	/** An impulse j at r from the centre. */
	const strike = (o, r, j) => { o.v.addScaledVector(j, 1 / o.m); o.w.add(worldInv(o, t.crossVectors(r, j))) }
	let rattle = 0
	const noise = (o, hard) => { if (o.quiet > 0 || o.shard && rattle > 0) return; o.quiet = 0.2; if (o.shard) rattle = 0.18; audio.once(o.sound, Math.min(1, hard * (o.shard ? 0.07 : 0.28)) * o.near) }

	function solve(o, dt) {
		o.v.y -= G * dt; o.p.addScaledVector(o.v, dt)
		const l = o.w.length(); if (l > 1e-4) { if (l > 15) o.w.multiplyScalar(15 / l); q.setFromAxisAngle(a.copy(o.w).normalize(), Math.min(l, 15) * dt); o.q.premultiply(q).normalize() }
		let deep = 0, knock = 0, touch = 0
		for (let pass = 0; pass < 2; pass++) for (let i = 0; i < o.hull.length; i++) {
			r.copy(o.hull[i]).applyQuaternion(o.q); const gap = o.ground[i] - (o.p.y + r.y)
			if (gap < 0) continue
			deep = Math.max(deep, gap); touch++
			u.crossVectors(o.w, r).add(o.v); const un = u.dot(o.n)
			if (un >= 0) continue
			knock = Math.max(knock, -un)
			t.crossVectors(r, o.n); b.copy(t); const kn = 1 / o.m + worldInv(o, b).dot(t), jn = -(1 + (un < -0.6 ? o.e : 0)) * un / kn / 1.6
			n.copy(u).addScaledVector(o.n, -un); const slip = n.length(); off.copy(o.n).multiplyScalar(jn)
			if (slip > 1e-3) { n.divideScalar(slip); t.crossVectors(r, n); b.copy(t); const kt = 1 / o.m + worldInv(o, b).dot(t); off.addScaledVector(n, -Math.min(0.55 * jn, slip / kt / 1.6)) }
			strike(o, r, off)
		}
		if (deep > 0.002) o.p.addScaledVector(o.n, Math.min(0.03, (deep - 0.002) * 0.4))
		if (touch) { o.w.multiplyScalar(1 - 1.1 * dt); o.v.multiplyScalar(1 - 0.5 * dt) }
		return knock
	}
	function move(o, dt, me) {
		o.quiet = Math.max(0, (o.quiet ?? 0) - dt); o.near = me ? Math.max(0, 1 - Math.hypot(o.p.x - me.x, o.p.z - me.z) / 13) : 0
		// ---- the boy
		if (me && !o.shard) {
			const dx = o.p.x - me.x, dz = o.p.z - me.z, d = Math.hypot(dx, dz) || 1e-3, R = 0.19 + o.R * 0.85
			if (d < R && o.p.y - o.h / 2 < me.y + 1.1 && o.p.y + o.h / 2 > me.y + 0.02) {
				const nx = dx / d, nz = dz / d, vn = (me.vx - o.v.x) * nx + (me.vz - o.v.z) * nz
				o.p.x += nx * (R - d) * 0.6; o.p.z += nz * (R - d) * 0.6
				if (vn > 0) {
					const j = vn * o.m * (me.speed > 2 ? 1.05 : 0.9); r.set(-nx * o.R, Math.min(me.y + 0.16 - o.p.y, o.h * 0.4) * 0.6, -nz * o.R)
					strike(o, r, b.set(nx * j, (me.speed > 2 ? 0.26 : 0.04) * j, nz * j)); if (vn > 0.5) noise(o, vn)
					me.vx -= nx * vn * o.m * 0.05; me.vz -= nz * vn * o.m * 0.05; o.byBoy = true
				}
			}
		}
		// ---- walls and furniture
		if (o.v.x * o.v.x + o.v.z * o.v.z > 0.004) {
			const [x, z] = place.push(o.p.x, o.p.z, Math.min(o.R, 0.2) + 0.01, o.p.y), dx = x - o.p.x, dz = z - o.p.z, l = Math.hypot(dx, dz)
			if (l > 1e-3) { const nx = dx / l, nz = dz / l, vn = o.v.x * nx + o.v.z * nz; o.p.x = x; o.p.z = z; if (vn < 0) { o.v.x -= nx * vn * (1.15 + o.e); o.v.z -= nz * vn * (1.15 + o.e); o.w.x += -nz * vn * 1.5; o.w.z += nx * vn * 1.5; if (vn < -0.7) noise(o, -vn); if (o.frail && vn < -o.frail) return shatter(o) } }
		}
		// ---- the ground under each corner, once a frame
		for (let i = 0; i < o.hull.length; i++) { r.copy(o.hull[i]).applyQuaternion(o.q); o.ground[i] = place.height(o.p.x + r.x, o.p.z + r.z, o.p.y) }
		const e = 0.12, h = (x, z) => place.height(o.p.x + x, o.p.z + z, o.p.y), sx = h(e, 0) - h(-e, 0), sz = h(0, e) - h(0, -e)
		o.n ??= v3(); Math.abs(sx) > 0.22 || Math.abs(sz) > 0.22 ? o.n.set(0, 1, 0) : o.n.set(-sx, 2 * e, -sz).normalize() // on a step, straight up
		for (let i = 0; i < o.ground.length; i++) if (o.ground[i] > o.p.y + o.h * 0.5 + 0.05) o.ground[i] = -1e9 // the riser of a step is a wall, not a floor
		let knock = 0; const steps = Math.max(1, Math.min(6, Math.round(dt / STEP)))
		for (let k = 0; k < steps; k++) knock = Math.max(knock, solve(o, dt / steps))
		if (o.p.y < place.height(o.p.x, o.p.z, o.p.y + 1) - 0.4) { o.p.y = place.height(o.p.x, o.p.z, o.p.y + 1) + o.h / 2; o.v.set(0, 0, 0) }
		if (o.frail && knock > o.frail) return shatter(o)
		if (knock > 0.8) noise(o, knock * 0.8)
		o.still = o.v.lengthSq() < 0.012 && o.w.lengthSq() < 0.12 ? o.still + dt : 0
	}
	function draw(o) { off.set(0, -o.h / 2, 0).applyQuaternion(o.q); one.position.copy(o.p).add(off); one.quaternion.copy(o.q); one.scale.setScalar(o.s); if (o.shard) { one.position.copy(o.p); one.scale.copy(o.size) } one.updateMatrix(); o.mesh.setMatrixAt(o.i, one.matrix); o.mesh.instanceMatrix.needsUpdate = true }

	// ---- broken clay
	const MANY = 48, shards = []; let shardMesh, next = 0
	function pieces(material) {
		const g = new THREE.SphereGeometry(1, 5, 4, 0, 1.15, 0.9, 1.0), at = g.attributes.position; g.computeBoundingBox(); const c = g.boundingBox.getCenter(v3()); g.translate(-c.x, -c.y, -c.z)
		for (let i = 0; i < at.count; i++) at.setXYZ(i, at.getX(i) + 0.09 * Math.sin(i * 7.1), at.getY(i) + 0.09 * Math.sin(i * 4.7), at.getZ(i))
		g.computeVertexNormals(); g.setAttribute('li', new THREE.InstancedBufferAttribute(new Float32Array(MANY * 4), 4)); g.setAttribute('aux', new THREE.InstancedBufferAttribute(new Float32Array(MANY * 4), 4))
		const m = material.clone(); m.onBeforeCompile = material.onBeforeCompile; m.customProgramCacheKey = () => 'cascote'; m.side = THREE.DoubleSide
		shardMesh = new THREE.InstancedMesh(g, m, MANY); shardMesh.frustumCulled = false; shardMesh.castShadow = shardMesh.receiveShadow = true
		for (let i = 0; i < MANY; i++) shardMesh.setMatrixAt(i, one.matrix.makeScale(0, 0, 0))
		scene.add(shardMesh)
	}
	function shatter(o) {
		o.gone = true; o.mesh.setMatrixAt(o.i, one.matrix.makeScale(0, 0, 0)); o.mesh.instanceMatrix.needsUpdate = true
		audio.once('rotura', Math.min(1, 0.95 * o.near)); puff(o.p.x, o.p.y, o.p.z, 0.5)
		const many = o.kind === 'jarrita' ? 5 : 11, { li, aux } = shardMesh.geometry.attributes
		for (let k = 0; k < many; k++) {
			const i = next++ % MANY, s = o.R * (0.42 + Math.random() * 0.5), old = shards[i]; if (old) old.gone = true
			const c = body('casco', [0.55, 0.5, 0.3, 0.12, 0.3, 'barro'], s), an = k / many * 6.28; Object.assign(c, { shard: true, mesh: shardMesh, i, size: new THREE.Vector3(s, s, s) })
			c.p.set(o.p.x + Math.cos(an) * o.R * 0.7, o.p.y + (Math.random() - 0.3) * o.h * 0.5, o.p.z + Math.sin(an) * o.R * 0.7); c.q.setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6))
			c.v.copy(o.v).multiplyScalar(0.45).add(a.set(Math.cos(an) * (0.6 + Math.random()), 0.7 + Math.random() * 1.3, Math.sin(an) * (0.6 + Math.random()))); c.w.set(Math.random() * 16 - 8, Math.random() * 16 - 8, Math.random() * 16 - 8)
			li.set(o.li, i * 4); aux.set(o.aux, i * 4); shards[i] = c; awake.push(c)
		}
		li.needsUpdate = aux.needsUpdate = true
		if (o.byBoy) onBreak(o)
	}

	// ---- dust from a run, a landing or something that breaks
	const PUFFS = 40, dust = new THREE.InstancedBufferGeometry(), born = new Float32Array(PUFFS * 4), how = new Float32Array(PUFFS * 2); let puffs = 0
	{ const p = new THREE.PlaneGeometry(1, 1); dust.index = p.index; dust.setAttribute('position', p.attributes.position); dust.setAttribute('uv', p.attributes.uv); born.fill(-99); dust.setAttribute('born', new THREE.InstancedBufferAttribute(born, 4)); dust.setAttribute('how', new THREE.InstancedBufferAttribute(how, 2)); dust.instanceCount = PUFFS }
	const cloud = new THREE.Mesh(dust, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uTime: U.uTime, air: { value: new THREE.Color(0.6, 0.5, 0.38) } },
		vertexShader: `attribute vec4 born; attribute vec2 how; uniform float uTime; varying vec2 vU; varying float vA, vS; void main(){ float t = (uTime - born.w) / (.55 + how.x); vU = uv * 2. - 1.; vS = how.y; vA = t > 0. && t < 1. ? (1. - t) * smoothstep(0., .12, t) : 0.; float s = how.x * (.35 + 1.1 * sqrt(max(t, 0.))); vec3 p = born.xyz + vec3(0., s * .35 + t * .12, 0.), side = normalize(cross(cameraPosition - p, vec3(0., 1., 0.))); gl_Position = projectionMatrix * viewMatrix * vec4(p + (side * position.x + vec3(0., 1., 0.) * position.y * .75) * s * step(.001, vA), 1.); }`,
		fragmentShader: `uniform vec3 air; varying vec2 vU; varying float vA, vS; float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); } float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); } void main(){ float a = smoothstep(1., .15, length(vU)) * (.25 + .9 * n(vU * 2.4 + vS * 50.)) * vA * .34; gl_FragColor = vec4(air, a); }` }))
	cloud.frustumCulled = false; cloud.renderOrder = 4; scene.add(cloud)
	function puff(x, y, z, size) { const i = puffs++ % PUFFS; born.set([x, y, z, U.uTime.value], i * 4); how.set([size, Math.random()], i * 2); dust.attributes.born.needsUpdate = dust.attributes.how.needsUpdate = true }

	function step(dt, me) {
		rattle -= dt
		if (me) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { // wake what he runs into
			const c = cells.get(key(me.x + i * 2, me.z + j * 2))
			if (c) for (let k = c.length - 1; k >= 0; k--) { const o = c[k]; if (Math.hypot(o.p.x - me.x, o.p.z - me.z) < 0.2 + o.R * 0.85 && Math.abs(o.p.y - me.y) < 1.1 && me.speed > 0.05) { c.splice(k, 1); o.still = 0; awake.push(o); o.shade?.hide() } }
		}
		for (let i = awake.length - 1; i >= 0; i--) {
			const o = awake[i]
			if (!o.gone) { move(o, dt, me); if (!o.gone) { draw(o) } }
			if (o.gone || o.still > 0.7) { awake.splice(i, 1); if (!o.gone && !o.shard) { rest(o); o.mesh.computeBoundingSphere(); o.shade?.show(o.p.x, o.p.y - o.h / 2, o.p.z) } }
		}
	}
	return { add, step, puff, pieces, awake, cloud, count: () => [...cells.values()].reduce((s, c) => s + c.length, 0) }
}
