import * as THREE from 'three'
import { BAKED_LIGHT, U } from './light.js'

// Materials, in the order of tools/mesh.py. 20 is the terrain.
const WOOD = 5, STUCCO = 8, CASTER = 99 // casters are plain copies of walls and roofs that only throw shadows

const LIB = /* glsl */`
	precision highp sampler2DArray;
	uniform sampler2DArray tC, tN; uniform vec3 uBounce[3], uLamp; uniform float uTime, uHoy; uniform sampler2D tHoy;
	varying vec4 vBake; varying vec4 vAux; varying vec3 vP0, vWN; vec3 vP;
	float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
	float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
	float fbm(vec2 p){ return vn(p) * .5 + vn(p * 2.03 + 7.1) * .25 + vn(p * 4.1 + 3.7) * .125 + vn(p * 8.3) * .0625; }
	struct Surf { vec3 c; vec2 n; float r, h; }; // colour, slope, roughness, height
	Surf tex(int l, vec2 uv){ Surf s; s.c = texture(tC, vec3(uv, float(l))).rgb; vec4 q = texture(tN, vec3(uv, float(l))); s.n = q.xy * 2. - 1.; s.r = q.z; s.h = q.w * 2. - 1.; return s; }
	// Two offset copies blended by noise hide the repeat.
	Surf tile(int l, vec2 uv){ float k = smoothstep(.35, .65, vn(uv * .9 + float(l) * 3.)); Surf a = tex(l, uv), b = tex(l, uv.yx * vec2(-.83, .83) + .37); a.c = mix(a.c, b.c, k); a.n = mix(a.n, b.n.yx * vec2(1., -1.), k); a.r = mix(a.r, b.r, k); a.h = mix(a.h, b.h, k); return a; }
	float high(int l, vec2 uv, float lod){ float k = smoothstep(.35, .65, vn(uv * .9 + float(l) * 3.)); return mix(textureLod(tN, vec3(uv, float(l)), lod).a, textureLod(tN, vec3(uv.yx * vec2(-.83, .83) + .37, float(l)), lod).a, k) * 2. - 1.; }
	Surf mixS(Surf a, Surf b, float k){ a.c = mix(a.c, b.c, k); a.n = mix(a.n, b.n, k); a.r = mix(a.r, b.r, k); a.h = mix(a.h, b.h, k); return a; }
	// Rounded stones packed together: where in its stone a point lies, how near the joint, and a number for each stone.
	vec4 stones(vec2 p){ vec2 i = floor(p), f = fract(p), m = vec2(0.), own = vec2(0.); float a = 9., b = 9.;
		for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), r = g + .5 + .38 * (vec2(h21(i + g), h21(i + g + 31.7)) * 2. - 1.) - f; float d = dot(r, r); if (d < a) { b = a; a = d; m = r; own = i + g; } else if (d < b) b = d; }
		return vec4(-m, sqrt(b) - sqrt(a), h21(own + 7.)); }
	// Painted skirting in red ochre, like the ones found in the dig: a plain foot, a band of crossed ribbons and two lines.
	float dado(float x, float h, float scale){ float e = fwidth(h) + .004, y = (h - .33) / .27, w = (fwidth(x) * scale + .02) * 1.2;
		float foot = 1. - smoothstep(.24 - e, .24 + e, h), lines = smoothstep(.012 + e, .012, abs(h - .29)) + smoothstep(.016 + e, .016, abs(h - .64)) + smoothstep(.005 + e, .005, abs(h - .685));
		float t = abs(fract(x * scale) - .5) * 2., u = abs(fract(x * scale + .5) - .5) * 2., inside = step(0., y) * step(y, 1.);
		float ribbon = smoothstep(.06 + w, .06, abs(t - y)) + smoothstep(.06 + w, .06, abs(u - y)) + smoothstep(.13 + w, .13, t * 2. + abs(y - .5)) * .8 + smoothstep(.13 + w, .13, u * 2. + abs(y - .5)) * .8;
		return clamp(foot * .92 + lines + ribbon * inside, 0., 1.); }
	float heave(vec2 p){ vec2 q = p + 9. * vec2(vn(p * .03), vn(p * .03 + 40.)); return abs(vn(q * .023) * 2. - 1.) * .9 + vn(q * .071) * .55 + vn(q * .21) * .22; }
	vec3 tone(vec3 c, vec3 to, float k){ float l = dot(c, vec3(.3, .55, .15)); return mix(c, to * pow(l / .35, .55), k); }`

