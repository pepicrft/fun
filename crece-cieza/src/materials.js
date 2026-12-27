import * as THREE from 'three'

/** Uniforms every material shares, so one change reaches the whole scene. */
export const shared = {
	uTime: { value: 0 },
	uNight: { value: 0 },
	uPhoto: { value: null },
	uMask: { value: null },
	uPaint: { value: null },
	uEdge: { value: null },
	uLeaves: { value: null },
	uDetail: { value: null },
	uSlots: { value: Array.from({ length: 16 }, () => new THREE.Vector3(-1, -1, 0)) }, // tile x, tile y, fade
	uSun: { value: new THREE.Vector3(0, 1, 0) },
	uGlint: { value: new THREE.Color() },
}

const COMMON = /* glsl */ `
	uniform float uTime, uNight;
	uniform sampler2D uPhoto, uMask, uPaint, uEdge;
	uniform vec3 uSun, uGlint;
	float hash1(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
	float noise2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
		return mix(mix(hash1(i), hash1(i + vec2(1, 0)), f.x), mix(hash1(i + vec2(0, 1)), hash1(i + 1.), f.x), f.y); }
	float fbm(vec2 p) { return noise2(p) * .55 + noise2(p * 2.1 + 7.) * .3 + noise2(p * 4.3 + 3.) * .15; }
	vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
	float edgeAt(vec2 p) { return texture2D(uEdge, vec2(atan(p.y, p.x) / 6.2831853 + .5 / 1024., .5)).r; }
`

/** The aerial photo: the whole island, sharpened with the 25 cm tiles that have arrived. */
const PHOTO = /* glsl */ `
	uniform sampler2D uDetail; uniform vec3 uSlots[16];
	vec3 aerial(vec2 p) {
		vec2 uv = p / 4000. + .5;
		vec3 base = texture2D(uPhoto, vec2(uv.x, 1. - uv.y)).rgb, fine = texture2D(uDetail, (p + 2000.) / 1000.).rgb;
		ivec2 t = ivec2(floor((p + 2000.) / 250.));
		if (t.x < 0 || t.y < 0 || t.x > 15 || t.y > 15) return base;
		vec3 slot = uSlots[(t.y % 4) * 4 + t.x % 4];
		return ivec2(slot.xy) == t ? mix(base, fine, slot.z) : base;
	}
`

/** Adds GLSL to a stock Three.js material, so lights, shadows and fog keep working. */
let programs = 0
function patch(material, { vertexHead = '', normal, position, fragmentHead = '', color, emissive, cut, upright }) {
	material.onBeforeCompile = (s) => {
		Object.assign(s.uniforms, shared)
		s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + COMMON + vertexHead)
		if (normal) s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', normal)
		if (position) s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', position)
		s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + COMMON + fragmentHead)
		if (color) s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + color)
		if (cut) s.fragmentShader = s.fragmentShader.replace('#include <alphatest_fragment>', cut)
		if (upright) s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal), nonPerturbedNormal = normal;')
		if (emissive) s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', emissive)
	}
	// Three.js would otherwise share one program, because every callback has the same source.
	const key = 'cieza' + programs++
	material.customProgramCacheKey = () => key
	return material
}

