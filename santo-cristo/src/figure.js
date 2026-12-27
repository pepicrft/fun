import * as THREE from 'three'

const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

export async function loadFigure(base) {
	const res = await fetch(base + 'body.bin.gz')
	if (!res.ok) throw new Error('No se pudo cargar la talla (' + res.status + ')')
	let buf = await res.arrayBuffer()
	// Some servers already undo the gzip as a content encoding.
	if (new Uint8Array(buf, 0, 2).join() === '31,139')
		buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
	const metaLen = new DataView(buf).getUint32(0, true)
	const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, metaLen)))
	const types = { int16: Int16Array, uint16: Uint16Array, uint32: Uint32Array, int8: Int8Array }
	const d = {}
	for (const [name, type, offset, size] of meta.chunks) d[name] = new types[type](buf, 4 + metaLen + offset, size)
	return new Figure(meta, d)
}

class Figure {
	constructor(meta, d) {
		this.d = d
		this.lm = meta.landmarks
		this.sdfInfo = meta.sdf
		const nPos = d.position.length / 3
		this.pos = new Float32Array(nPos * 3)
		this.nor = new Float32Array(nPos * 3)
		this.q = meta.q
		// Rotation from head space to world, rows as exported by the builder.
		const r = this.lm.headR
		this.headM = new THREE.Matrix4().set(...r[0], this.lm.eyeMid[0], ...r[1], this.lm.eyeMid[1], ...r[2], this.lm.eyeMid[2], 0, 0, 0, 1)
		this.headInv = this.headM.clone().invert()
		const g = (this.geometry = new THREE.BufferGeometry())
		const n = d.map.length
		g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
		g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
		g.setAttribute('uv', new THREE.BufferAttribute(d.uv, 2, true))
		g.setIndex(new THREE.BufferAttribute(d.index, 1))
		this.shape(0)
	}

	/** build in [-1, 1]: gaunt to athletic, with the carving at 0. */
	shape(build) {
		const { pos, nor, d, q } = this
		const delta = build < 0 ? d.thin : d.strong
		const w = Math.abs(build) / (q * 8)
		for (let i = 0; i < pos.length; i++) pos[i] = d.position[i] / q + delta[i] * w
		nor.fill(0)
		const { index, map } = d
		for (let t = 0; t < index.length; t += 3) {
			const a = map[index[t]] * 3, b = map[index[t + 1]] * 3, c = map[index[t + 2]] * 3
			const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2]
			const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2]
			const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
			for (const k of [a, b, c]) { nor[k] += nx; nor[k + 1] += ny; nor[k + 2] += nz }
		}
		for (let i = 0; i < nor.length; i += 3) {
			const l = Math.hypot(nor[i], nor[i + 1], nor[i + 2]) || 1
			nor[i] /= l; nor[i + 1] /= l; nor[i + 2] /= l
		}
		const P = this.geometry.attributes.position, N = this.geometry.attributes.normal
		for (let i = 0; i < map.length; i++) {
			const k = map[i] * 3
			P.array.set(pos.subarray(k, k + 3), i * 3)
			N.array.set(nor.subarray(k, k + 3), i * 3)
		}
		P.needsUpdate = N.needsUpdate = true
		this.geometry.computeBoundingSphere()
	}

	/** Signed distance to the carving, in metres, clamped to ±range. */
	dist(x, y, z) {
		const { min, dims, h, range } = this.sdfInfo, s = this.d.sdf
		const fx = Math.min(dims[0] - 1.001, Math.max(0, (x - min[0]) / h)), fy = Math.min(dims[1] - 1.001, Math.max(0, (y - min[1]) / h)), fz = Math.min(dims[2] - 1.001, Math.max(0, (z - min[2]) / h))
		const i = fx | 0, j = fy | 0, k = fz | 0, u = fx - i, v = fy - j, w = fz - k
		const sx = dims[0], sxy = sx * dims[1], o = i + j * sx + k * sxy
		const a = (s[o] * (1 - u) + s[o + 1] * u) * (1 - v) + (s[o + sx] * (1 - u) + s[o + sx + 1] * u) * v
		const b = (s[o + sxy] * (1 - u) + s[o + sxy + 1] * u) * (1 - v) + (s[o + sxy + sx] * (1 - u) + s[o + sxy + sx + 1] * u) * v
		return ((a * (1 - w) + b * w) / 127) * range
	}

	grad(p, out) {
		const e = 0.006
		return out.set(
			this.dist(p.x + e, p.y, p.z) - this.dist(p.x - e, p.y, p.z),
			this.dist(p.x, p.y + e, p.z) - this.dist(p.x, p.y - e, p.z),
			this.dist(p.x, p.y, p.z + e) - this.dist(p.x, p.y, p.z - e)
		).normalize()
	}

	/** Halfway between belly and back at a given height. */
	midZ(y) {
		let a = 1, b = -1
		for (let i = 0; i < this.pos.length; i += 3) if (Math.abs(this.pos[i]) < 0.04 && Math.abs(this.pos[i + 1] - y) < 0.03) { a = Math.min(a, this.pos[i + 2]); b = Math.max(b, this.pos[i + 2]) }
		return (a + b) / 2
	}

	/** Outline radius of the hips and legs per height ring and angle, for draping. */
	outline(y0, y1, rows, cols, cx, cz) {
		const out = Array.from({ length: rows }, () => new Float32Array(cols))
		for (let i = 0; i < this.pos.length; i += 3) {
			const y = this.pos[i + 1], f = ((y0 - y) / (y0 - y1)) * (rows - 1)
			const x = this.pos[i] - cx, z = this.pos[i + 2] - cz
			if (f < -1 || f > rows || Math.abs(x) > 0.35) continue
			const r = Math.hypot(x, z), a = ((Math.atan2(x, z) / (2 * Math.PI) + 1) % 1) * cols
			for (let k = Math.floor(f); k <= Math.floor(f) + 1; k++) {
				if (k < 0 || k >= rows) continue
				for (let c = -1; c <= 1; c++) { const j = (Math.round(a) + c + cols) % cols; if (r > out[k][j]) out[k][j] = r }
			}
		}
		return out
	}
}