const BODY = {
	// Street fronts: earth walls under a worn gypsum coat.
	0: `Surf e = tile(0, uv * .55); e.c = tone(e.c, vec3(.56, .42, .275), .85) * 1.25; Surf p = tile(1, uv * .5); float tint = vn(vP.xz * .13 + 4.); p.c = tone(p.c, mix(vec3(.70, .62, .485), vec3(.60, .435, .285), smoothstep(.56, .66, tint)), .93); p.c = mix(p.c, vec3(.70, .625, .50), smoothstep(.42, .34, tint) * .6); p.n = p.n * .7 + vec2(vn(uv * vec2(9., 70.)) - .5, vn(uv * vec2(70., 11.)) - .5) * .28; p.c *= .93 + .12 * vn(uv * vec2(3., 22.)); p.c *= .84 + .3 * vn(vP.xz * .09 + 40.); float w = fbm(uv * .7 + 11.) + (fbm(uv * 5.) - .45) * .35; w += smoothstep(.0, .28, hag) * .14 + .15; float run = fbm(vec2(uv.x * 4., uv.y * .3)); p.c *= mix(vec3(1.), vec3(.80, .75, .67), smoothstep(.46, .66, run) * .8); float crack = abs(fbm(uv * 1.7 + 3.) - .47); p.c *= mix(.86, 1., smoothstep(.0, .0025 + fwidth(uv.y) * .5, crack)); s = mixS(e, p, smoothstep(.33, .37, w + (vn(uv * 17.) - .5) * .05)); Surf st = tex(2, uv * .6); st.c = tone(st.c, vec3(.42, .34, .25), .5); s = mixS(st, s, smoothstep(.02, .10, hag + (vn(uv * 3.) - .5) * .09)); s.c *= mix(vec3(.70, .64, .56), vec3(1.), smoothstep(0., .10, hag)); s.c *= 1.08;`,
	// Rooms: gypsum plaster, handled and smoked.
	1: `s = tile(1, uv * .42); s.c = mix(tone(s.c, vec3(.55, .48, .37), .85), vec3(.62, .55, .44), .6); s.n *= .6; s.c *= mix(vec3(.66, .58, .49), vec3(1.), smoothstep(-.02, .16, hag + (fbm(uv * 2.) - .45) * .12)); s.c *= .93 + .14 * fbm(uv * 1.3); float dd = dado(uv.x, hag * 5., 3.1) * smoothstep(.24, .42, fbm(uv * 2.3 + 5.) + .12); s.c = mix(s.c, vec3(.315, .070, .034) * (.75 + .5 * vn(uv * 14.)), dd * .74);`,
	// Lime mortar floors.
	2: `s = tile(6, uv * .45); s.c = tone(s.c, vec3(.47, .385, .285), .94) * (.72 + .5 * fbm(uv * 1.1)); s.n += (tex(1, uv * .7).n) * .5; s.r = .5 + .3 * vn(uv * 3.); s.c = mix(s.c, vec3(.56, .47, .355), smoothstep(.52, .7, fbm(uv * .7 + 21.)) * .55); s.c = mix(s.c, vec3(.48, .37, .20), smoothstep(.80, .86, vn(uv * vec2(60., 8.) + 30. * vn(uv))) * .35);`,
	3: `s = tile(5, uv * .5); s.c = tone(s.c, vec3(.40, .305, .21), .6) * .95; Surf g = tile(4, uv * .55); g.c = tone(g.c, vec3(.42, .335, .235), .88); s = mixS(s, g, smoothstep(.42, .62, fbm(uv * .8 + 3.))); float near = smoothstep(26., 9., length(cameraPosition - vP)); if (near > 0. && lie) { vec4 k = stones(uv * 6.5 + (vn(uv * 3.) - .5) * .4); float out_ = smoothstep(.05, .17, k.z) * smoothstep(.30, .44, fbm(uv * .55 + 1.) + .10 * k.w) * near; vec3 kc = mix(vec3(.30, .255, .20), vec3(.50, .435, .345), k.w) * (.78 + .3 * vn(uv * 40.)); s.c = mix(s.c * mix(1., .72, near * smoothstep(.12, .0, k.z) * smoothstep(.30, .44, fbm(uv * .55 + 1.))), kc, out_ * .9); s.n = mix(s.n, k.xy * 1.5 + s.n * .25, out_ * .8); s.r = mix(s.r, .58 + .2 * k.w, out_); s.c = mix(s.c, vec3(.50, .40, .22), smoothstep(.74, .8, vn(uv * vec2(46., 7.) + 40. * vn(uv * .7))) * .45); }`,
	4: `s = tile(2, uv * .5); s.c = tone(s.c, vec3(.44, .36, .27), .5);`,
	5: `vec2 q = vAux.x > .9 && abs(vWN.y) < .7 ? uv.yx : abs(vWN.y) > .7 ? vP.xz : uv; float id = vn(vP.xz * 2.3); s = tex(8, q * vec2(1.1, .55) + floor(id * 7.) * .31); s.c = tone(s.c, vec3(.36, .24, .14), .85) * (.75 + .5 * id); s.r = .8; totalEmissiveRadiance += s.c * (uBounce[0] + uBounce[1] + uBounce[2]) * .04;` /* roofs seen from below would be pure black */,
	6: `s = tile(7, uv * .8); vec2 dn = wn.xz / max(length(wn.xz), 1e-3), ru = vec2(dot(vP.xz, vec2(-dn.y, dn.x)) / .21, dot(vP.xz, dn) / .34); float each = h21(floor(ru) + 3.), clearly = smoothstep(.55, .16, fwidth(ru.x)) * step(.1, length(wn.xz)), wave = cos(ru.x * 6.28318); s.c = tone(s.c, mix(vec3(.40, .235, .14), vec3(.47, .33, .215), vn(vP.xz * .12)), .85) * (.62 + .3 * fbm(vP.xz * 1.3)); s.n *= .3; s.c = mix(s.c, vec3(.30, .27, .19), smoothstep(.5, .72, fbm(vP.xz * .9 + 5.)) * .45); s.c *= mix(1., (.52 + .30 * wave + .5 * each) * mix(.62, 1., smoothstep(.0, .14, fract(ru.y))) * 1.15, clearly); s.n += vec2(-dn.y, -dn.x) * sin(ru.x * 6.28318) * .9 * clearly;`,
	7: `s = tile(3, uv * .4); s.c = tone(s.c, vec3(.42, .35, .28), .5);`,
	8: `s = tile(1, uv * .9); s.c = mix(vec3(.62, .575, .49), s.c, .3); s.n *= .45; s.r = .8; s.c *= .9 + .2 * fbm(uv * 6.);`,
	9: `s.c = vec3(.012, .009, .007); s.n = vec2(0.); s.r = 1.;`,
	// Rammed earth: the courses of the formwork and the holes of its cross-pieces.
	10: `s = tile(0, uv * .5); s.c = tone(s.c, vec3(.58, .43, .275), .75) * (.85 + .3 * fbm(uv * vec2(.5, 1.6))); float cy = fract(vP.y / .86), cl = smoothstep(.0, .035, cy) * smoothstep(1., .975, cy); s.c *= mix(.68, 1., cl); vec2 hq = vec2(fract(uv.x / 1.25 + floor(vP.y / .86) * .5) - .5, cy - .12) * vec2(1.25, .86); float hole = smoothstep(.034, .022, length(max(abs(hq) - .012, 0.))); hole *= step(.55, h21(floor(vec2(uv.x / 1.25 + floor(vP.y / .86) * .5, vP.y / .86)))); s.c *= 1. - .8 * hole; float lift = h21(vec2(floor(vP.y / .86), 4.)); s.c *= .88 + .24 * lift; float worn = smoothstep(.50, .62, fbm(uv * .55 + 7.) + .10 * vn(uv * 6.)); Surf in_ = tile(4, uv * .7); in_.c = tone(in_.c, vec3(.45, .34, .225), .7); s = mixS(s, in_, worn * .75); s.c = mix(s.c, vec3(.60, .52, .40) * (.8 + .3 * vn(uv * 3.)), smoothstep(.55, .66, fbm(uv * .4 + 19.)) * .55); s.c *= mix(1., .74, smoothstep(.48, .7, fbm(vec2(uv.x * 2.6, uv.y * .22)))); s.c *= mix(.7, 1., smoothstep(0., .14, hag));`,
	// Patios: the best plaster, washed by rain.
	11: `s = tile(1, uv * .45); s.c = mix(tone(s.c, vec3(.55, .475, .365), .85), vec3(.63, .56, .455), .5); float run = fbm(vec2(uv.x * 5., uv.y * .35)); s.c *= mix(1., .80, smoothstep(.45, .7, run)); s.c *= mix(vec3(.62, .54, .45), vec3(1.), smoothstep(-.02, .15, hag + (vn(uv * 4.) - .5) * .08)); s.n *= .75; float dd = dado(uv.x, hag * 5., 2.7) * smoothstep(.27, .45, fbm(uv * 2.1 + 9.) + .10); s.c = mix(s.c, vec3(.33, .078, .038) * (.75 + .5 * vn(uv * 13.)), dd * .72);`,
	12: `s = tile(0, uv); s.c = vec3(.1, .16, .05);`,
	// The hill: aux holds trodden ground, orchard, water and steepness.
	20: `vec2 g = vP.xz; vec3 aw = pow(abs(wn), vec3(5.)); aw /= aw.x + aw.y + aw.z;
		Surf a = tile(4, g * .3); a.c = tone(a.c, vec3(.275, .215, .148), .85); a.c *= .8 + .45 * fbm(g * .06); Surf d = tile(5, g * .36); d.c = tone(d.c, vec3(.33, .25, .165), .85); s = mixS(a, d, clamp(vAux.x * 1.2 * (.5 + vn(g * .7)), 0., 1.));
		if (vAux.x > .5 && length(cameraPosition - vP) < 24.) { vec4 k = stones(g * 6.5); float on = smoothstep(.55, .85, vAux.x) * smoothstep(.40, .54, fbm(g * .5 + 2.)) * smoothstep(.05, .17, k.z) * smoothstep(24., 10., length(cameraPosition - vP)); s.c = mix(s.c, mix(vec3(.30, .255, .20), vec3(.50, .435, .345), k.w) * (.78 + .3 * vn(g * 40.)), on * .85); s.n = mix(s.n, k.xy * 1.4, on * .7); }
		float dist = length(cameraPosition - vP), far = smoothstep(160., 620., dist); s.c = mix(s.c, vec3(.19, .155, .10) * (.8 + .4 * fbm(g * .021)), far); s.n *= 1. - far; float scrub = mix(smoothstep(.46, .62, fbm(g * .22) + .12 * vn(g * 1.7)), smoothstep(.38, .62, fbm(g * .017)), far) * (1. - vAux.x); s.c = mix(s.c, vec3(.13, .135, .062), scrub * smoothstep(30., 160., dist) * .72);
		// Far scrub, bush by bush: each has its own size, a lit top and a shadow beside it. Beyond what a pixel can hold it blends into its average.
		float wild = smoothstep(70., 190., dist) * (1. - vAux.x), thick = smoothstep(.30, .62, fbm(g * .031 + 2.));
		if (wild > 0.) { vec4 k = stones(g * .42), k2 = stones(g * .42 + vec2(.30, -.22)); float px = fwidth(g.x) + fwidth(g.y), big = .16 + .30 * fract(k.w * 7.), on = step(1. - thick * .95, k.w), e = .06 + px * .3, sharp = smoothstep(2.6, .7, px);
			float leaf = smoothstep(big + e, big - e, length(k.xy)) * on, under = smoothstep(big + .2, big - .1, length(k2.xy)) * step(1. - thick * .95, k2.w); vec3 green = mix(vec3(.085, .092, .040), vec3(.20, .165, .080), fract(k.w * 23.)) * (.75 + .6 * dot(k.xy, vec2(-.6, .5)));
			s.c = mix(s.c, mix(mix(s.c, s.c * .55, under * .7), green, leaf), wild * sharp); s.c = mix(s.c, vec3(.135, .125, .066), thick * .42 * wild * (1. - sharp)); }
		// Gullies cut by the rain, and pale crusts between them.
		float rill = fbm(vec2(dot(g, vec2(.8, .6)) * .05, dot(g, vec2(-.6, .8)) * .017) + fbm(g * .02) * 1.4); s.c *= mix(1., .70 + .62 * smoothstep(.28, .60, rill), .75 * (1. - vAux.x)); s.c = mix(s.c, vec3(.42, .36, .27), smoothstep(.55, .72, fbm(g * .11 + 30.)) * .30 * (1. - vAux.x));
		s.c *= mix(1., .72 + .55 * fbm(g * .034 + 9.), far);
		if (vAux.w > .004) { Surf r1 = tile(3, vP.zy * .33), r2 = tile(3, vP.xy * .33); Surf r = mixS(r2, r1, aw.x / max(aw.x + aw.z, 1e-3)); r.c = tone(r.c, vec3(.35, .285, .215), .75) * (.66 + .62 * vn(vec2(vP.y * .55 + fbm(g * .03) * 5., fbm(g * .05) * 3.))) * (.8 + .4 * fbm(vec2(dot(g, vec2(.7)) * .22, vP.y * .05))); r.c = mix(r.c, vec3(.26, .215, .16) * (.75 + .5 * fbm(vP.xy * .03 + vP.zz * .02)), far); r.n *= 1. - far; s = mixS(s, r, clamp(vAux.w * 2.4 + (vn(g * .4) - .5) * .8 * (1. - far), 0., 1.) * smoothstep(.004, .03, vAux.w)); }
		if (vAux.y > .01) { vec2 pq = g / vec2(46., 34.) + vn(g * .008) * 2.2, pl = floor(pq), pf = min(fract(pq), 1. - fract(pq)); float id = h21(pl), row = .5 + .5 * sin(dot(g, vec2(cos(id * 3.), sin(id * 3.))) * 1.6); vec3 gc = mix(vec3(.065, .115, .022), vec3(.15, .165, .04), h21(pl + 3.)); gc = mix(gc, vec3(.23, .175, .07), step(.72, id)); gc *= .72 + .5 * row * smoothstep(900., 120., dist) + .3 * vn(g * .15) * (1. - far); gc *= .82 + .36 * h21(pl + 9.); gc = mix(vec3(.055, .085, .025), gc, smoothstep(.02, .075, min(pf.x, pf.y * .8) + (vn(g * .3) - .5) * .05)); s.c = mix(s.c, gc, smoothstep(.05, .5, vAux.y)); }
		if (vAux.z > .01) { s.c = mix(s.c, vec3(.045, .075, .06), vAux.z); s.r = mix(s.r, .12, vAux.z); s.n *= 1. - vAux.z * .8; }
		// Ravines and spurs that the terrain is too coarse to hold.
		float carve = smoothstep(45., 160., dist) * (1. - smoothstep(.02, .3, vAux.y)) * (1. - vAux.x) * (1. - uHoy);
		if (carve > .01) { vec2 o = vec2(2.5, 0.); float h0 = heave(uv), hx = heave(uv + o) - h0, hy = heave(uv + o.yx) - h0; s.n -= vec2(hx, hy) * 5.2 * carve; s.c *= mix(1., .62 + .72 * smoothstep(.55, 1.15, h0), carve * .8); }
		// Today's valley, as a wave that runs out from the castle.
		if (uHoy > 0.) { float w = smoothstep(uHoy * 4600., uHoy * 4600. - 260., distance(g, vec2(-236., -84.))) * smoothstep(330., 420., length(g)); vec2 h = (g - vec2(-1889.5, -3476.4)) / 4000.; w *= step(0., h.x) * step(h.x, 1.) * step(0., h.y) * step(h.y, 1.); vec3 f = textureLod(tHoy, vec2(h.x, 1. - h.y), 0.).rgb; s.c = mix(s.c, f * .8, w); s.n *= 1. - w; }`,
}