const PAVING = /* glsl */ `
	vec3 paving(vec3 ground, vec2 p, vec4 paint) {
		float near = 1. - smoothstep(.15, .6, fwidth(p.x) + fwidth(p.y));
		float grain = noise2(p * .9) * .35 + noise2(p * .16) * .4 + mix(.5, noise2(p * 5.), near) * .25;
		vec2 stone = fract(p * 2.2 + vec2(noise2(p * 3.), noise2(p * 3. + 9.)) * .5);
		float joint = 1. - .3 * near * (1. - smoothstep(.0, .12, min(stone.x, stone.y)));
		vec3 cobble = lin(vec3(.67, .63, .57)) * (.72 + .5 * grain) * joint;
		vec3 asphalt = lin(vec3(.50, .50, .51)) * (.74 + .5 * grain);
		vec3 soil = mix(lin(vec3(.65, .53, .43)), lin(vec3(.55, .58, .38)), smoothstep(.35, .75, fbm(p * .035))) * (.8 + .4 * grain);
		vec3 tapia = lin(vec3(.68, .61, .51)) * (.62 + .7 * grain);
		ground = mix(ground, cobble, paint.r); ground = mix(ground, asphalt, paint.g);
		ground = mix(ground, soil, paint.b); return mix(ground, tapia, paint.a);
	}
`
const GROUND_VERTEX = { vertexHead: 'varying vec3 vWorld;', position: 'vec3 transformed = position; vWorld = position;' }

/** The real terrain: aerial photo, moving water and whatever you have paved. */
export const terrainMaterial = () => patch(new THREE.MeshLambertMaterial(), {
	...GROUND_VERTEX,
	fragmentHead: 'varying vec3 vWorld; float vWater;' + PHOTO + PAVING,
	color: /* glsl */ `
		vec2 p = vWorld.xz;
		if (length(p) > edgeAt(p)) discard;
		vec2 uv = p / 4000. + .5; uv.y = 1. - uv.y;
		vec3 mask = texture2D(uMask, uv).rgb;
		// Streets get less sky the closer the buildings are.
		float walls = texture2D(uMask, uv, 3.).b * (1. - mask.b);
		vec3 ground = aerial(p) * 1.12 * (1. - .35 * walls);
		vec4 paint = texture2D(uPaint, p / 8000. + .5) * (1. - smoothstep(.3, .7, max(mask.r, max(mask.g, mask.b))));
		ground = paving(ground, p, paint);
		vWater = smoothstep(.35, .65, mask.r);
		float ripple = fbm(p * .11 + vec2(uTime * .22, -uTime * .3));
		vec3 river = mix(lin(vec3(.17, .29, .25)), lin(vec3(.33, .43, .34)), ripple * .7 + .3 * noise2(p * .8 + vec2(uTime * .5, -uTime * .6)));
		diffuseColor.rgb = mix(ground, river, vWater * .92);`,
	emissive: /* glsl */ `
		float spark = smoothstep(.68, 1., noise2(p * vec2(.5, 1.3) + uTime * .8) * .5 + noise2(p * vec2(1.4, .6) - uTime) * .5) * .55;
		totalEmissiveRadiance += uGlint * spark * vWater;
		// Street lamps, brightest where the streets are.
		float lamps = smoothstep(.3, .7, mask.g) * (.35 + .65 * smoothstep(.45, .7, noise2(p * .05)));
		totalEmissiveRadiance += uNight * lin(vec3(1., .66, .3)) * (lamps * .16 + (paint.r + paint.g + paint.a) * .1);`,
})

/** The land you add. Near the island it picks up the colours of the real edge. */
export const newLandMaterial = () => patch(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), {
	...GROUND_VERTEX,
	fragmentHead: 'varying vec3 vWorld;' + PAVING,
	color: /* glsl */ `
		vec2 p = vWorld.xz;
		float r = length(p), edge = edgeAt(p);
		vec2 uv = p * min(1., edge * .985 / r) / 4000. + .5; uv.y = 1. - uv.y;
		vec3 meadow = mix(lin(vec3(.72, .65, .51)), lin(vec3(.52, .56, .37)), smoothstep(.35, .68, fbm(p * .012))) * (.82 + .36 * noise2(p * .35));
		vec3 ground = mix(meadow, texture2D(uPhoto, uv, 5.).rgb, exp(-max(0., r - edge) / 130.));
		vec4 paint = texture2D(uPaint, p / 8000. + .5);
		diffuseColor.rgb = paving(ground, p, paint);`,
	emissive: 'totalEmissiveRadiance += uNight * lin(vec3(1., .66, .3)) * (paint.r + paint.g + paint.a) * .1;',
})

