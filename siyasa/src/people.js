import * as THREE from 'three'
import { BAKED_LIGHT, U } from './light.js'

/** Turns the frame differences of tools/people.py back into positions, and works out normals. */
function decode(p, view) {
	const F = p.frames, n = p.n, hi = view(Uint8Array, p.anim, F * 3 * n), lo = view(Uint8Array, p.anim + F * 3 * n, F * 3 * n)
	const idx = view(Uint16Array, p.idx, p.i), weld = view(Uint16Array, p.weld, n), W = 1024, H = Math.ceil((F * n) / W), out = new Uint16Array(W * H * 4)
	const run = new Uint16Array(n * 3), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), stride = []
	for (let f = 0; f < F; f++) {
		for (let c = 0; c < 3; c++) { const o = (f * 3 + c) * n; for (let i = 0; i < n; i++) { run[c * n + i] += (hi[o + i] << 8) | lo[o + i]; pos[i * 3 + c] = p.lo[c] + run[c * n + i] / 65535 * p.s[c] } }
		let feet = 0, sum = 0, sq = 0
		for (let i = 0; i < n; i++) if (pos[i * 3 + 1] < p.s[1] * 0.07) { const z = pos[i * 3 + 2]; feet++; sum += z; sq += z * z }
		stride.push(sq / feet - (sum / feet) ** 2)
		nor.fill(0)
		for (let t = 0; t < p.i; t += 3) {
			const a = weld[idx[t]] * 3, b = weld[idx[t + 1]] * 3, d = weld[idx[t + 2]] * 3
			const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[d] - pos[a], vy = pos[d + 1] - pos[a + 1], vz = pos[d + 2] - pos[a + 2]
			const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx
			for (const k of [a, b, d]) { nor[k] += x; nor[k + 1] += y; nor[k + 2] += z }
		}
		for (let i = 0; i < n; i++) {
			const k = weld[i] * 3, x = nor[k], y = nor[k + 1], z = nor[k + 2], l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1
			let u = x / l, v = z / l
			if (y < 0) { const q = u; u = (1 - Math.abs(v)) * (u >= 0 ? 1 : -1); v = (1 - Math.abs(q)) * (v >= 0 ? 1 : -1) }
			const o = (f * n + i) * 4
			out[o] = run[i]; out[o + 1] = run[n + i]; out[o + 2] = run[2 * n + i]; out[o + 3] = Math.round((u * 0.5 + 0.5) * 255) | (Math.round((v * 0.5 + 0.5) * 255) << 8)
		}
	}
	const tex = new THREE.DataTexture(out, W, H, THREE.RGBAIntegerFormat, THREE.UnsignedShortType)
	tex.internalFormat = 'RGBA16UI'; tex.needsUpdate = true
	const least = (a, b) => { let k = a; for (let i = a; i < b; i++) if (stride[i] < stride[k]) k = i; return k / F }, half = F >> 1
	p.rest = [least(0, half), least(half, F)]
	return tex
}

/** The same body with fewer triangles: points that share a cell of the given size, and face the same way, become one. */
function coarser(p, view, cell) {
	const n = p.n, kind = view(Uint8Array, p.mat, n * 4), idx = view(Uint16Array, p.idx, p.i), weld = view(Uint16Array, p.weld, n), hi = view(Uint8Array, p.anim, 3 * n), lo = view(Uint8Array, p.anim + p.frames * 3 * n, 3 * n)
	const at = (i, c) => p.lo[c] + ((hi[c * n + i] << 8) | lo[c * n + i]) / 65535 * p.s[c], nor = new Float32Array(n * 3), first = new Map(), to = new Uint16Array(n), out = []
	for (let t = 0; t < p.i; t += 3) {
		const [a, b, d] = [weld[idx[t]], weld[idx[t + 1]], weld[idx[t + 2]]], u = [0, 1, 2].map((c) => at(b, c) - at(a, c)), v = [0, 1, 2].map((c) => at(d, c) - at(a, c))
		for (const k of [a, b, d]) { nor[k * 3] += u[1] * v[2] - u[2] * v[1]; nor[k * 3 + 1] += u[2] * v[0] - u[0] * v[2]; nor[k * 3 + 2] += u[0] * v[1] - u[1] * v[0] }
	}
	for (let i = 0; i < n; i++) {
		const w = weld[i] * 3, x = Math.abs(nor[w]), y = Math.abs(nor[w + 1]), z = Math.abs(nor[w + 2]), axis = x > y && x > z ? 0 : y > z ? 1 : 2, face = axis * 2 + (nor[w + axis] > 0 ? 1 : 0)
		// Hair and beard are shells one over the other, told apart by their second number.
		const key = [kind[i * 4], kind[i * 4] === 3 ? kind[i * 4 + 1] >> 5 : 0, face, ...[0, 1, 2].map((c) => Math.floor(at(i, c) / cell))].join()
		if (!first.has(key)) first.set(key, i)
		to[i] = first.get(key)
	}
	for (let t = 0; t < p.i; t += 3) { const a = to[idx[t]], b = to[idx[t + 1]], d = to[idx[t + 2]]; if (a !== b && b !== d && a !== d) out.push(a, b, d) }
	return new THREE.BufferAttribute(new Uint16Array(out), 1)
}