// Up close, a finer copy of one of the photographs adds the grain that the large one has lost.
const GRAIN = { 0: 0, 1: 1, 2: 1, 3: 4, 4: 2, 5: 8, 6: 0, 7: 3, 8: 1, 10: 0, 11: 1, 20: 4 }
const grain = (l) => l === undefined ? '' : `{ float dl = smoothstep(9., 1., length(cameraPosition - vP)); if (dl > 0.) { vec3 fine = vec3(uv.yx * 3.7 + .21, ${l}.); s.c *= mix(vec3(1.), clamp(texture(tC, fine).rgb / max(textureLod(tC, fine, 9.).rgb, .02), .4, 1.9), dl * .5); s.n += (texture(tN, fine).yx * 2. - 1.) * dl * .5; } }`

// Relief: near the eye, the line of sight is followed down into the height of the photograph. [layer, scale, depth in metres]
export const relief = { on: true }
const DEPTH = { 0: [1, 0.5, 0.016], 1: [1, 0.42, 0.007], 3: [5, 0.5, 0.02], 4: [2, 0.5, 0.045], 7: [3, 0.4, 0.05], 10: [0, 0.5, 0.02], 11: [1, 0.45, 0.007], 20: [4, 0.3, 0.035] }
const sunk = (d) => !d || !relief.on ? '' : `{ vec3 V = cameraPosition - vP; float far = length(V), deep = ${d[2].toFixed(3)} * smoothstep(8., 2.5, far); if (deep > .0004) { V /= far; vec2 k = uv * ${d[1].toFixed(2)}; float lod = max(0., log2(far * ${(d[1] * 1.3).toFixed(3)})); vec2 dq = -vec2(dot(V, T), dot(V, B)) / max(abs(dot(V, wn)), .32) * deep * ${d[1].toFixed(2)} / 9.; float at = 1., was = 1., now = 1.;
			for (int i = 0; i < 9; i++) { now = high(${d[0]}, k, lod); if (now >= at) break; was = now; k += dq; at -= 1. / 9.; }
			float over = now - at, under = at + 1. / 9. - was; k -= dq * clamp(over / max(over + under, 1e-3), 0., 1.); vec2 moved = k / ${d[1].toFixed(2)} - uv; uv += moved; vP += T * moved.x + B * moved.y; } }`