/** Cliffs and the underside of the island. */
export const rockMaterial = () => patch(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, flatShading: true }), {
	...GROUND_VERTEX,
	fragmentHead: 'varying vec3 vWorld;',
	color: /* glsl */ `
		float warp = fbm(vWorld.xz * .006) * 90.;
		float strata = noise2(vec2((vWorld.y + warp) * .045, 3.)) * .6 + noise2(vec2((vWorld.y + warp) * .17, 8.)) * .4;
		vec3 rock = mix(lin(vec3(.58, .48, .42)), lin(vec3(.88, .80, .69)), strata);
		rock = mix(rock, lin(vec3(.50, .42, .44)), smoothstep(-120., -620., vWorld.y));
		// Ledges, cracks and grit, for when the camera is close.
		vec2 side = vec2(vWorld.x + vWorld.z, vWorld.y);
		float near = 1. - smoothstep(.4, 2.5, fwidth(side.x) + fwidth(side.y));
		float ledge = noise2(vec2(side.x * .02, (vWorld.y + warp) * .7)), crack = abs(noise2(side * vec2(.16, .05) + warp * .1) - .5);
		rock *= mix(1., (.72 + .5 * ledge) * (.62 + .38 * smoothstep(.0, .07, crack)) * (.75 + .5 * fbm(side * .9)), near);
		diffuseColor.rgb = rock * (.8 + .35 * noise2(vWorld.xz * .05 + vWorld.y * .04));`,
})