const PLAY = /* glsl */`
	uniform highp usampler2D tV, tV2; uniform vec3 vLo, vS, vLo2, vS2; uniform int vN; uniform float vF, vF2, vTall, uTime;
	attribute vec4 when, body, sway; // frame, frame and share of a second loop, mouth. Lean (x, z), turn, knees. Drag of the cloth (x, z), wind.
	uvec4 fetchV(float f){ int i = (int(f) % int(vF)) * vN + gl_VertexID; return texelFetch(tV, ivec2(i % 1024, i / 1024), 0); }
	uvec4 fetchW(float f){ int i = (int(f) % int(vF2)) * vN + gl_VertexID; return texelFetch(tV2, ivec2(i % 1024, i / 1024), 0); }
	vec3 oct(uvec4 q){ vec2 e = vec2(float(q.w & 255u), float(q.w >> 8u)) / 255. * 2. - 1.; vec3 n = vec3(e.x, 1. - abs(e.x) - abs(e.y), e.y); if (n.y < 0.) n.xz = (1. - abs(n.zx)) * vec2(n.x >= 0. ? 1. : -1., n.z >= 0. ? 1. : -1.); return normalize(n); }
	void played(out vec3 p, out vec3 n){
		uvec4 a = fetchV(floor(when.x)), b = fetchV(floor(when.x) + 1.); float f = fract(when.x);
		p = vLo + mix(vec3(a.xyz), vec3(b.xyz), f) / 65535. * vS; n = mix(oct(a), oct(b), f);
		if (when.z > .002) { a = fetchW(floor(when.y)); b = fetchW(floor(when.y) + 1.); f = fract(when.y); p = mix(p, vLo2 + mix(vec3(a.xyz), vec3(b.xyz), f) / 65535. * vS2, when.z); n = mix(n, mix(oct(a), oct(b), f), when.z); }
		int k = int(kind.x + .5); float t = clamp(p.y / vTall, 0., 1.25);
		#ifndef BEAST
		if (k == 0 && when.w > .01) { float side = abs(uv.y - .483); p.y -= .013 * when.w * smoothstep(.9025, .907, uv.x) * smoothstep(.985, .94, uv.x) * smoothstep(.058, .02, side); } // the jaw
		if (k == 1 || k == 2) { // cloth lags behind the body and stirs in the air
			float low = smoothstep(.56, .03, t); low *= low; float pull = length(sway.xy) + sway.z;
			p.xz += low * (sway.xy + vec2(sin(uTime * 7.3 + p.y * 11. + p.x * 9.), sin(uTime * 6.1 + p.y * 8. + p.z * 10.)) * pull * .16);
		}
		#endif
		float turn = body.z * smoothstep(.40, .84, t), c = cos(turn), s = sin(turn); p.xz = vec2(c * p.x + s * p.z, c * p.z - s * p.x); n.xz = vec2(c * n.x + s * n.z, c * n.z - s * n.x);
		p.xz += body.xy * t * t * vTall; p.y -= dot(body.xy, body.xy) * t * t * vTall * .5 + body.w * min(1., t * 2.); n.y -= dot(n.xz, body.xy) * 2. * t; n = normalize(n);
	}`