export function patch(mat, code, { vertex = '', bake = 'vBake * vBake', lamp = 'vAux.y * vAux.y * 2.', fine, depth } = {}) {
	mat.onBeforeCompile = (sh) => {
		Object.assign(sh.uniforms, U)
		sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 li, aux; varying vec4 vBake, vAux; varying vec3 vP0, vWN;')
			.replace('#include <begin_vertex>', `#include <begin_vertex>\nvBake = li; vAux = aux; ${vertex}`)
			.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvec4 wpq = vec4(transformed, 1.);\n#ifdef USE_INSTANCING\nwpq = instanceMatrix * wpq;\n#endif\nvP0 = (modelMatrix * wpq).xyz; vWN = inverseTransformDirection(transformedNormal, viewMatrix);')
		sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + LIB)
			.replace('#include <map_fragment>', `
				vP = vP0; vec3 wn = normalize(vWN); bool lie = abs(wn.y) > .45; vec3 T = lie ? vec3(1., 0., 0.) : normalize(vec3(-wn.z, 0., wn.x)), B = lie ? vec3(0., 0., -1.) : cross(wn, T);
				if (!lie && B.y < 0.) B = -B;
				vec2 uv = lie ? vec2(vP.x, -vP.z) : vec2(dot(vP, T), vP.y); float hag = vAux.x; vec4 bake = ${bake}; float lampB = ${lamp}; ${sunk(depth)} Surf s; s.h = .5; ${code} ${grain(fine)} s.c *= mix(1., .66 + .68 * s.h, .8 * smoothstep(60., 12., length(cameraPosition - vP))); diffuseColor.rgb = s.c;`)
			.replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(s.r, .05, 1.);')
			.replace('#include <normal_fragment_maps>', 'normal = normalize(mat3(viewMatrix) * normalize(wn + (T * s.n.x + B * s.n.y) * .85) ); if (!gl_FrontFacing) normal = -normal;')
			.replace('#include <lights_fragment_maps>', BAKED_LIGHT)
	}
	mat.customProgramCacheKey = () => code + vertex + bake + lamp + fine + (relief.on ? depth ?? '' : '')
	return mat
}