const FACADE = {
	fragmentHead: PHOTO + /* glsl */ `
		varying vec3 vWorld; varying vec4 vFace; varying float vTall; float vLit;
		vec3 plaster(float s) {
			vec3 c = mix(vec3(.92, .90, .85), vec3(.88, .82, .70), step(.34, s));
			c = mix(c, vec3(.84, .73, .55), step(.58, s)); c = mix(c, vec3(.80, .64, .53), step(.72, s));
			c = mix(c, vec3(.90, .89, .87), step(.82, s)); return mix(c, vec3(.76, .78, .77), step(.95, s));
		}
		vec3 block(float s) {
			vec3 c = mix(vec3(.72, .55, .45), vec3(.86, .82, .74), step(.34, s));
			c = mix(c, vec3(.62, .44, .36), step(.62, s)); return mix(c, vec3(.80, .77, .72), step(.80, s));
		}
		float inBox(vec2 f, vec2 lo, vec2 hi, vec2 w) { vec2 a = smoothstep(lo - w, lo + w, f) * (1. - smoothstep(hi - w, hi + w, f)); return a.x * a.y; }
	`,
	color: /* glsl */ `
		// vFace: metres along the wall, metres above the street, look + seed, surface (0 wall, 1 photo, 2 tiles, 3 flat)
		// Rounded, because interpolation makes the last digits differ between pixels.
		float look = floor(vFace.z), s = floor(fract(vFace.z) * 1024. + .5) / 1024., surface = floor(vFace.w + .5);
		vec2 m = vFace.xy; float px = max(fwidth(m.x), fwidth(m.y)); // metres per pixel
		float near = 1. - smoothstep(.12, .4, px);
		vec3 base = look < .5 ? plaster(s) : look < 1.5 ? block(s) : look < 2.5 ? mix(vec3(.72, .62, .48), vec3(.86, .80, .70), fract(s * 19.)) : vec3(.80, .70, .55);
		base *= .92 + .12 * fract(s * 37.);
		vLit = 0.;
		if (surface < .5) {
			// Plaster that has seen some summers: patches, rain streaks, damp at the street.
			vec2 q0 = m + s * 57.;
			float patches = fbm(q0 * .55), streak = noise2(vec2(q0.x * 2.6, q0.y * .22));
			base *= .84 + .24 * patches; base *= 1. - .1 * smoothstep(.55, .95, streak) * smoothstep(0., 3., m.y);
			base = mix(base, base * vec3(.80, .77, .72), (1. - smoothstep(.2, 1.5 + patches, m.y)) * .7);
			if (look > .5 && look < 1.5 && s < .34 || look > .5 && look < 1.5 && s > .62 && s < .80) { // brick
				vec2 b = vec2(m.x * 4. + mod(floor(m.y * 13.), 2.) * .5, m.y * 13.);
				base *= mix(1., .86 + .26 * hash1(floor(b)) - .16 * step(fract(b.y), .16), 1. - smoothstep(.02, .07, px));
			}
			if (look > 1.5) base *= mix(1., .82 + .36 * noise2(vec2(q0.x * 1.7, floor(q0.y * 2.4) * 3.1 + q0.y * .3)), near); // rammed earth courses

			float bay = (look > 1.5 ? 4.2 : look < .5 ? 2.7 : 2.9) * (.92 + .2 * fract(s * 71.));
			vec2 q = m / vec2(bay, 3.1), cell = floor(q), f = fract(q), w = fwidth(q);
			float far = smoothstep(.25, .7, max(w.x, w.y)), h1 = hash1(cell + s * 91.), h2 = hash1(cell * 1.7 + s * 311.), h3 = hash1(cell + s * 17.);
			bool street = cell.y < .5, tall = look < .5 ? h3 < .45 : look < 1.5 && h3 < .6; // tall: a glazed door onto a balcony
			vec2 half_ = look < .5 ? vec2(.17, 0.) : look < 1.5 ? vec2(.27, 0.) : vec2(.10, 0.);
			float x0 = .5 - half_.x, x1 = .5 + half_.x, y0 = look > 1.5 ? .44 : tall ? .05 : .32, y1 = look > 1.5 ? .74 : .76;
			if (street) { bool shop = look > .5 && look < 1.5 && h2 < .55; x0 = shop ? .06 : .32; x1 = shop ? .94 : .68; y0 = 0.; y1 = shop ? .82 : .72; }
			vec2 lo = vec2(x0, y0), hi = vec2(x1, y1), sz = vec2(bay, 3.1);
			float valid = step(0., m.y) * step(m.y, vTall - .5) * step(look < 1.5 ? .07 : .3, h1);
			float hole = inBox(f, lo, hi, w), opening = mix(hole, (hi.x - lo.x) * (hi.y - lo.y), far) * valid;
			// Painted surround and sill.
			float surround = inBox(f, lo - .13 / sz, hi + .13 / sz, w) * valid * (1. - far);
			base = mix(base, look < 1.5 ? mix(base * 1.12, vec3(.90, .88, .83), .35) : base * .86, surround * .8);
			base *= 1. - .45 * valid * (1. - far) * inBox(f, vec2(lo.x - .06, lo.y - .11), vec2(hi.x + .06, lo.y - .04), w) * step(.1, lo.y);
			// Inside: frame, glass that mirrors the sky, and a roller blind left at any height.
			vec2 g = (f - lo) / (hi - lo);
			vec3 wood = mix(vec3(.86, .85, .82), mix(vec3(.36, .24, .16), vec3(.24, .33, .28), step(.6, fract(s * 13.))), step(.45, fract(s * 7.)));
			vec3 glass = mix(vec3(.10, .12, .14), vec3(.36, .44, .50), smoothstep(.1, 1.1, g.y + (h2 - .5) * .7) * .75);
			float blind = street || look > 1.5 ? 0. : step(1. - h2 * h2 * 1.1, g.y);
			vec3 slats = mix(vec3(.80, .78, .73), wood, .3) * (1. - .22 * near * step(.7, fract(m.y * 11.)));
			vec2 fw = .055 / ((hi - lo) * sz), aa = fwidth(g);
			float pane = inBox(g, fw, 1. - fw, aa) * (1. - (1. - smoothstep(fw.x * .4, fw.x * .4 + aa.x, abs(g.x - .5))));
			vec3 inside = mix(wood, glass, mix(pane, .75, far)); inside = mix(inside, slats, blind * mix(1., .6, far));
			if (street && h2 >= .3) inside = mix(wood * .85, wood * .6, near * step(.8, fract(g.x * 4.))); // a door
			if (look > 1.5) inside = vec3(.13, .10, .08);
			inside *= 1. - .55 * (1. - far) * (smoothstep(.86, 1., g.y) + .6 * (1. - smoothstep(0., .1, g.x))); // shade of the reveal
			base = mix(base, inside, opening);
			// Balcony: slab, its shadow and the iron railing.
			if (tall && !street) {
				float on = valid * (1. - far), across = smoothstep(lo.x - .13, lo.x - .1, f.x) * (1. - smoothstep(hi.x + .1, hi.x + .13, f.x));
				float bars = max(1. - smoothstep(.0, .035 + px, abs(fract(m.x * 7.) - .5) * .14), step(.33, f.y) * step(f.y, .355));
				base = mix(base, vec3(.12), on * across * step(.05, f.y) * step(f.y, .355) * mix(.45, bars * .85, near));
				base = mix(base, vec3(.74, .71, .66), on * across * step(f.y, .05)); 
				base *= 1. - .35 * on * across * step(.9, f.y) * (1. - hole);
			}
			vLit = mix(pane * hole * (1. - blind * .75), .2, far) * step(.52, h1 * .5 + h2 * .5) * valid * (look > 1.5 ? .6 : 1.);
			// Cornice and the shade under it.
			float drop = vTall - m.y;
			base = mix(base, base * 1.1, step(drop, .28) * near); base *= 1. - .3 * smoothstep(.75, .28, drop) * step(.28, drop);
			base *= mix(.66, 1., smoothstep(-1., 6., m.y)); // less sky reaches the street
		} else if (surface > 1.5 && surface < 2.5) {
			// Curved clay tiles in rows, each a little different, with lichen on the older roofs.
			vec2 t = vec2(m.x * 4.2, m.y * 2.6), id = floor(t); float fine = 1. - smoothstep(.05, .16, px);
			vec3 clay = mix(vec3(.72, .60, .47), vec3(.74, .49, .37), smoothstep(.3, .75, fract(s * 23.)));
			clay *= .80 + .34 * fbm(vWorld.xz * .5 + s * 40.);
			clay = mix(clay, vec3(.55, .53, .44), smoothstep(.55, .8, fbm(vWorld.xz * 1.1 + 30.)) * .5 * fract(s * 61.));
			float curve = sin(fract(t.x) * 3.1416), lap = smoothstep(0., .25, fract(t.y));
			base = clay * mix(1., (.82 + .3 * hash1(id)) * (.62 + .5 * curve) * (.78 + .24 * lap), fine);
			base *= 1. + .12 * smoothstep(.5, 0., abs(m.x)) + .12 * smoothstep(.5, 0., abs(vTall - m.x)); // ridge tiles at the ends
		} else if (surface > 2.5) {
			// Flat roof: tiled terrace, gravel or paint, behind a parapet that throws some shade.
			float pick = fract(s * 5.3), border = min(min(m.x, vTall - m.x), m.y);
			base = pick < .45 ? vec3(.62, .43, .35) : pick < .75 ? vec3(.66, .64, .60) : vec3(.78, .75, .69);
			if (look > 1.5) base = mix(vec3(.66, .55, .42), vec3(.76, .67, .54), pick); // beaten earth
			base *= .74 + .42 * fbm(vWorld.xz * .45 + s * 30.); base *= 1. - .3 * smoothstep(.6, .85, fbm(vWorld.xz * .9 + 50.));
			vec2 slab = fract(vWorld.xz * 2.5); base *= 1. - .12 * near * step(min(slab.x, slab.y), .08) * step(pick, .45);
			if (look < 2.5) { base = mix(base, vec3(.80, .77, .71), 1. - smoothstep(.24, .24 + px, border)); base *= 1. - .45 * smoothstep(1.1, .24, border) * step(.24 + px, border); }
		}
		base = lin(base);
		if (surface > .5 && surface < 1.5) base = aerial(vWorld.xz) * 1.12;
		diffuseColor.rgb = base;`,
	emissive: 'totalEmissiveRadiance += uNight * vLit * mix(lin(vec3(1., .62, .25)), lin(vec3(1., .84, .55)), fract(s * 51.)) * 1.5;',
}