export function skinMaterial(maps) {
	const uniforms = {
		uLips: { value: maps.lips }, uTone: { value: new THREE.Color('#c79c6e') }, uHair: { value: new THREE.Color('#1d0f09') },
		uBlood: { value: 1 }, uPatina: { value: 0.5 }, uBeard: { value: 1 }, uHead: { value: new THREE.Matrix4() }
	}
	const m = new THREE.MeshPhysicalMaterial({ map: maps.skin, roughness: 0.44, clearcoat: 0.3, clearcoatRoughness: 0.33, sheen: 0.25, sheenRoughness: 0.5, sheenColor: new THREE.Color('#ff9a6a') })
	m.onBeforeCompile = (s) => {
		Object.assign(s.uniforms, uniforms)
		s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp = position;')
		s.fragmentShader = s.fragmentShader
			.replace('#include <common>', `#include <common>
				varying vec3 vWp; uniform sampler2D uLips; uniform vec3 uTone, uHair; uniform float uBlood, uPatina, uBeard; uniform mat4 uHead;
				float skBlood = 0., skHair = 0., skAO = 1.;
				float h31(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
				float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
					return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
						mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }`)
			.replace('#include <map_fragment>', `
				vec4 mk = texture2D(map, vMapUv);
				float lip = texture2D(uLips, vMapUv).r;
				vec3 hl = (uHead * vec4(vWp, 1.)).xyz;
				float isScalp = max(smoothstep(.004, .012, hl.y), smoothstep(-.075, -.10, hl.z));
				skBlood = mk.r * smoothstep(0., .25, uBlood); skAO = mk.b;
				skHair = mk.g * mix(uBeard, 1., isScalp);
				float mott = n3(vWp * 26.) * .55 + n3(vWp * 71.) * .3 + n3(vWp * 190.) * .15;
				vec3 tone = uTone * (.84 + .30 * mott);
				tone = mix(tone, tone * vec3(1.08, .80, .70), .45 * smoothstep(.45, .8, n3(vWp * 11. + 4.)));
				float cav = smoothstep(.95, .35, skAO);
				tone = mix(tone, tone * vec3(.42, .27, .17), cav * (.35 + .65 * uPatina));
				tone = mix(tone, tone * vec3(.70, .60, .47), uPatina * .55 * smoothstep(.40, .75, mott));
				tone = mix(tone, vec3(.36, .115, .085), lip * .72);
				tone = mix(tone, uHair, skHair);
				vec3 bl = mix(vec3(.26, .008, .006), vec3(.085, .003, .003), smoothstep(.5, 1., mk.r) * .7);
				tone = mix(tone, bl, skBlood * min(1., .55 + .45 * uBlood));
				diffuseColor.rgb = tone;`)
			.replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness;
				roughnessFactor = mix(roughnessFactor + .16 * (n3(vWp * 60.) - .5) + uPatina * .06, .20, skBlood * .85);
				roughnessFactor = mix(roughnessFactor, .85, skHair);`)
			.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
				material.clearcoat *= 1. - skHair; material.sheenColor *= 1. - skHair;`)
			.replace('#include <aomap_fragment>', `
				float aoF = mix(1., skAO, .85);
				reflectedLight.indirectDiffuse *= aoF; reflectedLight.indirectSpecular *= aoF * aoF; reflectedLight.directDiffuse *= mix(1., skAO, .35);
				#ifdef USE_CLEARCOAT
				clearcoatSpecularIndirect *= aoF;
				#endif`)
	}
	m.userData.uniforms = uniforms
	return m
}

export { smoothstep }