export async function loadTextures(onStep, colour = 1024, relief = 1024, sharp = 8) {
	const n = 10
	const make = async (letter, srgb, size) => {
		const canvas = new OffscreenCanvas(size, size), ctx = canvas.getContext('2d', { willReadFrequently: true })
		const data = new Uint8Array(size * size * 4 * n)
		for (let i = 0; i < n; i++) {
			const bmp = await createImageBitmap(await (await fetch(`tex/${letter}${i}.webp`)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
			ctx.setTransform(1, 0, 0, -1, 0, size); ctx.drawImage(bmp, 0, 0, size, size)
			data.set(ctx.getImageData(0, 0, size, size).data, i * size * size * 4); onStep?.()
		}
		const t = new THREE.DataArrayTexture(data, size, size, n)
		t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter
		t.generateMipmaps = true; t.anisotropy = sharp; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true
		return t
	}
	U.tC.value = await make('c', true, colour)
	U.tN.value = await make('n', false, relief)
}

export function createWorld(scene, { info, view }) {
	const group = new THREE.Group(), mats = {}, close = [] // what only shows from nearby, and how near
	const material = (m) => (mats[m] ??= patch(new THREE.MeshStandardMaterial({ side: m === STUCCO || m === WOOD ? THREE.DoubleSide : THREE.FrontSide, shadowSide: THREE.DoubleSide }), BODY[m], { fine: GRAIN[m], depth: DEPTH[m], ...(m === 20 ? { lamp: '0.' } : {}) }))
	const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthFunc: THREE.NeverDepth, side: THREE.DoubleSide })
	for (const p of info.parts) {
		const g = new THREE.BufferGeometry(), wide = p.n > 65535
		const q = view(Uint16Array, p.pos, p.n * 4), at = new Float32Array(p.n * 3)
		for (let i = 0; i < p.n; i++) for (let c = 0; c < 3; c++) at[i * 3 + c] = p.lo[c] + q[i * 4 + c] / 65535 * p.s[c]
		g.setAttribute('position', new THREE.BufferAttribute(at, 3))
		g.setIndex(new THREE.BufferAttribute(view(wide ? Uint32Array : Uint16Array, p.idx, p.i), 1))
		if (p.m === CASTER) { const mesh = new THREE.Mesh(g, unseen); mesh.castShadow = true; mesh.matrixAutoUpdate = false; group.add(mesh); continue }
		g.setAttribute('normal', new THREE.BufferAttribute(view(Int8Array, p.nor, p.n * 4), 4, true))
		g.setAttribute('li', new THREE.BufferAttribute(view(Uint8Array, p.li, p.n * 4), 4, true))
		g.setAttribute('aux', new THREE.BufferAttribute(view(Uint8Array, p.aux, p.n * 4), 4, true))
		const mesh = new THREE.Mesh(g, material(p.m))
		if (p.m === 1) { g.computeBoundingSphere(); close.push([mesh, 45]) }
		mesh.receiveShadow = true; mesh.matrixAutoUpdate = false
		group.add(mesh)
	}
	// Curved roof tiles, in patches of 14 m so that the ones out of sight cost nothing.
	const t = view(Float32Array, info.tiles.at, info.tiles.n * 5), tile = tileGeometry(), one = new THREE.Object3D()
	const clay = patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }), `s = tex(7, vec2(uv.x * .5 + vAux.x * 7., uv.y * .4)); vec3 k = mix(vec3(.41, .205, .115), vec3(.50, .33, .205), vAux.x); s.c = tone(s.c, k, .82) * (.62 + .6 * fract(vAux.x * 17.)); s.c = mix(s.c, vec3(.30, .27, .19), smoothstep(.52, .75, fbm(vP.xz * 1.7)) * .55); s.n *= .25; s.r = .85;`, { bake: 'vec4(.8, .12, .12, .12)', lamp: '0.' })
	const cell = (i) => `${Math.floor(t[i * 5] / 14)},${Math.floor(t[i * 5 + 2] / 14)}`
	for (let i = 0; i < info.tiles.n;) {
		let j = i; const key = cell(i)
		while (j < info.tiles.n && cell(j) === key) j++
		const g = tile.clone(), aux = new Float32Array((j - i) * 4), m = new THREE.InstancedMesh(g, clay, j - i)
		for (let k = i; k < j; k++) {
			one.position.set(t[k * 5], t[k * 5 + 1], t[k * 5 + 2]); one.rotation.set(Math.atan(0.42), t[k * 5 + 3], 0, 'YXZ'); one.updateMatrix()
			m.setMatrixAt(k - i, one.matrix); aux[(k - i) * 4] = t[k * 5 + 4]
		}
		g.setAttribute('aux', new THREE.InstancedBufferAttribute(aux, 4)); g.setAttribute('li', new THREE.InstancedBufferAttribute(new Float32Array((j - i) * 4), 4))
		m.receiveShadow = true; m.castShadow = false; m.computeBoundingSphere(); close.push([m, 75]); group.add(m); i = j
	}
	scene.add(group)
	/** Leaves out the insides of rooms and the loose roof tiles that are too far to make out. */
	const cull = (p) => { for (const [m, far] of close) { const s = m.boundingSphere ?? m.geometry.boundingSphere; m.visible = s.center.distanceTo(p) < far + s.radius } }
	return { cull }
}

function tileGeometry() {
	// Half a tapered cone, 40 cm long, that laps over the next one down the slope.
	const pos = [], nor = [], idx = [], n = 6
	for (const [z, r, y] of [[-0.21, 0.062, 0.006], [0.21, 0.088, 0.022]]) for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI; pos.push(Math.cos(a) * r, Math.sin(a) * r * 0.92 + y, z); nor.push(Math.cos(a), Math.sin(a), 0) }
	for (let i = 0; i < n; i++) idx.push(i, i + n + 1, i + 1, i + 1, i + n + 1, i + n + 2)
	const g = new THREE.BufferGeometry()
	g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx)
	return g
}