/** Buildings that exist, from the Catastro. */
export const realMaterial = () => patch(new THREE.MeshLambertMaterial(), {
	...FACADE,
	vertexHead: 'attribute vec4 aFace; attribute float aTall; varying vec3 vWorld; varying vec4 vFace; varying float vTall;',
	position: 'vec3 transformed = position; vWorld = position; vFace = aFace; vTall = aTall;',
})

// One prism per instance: four free corners, a base, a top and a ridge.
const PRISM = /* glsl */ `
	attribute vec4 aCorner, aFacet;
	attribute vec4 iA, iB, iC, iD;
	varying vec3 vWorld; varying vec4 vFace; varying float vTall;
	float grown(float born) { float t = clamp((uTime - born) / .85, 0., 1.) - 1.; return 1. + t * t * (2.7 * t + 1.7); }
	vec3 point(float k) {
		float g = grown(iD.x), top = mix(iC.x, iC.y, g);
		if (k > 7.5) {
			vec2 a = (iA.xy + iA.zw) * .5, b = (iB.xy + iB.zw) * .5;
			vec2 p = iC.z < 0. ? (a + b) * .5 : k < 8.5 ? a : b;
			return vec3(p.x, top + abs(iC.z) * g, p.y);
		}
		float c = mod(k, 4.);
		vec2 p = c < .5 ? iA.xy : c < 1.5 ? iA.zw : c < 2.5 ? iB.xy : iB.zw;
		return vec3(p.x, k < 3.5 ? iC.x : top, p.y);
	}
	void prism(out vec3 pos, out vec3 nor) {
		vec3 a = point(aFacet.x), b = point(aFacet.y), c = point(aFacet.z);
		pos = point(aCorner.x);
		bool roof = aFacet.w > .5;
		// Tiled roofs hang over the street, never over the neighbour.
		if (roof && iC.z > 0. && aCorner.x < 7.5) {
			vec2 mid = aCorner.x < 5.5 ? (iA.xy + iA.zw) * .5 : (iB.xy + iB.zw) * .5, d = pos.xz - mid;
			float l = length(d); pos.xz += d / l * .42; pos.y -= .42 * iC.z / l;
		}
		nor = normalize(cross(b - a, c - a) + vec3(0., 1e-5, 0.));
		if (grown(iD.x) <= 0.001) pos = vec3(iA.x, iC.x - 50., iA.y);
		vec2 along = normalize(b.xz - a.xz + 1e-5);
		vFace = vec4(dot(pos.xz - a.xz, along), pos.y - iD.z, iC.w, roof ? (iC.z == 0. ? 3. : 2.) : 0.);
		vTall = iD.y * 3.1; vWorld = pos;
		// On a roof: metres along the eave, metres up from it, and the length of the eave.
		if (roof) { vFace.y = aCorner.x > 7.5 ? distance(pos.xz, (a.xz + b.xz) * .5 + along * (dot(pos.xz - (a.xz + b.xz) * .5, along))) : 0.; vTall = distance(a.xz, b.xz); }
	}
`
export const prismMaterial = () => patch(new THREE.MeshLambertMaterial(), {
	...FACADE,
	vertexHead: PRISM,
	normal: 'vec3 prismAt, objectNormal; prism(prismAt, objectNormal);',
	position: 'vec3 transformed = prismAt;',
})
export const prismDepth = () => patch(new THREE.MeshDepthMaterial(), { vertexHead: PRISM, position: 'vec3 transformed, prismNormal; prism(transformed, prismNormal);' })