const LOOK = /* glsl */`
	float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
	float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }`

// Loops that share a body, so that one can melt into the other.
const ALSO = { anda: 'vende' }

const clamp = (v, a, b) => Math.max(a, Math.min(b, v))

export function createPeople(scene, { info, view }, place, max = 24, near = 5) {
	const loader = new THREE.TextureLoader(), skins = {}, kinds = {}
	const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); white.needsUpdate = true
	for (const p of info) p.tex = decode(p, view)
	const clip = (p) => ({ tV2: { value: p.tex }, vLo2: { value: new THREE.Vector3(...p.lo) }, vS2: { value: new THREE.Vector3(...p.s) }, vF2: { value: p.frames } })
	for (const p of info) {
		const g = new THREE.BufferGeometry()
		g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p.n * 3), 3))
		g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(p.n * 3), 3, true))
		g.setAttribute('uv', new THREE.BufferAttribute(view(Float32Array, p.uv, p.n * 2), 2))
		g.setAttribute('kind', new THREE.BufferAttribute(view(Uint8Array, p.mat, p.n * 4), 4))
		g.setIndex(new THREE.BufferAttribute(view(Uint16Array, p.idx, p.i), 1))
		if (!p.animal && !skins[p.body]) { skins[p.body] = loader.load(`piel-${p.body}.webp`); skins[p.body].colorSpace = THREE.SRGBColorSpace; skins[p.body].anisotropy = 8 }
		const uni = { ...clip(info.find((o) => o.name === ALSO[p.name]) ?? p), uTime: U.uTime, vTall: { value: p.animal ? p.lo[1] + p.s[1] : Math.min(p.lo[1] + p.s[1], 1.78) }, tV: { value: p.tex }, vLo: { value: new THREE.Vector3(...p.lo) }, vS: { value: new THREE.Vector3(...p.s) }, vN: { value: p.n }, vF: { value: p.frames }, tS: { value: skins[p.body] ?? white } }
		const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, alphaToCoverage: true }), depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.BasicDepthPacking, side: THREE.DoubleSide })
		const horned = /asno|cabra/.test(p.name) // dark eyes, hooves and horns
		const play = (p.animal ? '#define BEAST\n' : '') + PLAY, move = 'vec3 transformed, posed; played(transformed, posed);'
		mat.onBeforeCompile = (sh) => {
			Object.assign(sh.uniforms, U, uni)
			sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 kind;\n${play}\nattribute vec4 li, tone, dressA, dressB; varying vec4 vBake, vTone, vA, vB, vK; varying vec2 vU; varying vec3 vO; varying float vShut, vGone;`)
				.replace('#include <beginnormal_vertex>', `${move} vec3 objectNormal = posed;`)
				.replace('#include <begin_vertex>', `vGone = sway.w; vShut = smoothstep(.978, .984, fract(uTime * .21 + tone.x * 7. + dressA.y * 13.)) * smoothstep(1., .994, fract(uTime * .21 + tone.x * 7. + dressA.y * 13.)); vBake = li; vTone = tone; vA = dressA; vB = dressB; vK = kind; vU = uv; vO = transformed;`)
				// A veil or a mantle lies over the robe: where the two all but touch, the outer one wins. The same for the robe over the legs.
				.replace('#include <project_vertex>', '#include <project_vertex>\nint over = int(kind.x + .5); if (over == 2 && transformed.y < vTall * .8 || over == 1 && transformed.y < vTall * .36) { vec4 q = projectionMatrix * vec4(mvPosition.xyz * (1. - (over == 1 ? .055 : .035) / max(.3, length(mvPosition.xyz))), 1.); gl_Position.z = q.z / q.w * gl_Position.w; }')
			sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nuniform sampler2D tS; uniform sampler2DArray tC, tN; uniform vec3 uBounce[3], uLamp; vec3 cloth3; float worn; varying vec4 vBake, vTone, vA, vB, vK; varying vec2 vU; varying vec3 vO; varying float vShut, vGone;\n${LOOK}`)
				.replace('#include <map_fragment>', /* glsl */`
				{ float gone = max(vGone, smoothstep(.95, .62, length(vViewPosition))); if (gone > 0.) diffuseColor.a = clamp(1. - gone + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) * .25, 0., 1.); if (diffuseColor.a < .06) discard; } // drawn on some of the samples of each pixel, so that no dots show; nobody blocks the view by standing in it
				int k = int(vK.x + .5); float a = vK.y / 255.; float rough = .85, weave = 0.; vec3 c; vec4 bake = vBake * vBake; float lampB = vTone.w * vTone.w * 2.; 
				if (k == 0) { c = texture2D(tS, vU).rgb; c = mix(vec3(dot(c, vec3(.3, .55, .15))), c, .8) * vTone.rgb; rough = .46 + .16 * vn(vU * 900.) + .08 * vn(vU * 260.); c *= .93 + .11 * vn(vU * 1500.); // pores
					// Eyebrows and lashes, which the photographs of skin leave out.
					float side = abs(vU.y - .483), s = (side - .013) / .050, hair = smoothstep(1., .35, abs(vU.x - (.8146 - .0046 * sin(s * 2.6) + .0034 * s * s)) / (.0058 * (1.05 - .7 * s))) * smoothstep(-.02, .30, s) * smoothstep(1., .70, s) * (.45 + .75 * vn(vec2(vU.x * 700. + side * 900., side * 420.)));
					float lash = smoothstep(.0030, .0008, abs(vU.x - (.8285 + 14. * (side - .036) * (side - .036)))) * smoothstep(.021, .014, abs(side - .036));
					c = mix(c, mix(vec3(.040, .025, .017), vec3(.34, .32, .30), dressGrey()), clamp(hair * .9, 0., .92)); c = mix(c, vec3(.03, .018, .012), lash * .8); }
				else if (k == 1 || k == 2) { vec4 d = k == 1 ? vA : vB; c = d.rgb; float st = d.w; vec2 q = vU * 1700.; weave = sin(q.x) * sin(q.y) * smoothstep(1.6, .5, max(length(dFdx(q)), length(dFdy(q))));
					c *= .82 + .3 * vn(vU * vec2(14., 9.)); // linen: the photograph of a real cloth, its threads up close and its slubs from further away
					vec3 l1 = texture(tC, vec3(vU * 5.2, 9.)).rgb, l2 = texture(tC, vec3(vU.yx * 1.7 + .3, 9.)).rgb; cloth3 = l1 / max(textureLod(tC, vec3(.5, .5, 9.), 9.).rgb, .02) * (l2 / max(textureLod(tC, vec3(.5, .5, 9.), 9.).rgb, .02)); c *= mix(vec3(1.), clamp(cloth3, .35, 1.7), .62);
					if (st > .5 && st < 1.5) { float s = smoothstep(.35, .45, abs(fract(vU.x * 13.) - .5)); c = mix(c, c * vec3(.45, .38, .34), s * .75); }
					if (st > 1.5) { float s = smoothstep(.42, .46, abs(fract(vU.y * 6.) - .5)) + smoothstep(.40, .44, abs(fract(vU.y * 42.) - .5)) * step(.5, fract(vU.y * 1.2)); c = mix(c, vec3(.55, .42, .22) * .8, clamp(s, 0., 1.) * .5); }
					if (k == 1 && vK.z > 1.) { // a woven sash, a trimmed hem and an embroidered collar
						float y = (vK.z / 255. - .5) * .4, sash = smoothstep(.034, .030, abs(y)), collar = smoothstep(.13, .11, vK.w / 255.), hemline = smoothstep(.15, .13, a) * smoothstep(.05, .07, a);
						vec3 trim = mix(vB.rgb, vec3(.52, .40, .20), .35); float dots = step(.5, fract(vU.x * 60.)) * step(.5, fract(vU.y * 60.));
						c = mix(c, trim * (.7 + .3 * dots), max(collar, hemline) * .85); c = mix(c, vB.rgb * (.65 + .35 * step(.35, fract(y * 95.))) , sash); c *= mix(1., .62, smoothstep(.055, .034, abs(y)) * (1. - sash)); }
					{ float d = drape(vO); c *= .74 + .46 * smoothstep(.18, .78, d); }
					if (k == 1) { float dirt = smoothstep(.35, 0., a); c *= mix(vec3(1.), vec3(.62, .52, .40), dirt * (.6 + .5 * vn(vU * 30.))); } rough = .92; }
				else if (k == 3) { float s = h21(floor(vU * vec2(1500., 700.))); if (s < (a - .22) * 1.15) discard; float lock = vn(vU * vec2(420., 45.)); c = mix(vec3(.078, .047, .029), vec3(.42, .40, .37), dressGrey()); c *= (.40 + .85 * a) * (.45 + 1.1 * lock); rough = .82; }
				else if (k == 4) { vec2 e = vU - .5; float r = length(e); c = mix(vec3(.62, .57, .52), vec3(.075, .036, .016) * (1. + 1.5 * vn(vec2(atan(e.y, e.x) * 9., r * 20.))), smoothstep(.262, .235, r)); c = mix(c, vec3(.004), smoothstep(.115, .095, r)); c *= .55 + .45 * smoothstep(.5, .1, abs(e.y)); c = mix(c, vTone.rgb * vec3(.40, .235, .17), vShut); rough = mix(.12, .6, vShut); }
				else if (k == 5) { c = mix(vec3(.16, .085, .045), vec3(.27, .16, .085), vn(vU * 60.)) * (.6 + .6 * a); rough = .6; }
				else if (k == 6) { ${horned ? 'c = vec3(.040, .032, .027) * (.7 + .6 * vn(vU * 200.)); rough = .38;' : 'c = mix(vec3(.46, .29, .18), vec3(.62, .47, .33), vn(vU * vec2(8., 26.))) * (.85 + .15 * vn(vU * 300.)); rough = .78;'} }
				${p.animal ? '' : 'else if (k == 7) { c = mix(vec3(.17, .10, .055), vec3(.30, .19, .10), vn(vU * vec2(300., 14.))); rough = .7; }'}
				else { c = pelt(vU, a); rough = .95; }
				diffuseColor.rgb = c;`)
				.replace('void main() {', `// Folds that fall from the shoulders and the belt, seamless all the way round.
				float drape(vec3 p) { vec2 a = normalize(p.xz + 1e-4); return vn(a * 4.4 + vec2(p.y * .55, 7.)) * .62 + vn(a * 10. + vec2(3., p.y * 1.3)) * .38; }
				float fold(vec2 u) { return (texture(tN, vec3(u * 5.2, 9.)).a + texture(tN, vec3(u.yx * 1.7 + .3, 9.)).a) * 1.6 + .5 * vn(u * 90.); }
				float pelted(vec2 u) { return vn(u * 230.) + .5 * vn(u * 90.); }
				// Creases that cloth keeps from being worn and folded.
				float crease(vec3 p) { vec2 q = vec2(atan(p.x, p.z) * 1.1, p.y) * 7.; q += 1.3 * vec2(vn(q * .7), vn(q * .7 + 20.)); float a = 1. - abs(vn(q) * 2. - 1.), b = 1. - abs(vn(q * 2.1 + 9.) * 2. - 1.); return a * a * (1.6 - .6 * a) * .8 + .25 * b * b; }
				float dressGrey() { return vB.w > 2.5 ? .85 : vB.w > 1.9 ? .25 : 0.; }
				vec3 pelt(vec2 u, float a) { vec3 c = mix(vTone.rgb, vA.rgb, a); float s = vn(u * vec2(420., 60.)) * .6 + vn(u * vec2(900., 140.)) * .4; return c * (.62 + .7 * s); }
				void main() {`)
				.replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
				.replace('#include <normal_fragment_maps>', `if (k == 1 || k == 2 || k > 6) { vec2 ux = dFdx(vU), uy = dFdy(vU); float fine = smoothstep(.7, .2, max(length(ux), length(uy)) * 230.), e = k < 3 ? fold(vU) : pelted(vU); vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition); float hx = ((k < 3 ? fold(vU + ux) : pelted(vU + ux)) - e) * fine, hy = ((k < 3 ? fold(vU + uy) : pelted(vU + uy)) - e) * fine; if (k < 3) { hx *= .42; hy *= .42; vec3 ox = dFdx(vO), oy = dFdy(vO); float w = 11. * smoothstep(.09, .02, length(ox) + length(oy)), q = drape(vO); hx += (drape(vO + ox) - q) * w; hy += (drape(vO + oy) - q) * w; float w2 = 1.5 * smoothstep(.05, .012, length(ox) + length(oy)), q2 = crease(vO); hx += (crease(vO + ox) - q2) * w2; hy += (crease(vO + oy) - q2) * w2; } vec3 r1 = cross(dy, normal), r2 = cross(normal, dx); float det = dot(dx, r1); vec3 gr = sign(det) * (hx * r1 + hy * r2); normal = normalize(abs(det) * normal - .0016 * gr); }`)
				.replace('#include <lights_fragment_maps>', BAKED_LIGHT)
				// Light that wraps a little redder round the edge of a shadow is what makes skin look alive.
				.replace('#include <aomap_fragment>', 'if (k == 0) reflectedLight.directDiffuse += diffuseColor.rgb * vec3(.05, .016, .009) * (irradiance * .32); if (k == 4) reflectedLight.indirectSpecular *= .5; if (k == 3) { reflectedLight.indirectSpecular *= .15; reflectedLight.directSpecular *= .4; }')
		}
		mat.customProgramCacheKey = () => 'gente' + !!p.animal + horned
		depth.onBeforeCompile = (sh) => {
			Object.assign(sh.uniforms, uni)
			sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 kind;\n${play}`).replace('#include <begin_vertex>', move)
		}
		// Three levels of detail that read the same movement.
		const levels = [null, 0.032, 0.07].map((cell) => {
			const one = new THREE.BufferGeometry(), at = {}
			for (const [name, a] of Object.entries(g.attributes)) one.setAttribute(name, a)
			one.setIndex(cell ? coarser(p, view, cell) : g.index)
			for (const [name, size] of [['when', 4], ['body', 4], ['sway', 4], ['li', 4], ['tone', 4], ['dressA', 4], ['dressB', 4]]) { const a = at[name] = new THREE.InstancedBufferAttribute(new Float32Array(max * size), size); a.setUsage(THREE.DynamicDrawUsage); one.setAttribute(name, a) }
			const mesh = new THREE.InstancedMesh(one, mat, max)
			mesh.customDepthMaterial = depth; mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.count = 0; mesh.visible = false
			mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
			scene.add(mesh)
			return { mesh, at, n: 0 }
		})
		kinds[p.name] = { p, levels, uni, list: [] }
	}

	const one = new THREE.Object3D(), all = [], tmp = new Float32Array(5), sphere = new THREE.Sphere(), frustum = new THREE.Frustum(), vp = new THREE.Matrix4()
	/** who: { act, x, y, z, yaw, size, tone, dressA, dressB, path, speed } */
	function add(who) {
		who.phase ??= Math.random(); who.size ??= 1; who.on ??= true
		who.body ??= [0, 0, 0, 0]; who.sway ??= [0, 0, 0]; who.mix ??= 0; who.phase2 ??= Math.random(); who.mouth ??= 0 // set by crowd.js and main.js
		if (who.path) { who.len = [0]; for (let i = 1; i < who.path.length; i++) who.len.push(who.len[i - 1] + Math.hypot(who.path[i][0] - who.path[i - 1][0], who.path[i][1] - who.path[i - 1][1])); who.s ??= Math.random() * who.len.at(-1); who.dir ??= 1 }
		kinds[who.act].list.push(who); all.push(who)
		return who
	}
	/** Whether any part of someone can be seen past the walls of the quarter. */
	function seen(w, c) {
		const top = place.info.rooms[place.room(w.x, w.z, w.y)].c
		if (top !== 99 && c.y > top + 1) return false
		const dx = w.x - c.x, dz = w.z - c.z, l = Math.hypot(dx, dz)
		if (l < 3) return true
		for (const o of [0, -0.35, 0.35, -0.75, 0.75]) {
			const ex = w.x - dz / l * o, ez = w.z + dx / l * o
			let free = true
			for (let s = 0.4; s < l - 0.3 && free; s += 0.16) { const f = s / l, x = c.x + (ex - c.x) * f, z = c.z + (ez - c.z) * f; if (place.clear(x, z) < 0.02 && c.y + (w.y + 1.2 - c.y) * f < place.height(x, z) + 2.2) free = false }
			if (free) return true
		}
		return false
	}
	let turn = 0
	function step(dt, camera, reach) {
		turn++
		vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(vp)
		for (const w of all) {
			if (w.on && !w.path) w.phase += dt / kinds[w.act].p.secs * (w.rate ?? 1)
		}
		for (const k of Object.values(kinds)) {
			for (const l of k.levels) l.n = 0
			for (const w of k.list) {
				if (!w.on) continue
				const d = Math.hypot(w.x - camera.position.x, w.z - camera.position.z)
				const lens = w.act.startsWith('asno') ? 1.3 : 0.95; if (d > reach || (!w.main && d < lens)) { w.show = d > reach ? 0 : w.show; continue } // nobody is cut open by the lens
				sphere.center.set(w.x, w.y + 1, w.z); sphere.radius = 3.2 // wide enough to keep its shadow
				if (!frustum.intersectsSphere(sphere)) continue
				w.id ??= (Math.random() * 6) | 0
				if (w.seen === undefined || (turn + w.id) % 6 === 0 || turn - w.last > 6) w.seen = seen(w, camera.position)
				if (turn - (w.last ?? -9) > 6) { w.show = w.seen ? 1 : 0; w.held = 0 } // back in the picture
				w.last = turn
				// They fade in and out, and a moment behind a corner does not count.
				if (w.seen) w.held = 0.5; else w.held = (w.held ?? 0) - dt
				w.show = clamp((w.show ?? (w.seen ? 1 : 0)) + (w.held > 0 ? dt * 7 : -dt * 4), 0, 1)
				if (!w.main && w.show <= 0) continue
				const lv = w.lv ?? 2, edge = (a) => near * a * (lv <= (a > 1 ? 1 : 0) ? 1.1 : 0.94)
				w.lv = w.main || d < edge(1) ? 0 : d < edge(2.8) ? 1 : 2
				const gone = w.main ? w.gone ?? 0 : Math.max(1 - w.show, clamp((lens + 0.5 - d) / 0.5, 0, 1) * 0.9, clamp((d - reach + 3) / 3, 0, 1))
				const level = k.levels[w.lv], { mesh, at } = level, n = level.n
				if (n >= max) continue
				level.n++
				one.position.set(w.x, w.y, w.z); one.rotation.set(0, w.yaw, 0); one.scale.setScalar(w.size); one.updateMatrix()
				mesh.setMatrixAt(n, one.matrix)
				place.light(w.x, w.z, tmp, 0, w.y)
				at.when.setXYZW(n, (((w.phase % 1) + 1) % 1) * k.p.frames, (((w.phase2 % 1) + 1) % 1) * k.uni.vF2.value, w.mix, w.mouth); at.body.setXYZW(n, ...w.body); at.sway.setXYZW(n, w.sway[0], w.sway[1], w.sway[2], gone)
				at.li.setXYZW(n, tmp[0], tmp[1], tmp[2], tmp[3]); at.tone.setXYZW(n, ...w.tone, tmp[4]); at.dressA.setXYZW(n, ...w.dressA); at.dressB.setXYZW(n, ...w.dressB)
			}
			for (const { mesh, at, n } of k.levels) {
				mesh.count = n; mesh.visible = n > 0
				if (n) { mesh.instanceMatrix.needsUpdate = true; for (const a of Object.values(at)) a.needsUpdate = true }
			}
		}
	}
	/** Lets a loop melt out of another one. */
	const blend = (act, from) => { Object.assign(kinds[act].uni.tV2, { value: kinds[from].p.tex }); kinds[act].uni.vLo2.value.set(...kinds[from].p.lo); kinds[act].uni.vS2.value.set(...kinds[from].p.s); kinds[act].uni.vF2.value = kinds[from].p.frames }
	return { add, step, all, kinds, blend }
}