const TREE = /* glsl */ `
	attribute vec4 iA; attribute vec2 iB; // x, y, z, size; kind + seed, born
	attribute vec2 aLeaf; varying vec2 vLeaf;
	varying vec3 vWorld; varying vec3 vTree;
	vec3 tree() {
		float kind = floor(iB.x), s = fract(iB.x);
		float g = clamp((uTime - iB.y) / .8, 0., 1.); g = 1. - pow(1. - g, 3.);
		if (kind < .5) { vec4 paint = texture2D(uPaint, iA.xz / 8000. + .5); g *= 1. - step(.3, max(max(paint.r, paint.g), max(paint.b, paint.a))); }
		vec3 p = position;
		if (kind > 3.5) p.xz *= .38; else if (kind > .5 && kind < 1.5) p.xz *= .8 - .35 * smoothstep(.5, 1.2, p.y); else if (kind > 1.5 && kind < 2.5) { p.xz *= 1.2; p.y *= .85; }
		float a = s * 6.28, c = cos(a), d = sin(a);
		p.xz = mat2(c, -d, d, c) * p.xz * (.85 + .4 * fract(s * 17.));
		vLeaf = aLeaf; vTree = vec3(kind, s, position.y); vWorld = iA.xyz + p * iA.w * g;
		return vWorld;
	}
`
// Cards covered in leaves around a small solid core. aLeaf.x is -1 on the core and -2 on the trunk.
const LEAVES = /* glsl */ `
	uniform sampler2D uLeaves; varying vec2 vLeaf;
	vec4 leaves() {
		vec4 t = texture2D(uLeaves, vLeaf);
		if (vLeaf.x < -1.5) return vec4(0.);
		if (vLeaf.x < -.5) return vec4(1., .62, 0., 0.);
		// Smaller copies of the texture lose leaves, so keep more of what is left.
		vec2 d = fwidth(vLeaf) * 256.;
		if (t.a * (1. + .35 * max(0., log2(max(d.x, d.y)))) < .5) discard;
		return vec4(1., t.r / max(t.a, .05), 0., 0.);
	}
`
export const treeMaterial = () => patch(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), {
	vertexHead: TREE,
	position: 'vec3 transformed = tree();',
	fragmentHead: 'varying vec3 vWorld; varying vec3 vTree;' + LEAVES,
	color: /* glsl */ `
		float k = vTree.x, s = vTree.y;
		vec3 leaf = mix(vec3(.30, .37, .21), vec3(.45, .49, .31), s);
		if (k > .5) leaf = mix(vec3(.24, .34, .20), vec3(.33, .42, .24), s);
		if (k > 1.5) leaf = mix(vec3(.95, .66, .73), vec3(1., .85, .87), s);
		if (k > 2.5) leaf = mix(vec3(.31, .42, .22), vec3(.45, .52, .28), s);
		if (k > 3.5) leaf = vec3(.17, .24, .16);
		vec4 cut = leaves();
		bool bloom = k > 1.5 && k < 2.5;
		leaf *= bloom ? .86 + .2 * smoothstep(.2, 1.1, vTree.z) : .68 + .5 * smoothstep(.2, 1.1, vTree.z);
		leaf *= (bloom ? .55 + .5 * cut.g : cut.g) * (.85 + .45 * noise2(vWorld.xz * .9 + vWorld.y));
		if (bloom) leaf = mix(leaf, vec3(.42, .34, .24), .45 * step(cut.g, .6));
		diffuseColor.rgb = lin(cut.r > 0. ? clamp(leaf, 0., 1.) : vec3(.31, .25, .20));`,
	upright: true, // both faces of a card are lit as part of the round crown
	emissive: 'totalEmissiveRadiance += diffuseColor.rgb * (vTree.x > 1.5 && vTree.x < 2.5 ? .4 : .18) * (1. - uNight);', // light that comes through the leaves
})
export const treeDepth = () => patch(new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }), { vertexHead: TREE, position: 'vec3 transformed = tree();', fragmentHead: LEAVES, cut: 'leaves();' })

export const skyMaterial = () => new THREE.ShaderMaterial({
	side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
	uniforms: { ...shared, uTop: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uLow: { value: new THREE.Color() }, uHalo: { value: new THREE.Color() } },
	vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position.z = 0.; }',
	fragmentShader: COMMON + /* glsl */ `
		uniform vec3 uTop, uMid, uLow, uHalo; varying vec3 vDir;
		void main() {
			vec3 d = normalize(vDir);
			vec3 c = mix(uMid, uTop, smoothstep(.0, .55, d.y)); c = mix(c, uLow, smoothstep(.02, -.6, d.y));
			float sun = max(0., dot(d, uSun));
			c += uHalo * (pow(sun, 7.) * .35 + pow(sun, 900.) * 3.);
			vec2 g = d.xz / (1.1 + abs(d.y)) * 170.; vec2 i = floor(g);
			float star = step(.985, hash1(i)) * smoothstep(.35, .0, length(fract(g) - .5)) * smoothstep(-.1, .3, d.y);
			gl_FragColor = vec4(c + uNight * star * hash1(i + 9.), 1.);
			#include <tonemapping_fragment>
			#include <colorspace_fragment>
		}`,
})

export const cloudMaterial = () => new THREE.ShaderMaterial({
	transparent: true, depthWrite: false,
	uniforms: { ...shared, uBright: { value: new THREE.Color() }, uShade: { value: new THREE.Color() } },
	vertexShader: /* glsl */ `
		attribute vec4 iPuff; attribute vec2 iLook; varying vec2 vUv; varying vec3 vPuff;
		void main() {
			vUv = position.xy; vPuff = vec3(iLook, 0.);
			vec4 at = viewMatrix * vec4(iPuff.xyz, 1.);
			vPuff.z = smoothstep(500., 1700., -at.z); // fade before the camera flies into one
			at.xy += position.xy * iPuff.w; gl_Position = projectionMatrix * at;
		}`,
	fragmentShader: COMMON + /* glsl */ `
		uniform vec3 uBright, uShade; varying vec2 vUv; varying vec3 vPuff;
		void main() {
			float r = length(vUv), n = fbm(vUv * 2.6 + vPuff.x * 40.);
			float a = smoothstep(1., .25, r + (n - .5) * .85);
			float light = smoothstep(-.7, .75, vUv.y * .55 + vPuff.y + (n - .5) * .9);
			gl_FragColor = vec4(mix(uShade, uBright, light), a * .8 * vPuff.z);
			if (gl_FragColor.a < .01) discard;
			#include <tonemapping_fragment>
			#include <colorspace_fragment>
		}`,
})

export const fallMaterial = () => new THREE.ShaderMaterial({
	transparent: true, depthWrite: false, side: THREE.DoubleSide,
	uniforms: { ...shared, uBright: { value: new THREE.Color() } },
	vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
	fragmentShader: COMMON + /* glsl */ `
		uniform vec3 uBright; varying vec2 vUv;
		void main() {
			float drop = sqrt(vUv.y);
			float n = noise2(vec2(vUv.x * 14., drop * 16. - uTime * 2.4)) * .6 + noise2(vec2(vUv.x * 34., drop * 34. - uTime * 4.)) * .4;
			float side = smoothstep(0., .18, vUv.x) * smoothstep(1., .82, vUv.x);
			gl_FragColor = vec4(mix(lin(vec3(.45, .72, .72)), vec3(1.), .35 + n * .65) * uBright, side * (1. - vUv.y) * (.45 + .6 * n));
			#include <tonemapping_fragment>
			#include <colorspace_fragment>
		}`,
})
