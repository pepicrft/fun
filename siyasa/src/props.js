import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { patch } from './world.js'
import { rng } from './load.js'
import { U } from './light.js'
import { HEAVY, LOOSE } from './loose.js'

const V = (x, y) => new THREE.Vector2(x, y)
const lathe = (pts, n = 28) => new THREE.LatheGeometry(pts.map((p) => V(...p)), n)
const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)
const rod = (r, a, b, n = 7) => { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), g = new THREE.CylinderGeometry(r, r * 1.05, d.length(), n); return g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2) }
const merge = (list) => mergeGeometries(list.map((g) => { const c = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(c.attributes)) if (k !== 'position' && k !== 'normal') c.deleteAttribute(k); return c }))

// aux: x = height for dirt (unused here), y = lamp light, z = shade of the piece, w = variant.
const LOOKS = {
	barro: `s = tile(0, uv * 1.6); s.c = mix(vec3(.42, .235, .135), vec3(.52, .39, .27), vAux.z) * (.86 + .1 * vn(uv * vec2(3., 30.)) + .16 * fbm(uv * 5.)); s.n *= .35; s.r = .8; if (vAux.w > .5) { float y = vP.y * 26.; s.c = mix(s.c, vec3(.13, .075, .05), mix(smoothstep(.76, .84, fract(y)) * smoothstep(1., .96, fract(y)), .2, smoothstep(.15, .6, fwidth(y))) * smoothstep(.3, .4, vn(vec2(uv.x * 3., floor(y))))); }`,
	olla: `s = tile(0, uv * 1.6); s.c = mix(vec3(.16, .075, .04), vec3(.05, .038, .03), smoothstep(.35, .65, vn(uv * 6.))); s.n *= .3; s.r = .42;`,
	vidriado: `s.c = mix(vec3(.10, .22, .09), vec3(.42, .24, .055), step(.5, vAux.z)) * (.75 + .4 * vn(uv * 30.)); s.n = vec2(0.); s.r = .2; float m = vn(uv * vec2(38., 38.)); s.c = mix(s.c, vec3(.08, .05, .03), smoothstep(.72, .78, m) * .7);`,
	esparto: `s = tile(0, uv); float a = sin(uv.x * 190.), b = sin(uv.y * 190.); s.c = mix(vec3(.40, .315, .165), vec3(.56, .465, .27), .5 + .5 * a * b) * (.72 + .5 * vn(uv * 9.)); s.n = vec2(cos(uv.x * 190.) * b, cos(uv.y * 190.) * a) * .5; s.r = .95;`,
	estera: `vec2 q = vL.xz; float a = sin(q.x * 210.), b = sin(q.y * 105. + 3.14 * floor(q.x * 33.)); s.c = mix(vec3(.36, .28, .15), vec3(.55, .455, .27), .5 + .5 * a * b); float z = abs(fract(q.y * 2.4 + abs(fract(q.x * 3.) - .5) * .5) - .5); s.c = mix(s.c, vec3(.22, .07, .045), smoothstep(.40, .44, z) * .8); s.n = vec2(a, b) * .25; s.r = .95;`,
	alfombra: `vec2 q = vL.xz; vec3 base = mix(vec3(.34, .055, .035), vec3(.05, .085, .16), step(.5, vAux.z)); float e = max(abs(q.x) / .62, abs(q.y) / 1.05); vec2 d = abs(fract(q * vec2(4.2, 4.2)) - .5); float r = d.x + d.y; s.c = mix(base, vec3(.60, .44, .20), smoothstep(.36, .33, r) * smoothstep(.18, .21, r)); s.c = mix(s.c, vec3(.50, .40, .26), smoothstep(.11, .09, r)); s.c = mix(s.c, vec3(.62, .52, .36), smoothstep(.80, .81, e) * smoothstep(.86, .85, e)); s.c = mix(s.c, base * .7, step(.93, e)); s.c *= .75 + .3 * vn(q * 90.) + .15 * vn(q * 9.); s.n = vec2(vn(q * 260.) - .5, vn(q * 230. + 9.) - .5) * .9; s.r = 1.;`,
	tela: `vec3 k = vAux.z < .33 ? vec3(.46, .10, .05) : vAux.z < .66 ? vec3(.52, .38, .13) : vec3(.10, .16, .22); s.c = k * (.75 + .4 * vn(uv * 11.)); float st = step(.8, fract(uv.x * 9.)); s.c = mix(s.c, vec3(.6, .52, .38), st * .6); s.n = vec2(vn(uv * 210.) - .5, vn(uv * 190.) - .5) * .8; s.r = 1.;`,
	saco: `s.c = vec3(.45, .37, .25) * (.75 + .4 * vn(uv * 9.)); s.n = vec2(sin(uv.x * 420.), sin(uv.y * 420.)) * .3; s.r = 1.;`,
	madera: `s = tex(8, uv.yx * vec2(1.2, .7) + vAux.z); s.c = tone(s.c, vec3(.27, .165, .09), .8); s.r = .75;`,
	piedra: `s = tile(3, uv * 1.5); s.c = tone(s.c, vec3(.40, .36, .31), .8); s.n *= .5;`,
	pan: `s.c = mix(vec3(.55, .34, .14), vec3(.30, .15, .05), smoothstep(.45, .8, vn(uv * 24.))); s.n = vec2(vn(uv * 60.) - .5, vn(uv * 55.) - .5); s.r = .9;`,
	fruta: `s.c = (vAux.z < .4 ? vec3(.62, .25, .02) : vAux.z < .7 ? vec3(.30, .03, .035) : vec3(.10, .035, .07)) * (.8 + .3 * vn(uv * 40.)); s.n = vec2(vn(uv * 300.) - .5) * .3; s.r = .45;`,
	paja: `s.c = mix(vec3(.30, .21, .075), vec3(.62, .48, .21), vn(uv * vec2(130., 12.))) * (.6 + .6 * vn(uv * 7.)); s.n = vec2(vn(uv * vec2(140., 10.)) - .5, 0.) * 1.6; s.r = 1.;`,
	brasa: `s.c = vec3(.02); s.r = 1.; float h = smoothstep(.45, .8, vn(vP.xz * 24. + uTime * .15)) ; totalEmissiveRadiance += vec3(1., .22, .03) * h * 5.;`,
	telar: `vec2 q = vL.xy; float w = step(fract(q.x * 95.), .3); if (q.y > .98 && w < .5 && abs(q.x) < .52) discard; s.c = q.y > .98 ? vec3(.62, .56, .45) : mix(vec3(.38, .06, .04), vec3(.62, .50, .30), step(.62, fract(q.y * 8.)) * step(.4, fract(q.x * 12. + floor(q.y * 16.) * .5))); s.c *= .8 + .3 * vn(q * 160.); s.n = vec2(0.); s.r = 1.;`,
	yeso: `s = tile(1, uv * .7); s.c = mix(tone(s.c, vec3(.53, .45, .335), .9), vec3(.60, .53, .42), .35) * mix(.72, 1., smoothstep(0., .25, vL.y)); s.n *= .6;`,
	almagra: `s = tile(1, uv * .8); s.c = mix(vec3(.36, .095, .045), vec3(.62, .55, .44), smoothstep(.50, .62, fbm(uv * 11.) + .06) * .55) * (.8 + .3 * vn(uv * 9.)); s.n *= .5;`,
	lona: `if (length(cameraPosition - vP) < .8) discard; vec3 k = vAux.z < .33 ? vec3(.44, .12, .06) : vAux.z < .66 ? vec3(.50, .37, .14) : vec3(.12, .17, .22); float st = smoothstep(.46, .5, abs(fract(vL.x * 2.1) - .5) * 2.); s.c = mix(vec3(.60, .53, .41), k, st) * (.75 + .3 * vn(vL.xz * 5.) + .1 * vn(vL.xz * 90.)); s.n = vec2(sin(vL.x * 700.), sin(vL.z * 700.)) * .15; s.r = 1.; totalEmissiveRadiance += s.c * bake.x * .10;`,
	ropa: `if (length(cameraPosition - vP) < 1.15) discard; float pc = fract(vAux.z * 3.7 + (vAux.w > .5 ? 0. : floor(vL.x * 1.35 + 5.) * .37)); vec3 k = pc < .3 ? vec3(.58, .51, .39) : pc < .55 ? vec3(.40, .11, .06) : pc < .8 ? vec3(.13, .20, .27) : vec3(.48, .35, .13); s.c = k * (.72 + .35 * vn(vL.xy * vec2(24., 3.))); s.n = vec2(vn(vL.xy * vec2(40., 4.)) - .5, 0.) * 1.4; s.r = 1.;`,
	telas: `float id = floor(vL.y * 17. + .01) + floor(vL.x * 2.2) * 5.; vec3 k = .5 + .5 * cos(vec3(0., .9, 1.7) + id * 2.4 + vAux.z * 6.); s.c = mix(vec3(.55, .48, .37), vec3(.5, .2, .12) * k + vec3(.05, .06, .10), .72) * (.7 + .4 * vn(uv * 60.)); s.n = vec2(vn(uv * 200.) - .5) * .6; s.r = 1.;`,
	ajo: `s.c = mix(vec3(.66, .60, .50), vec3(.42, .24, .26), smoothstep(.45, .8, vn(vL.xy * vec2(90., 20.)))) * (.8 + .3 * vn(uv * 40.)); s.n = vec2(0.); s.r = .6;`,
	higo: `s.c = mix(vec3(.13, .075, .06), vec3(.26, .17, .10), vn(uv * 50.)); s.n = vec2(vn(uv * 90.) - .5); s.r = .7;`,
	especia: `s.c = (vAux.z < .25 ? vec3(.55, .30, .03) : vAux.z < .5 ? vec3(.36, .09, .035) : vAux.z < .75 ? vec3(.33, .25, .12) : vec3(.60, .50, .32)) * (.8 + .4 * vn(uv * 160.)); s.n = vec2(vn(uv * 300.) - .5) * .8; s.r = 1.;`,
	hierro: `s.c = mix(vec3(.05, .045, .042), vec3(.17, .08, .04), vn(uv * 30.)); s.n = vec2(vn(uv * 60.) - .5); s.r = .5;`,
	cuero: `s = tile(0, uv * 2.); s.c = mix(vec3(.20, .10, .05), vec3(.34, .19, .10), vn(uv * 7.)); float ro = length(vL.xy * vec2(1., .72)); s.c = mix(s.c, vec3(.45, .12, .06), smoothstep(.012, .004, abs(ro - .2))); s.n *= .4; s.r = .6;`,
	hoja: `s = tile(0, uv); s.c = mix(vec3(.05, .10, .02), vec3(.13, .19, .05), vAux.z); s.r = .6;`,
}

const basket = (r, h) => merge([lathe([[0.01, 0], [r * 0.8, 0], [r * 0.95, h * 0.4], [r, h * 0.96], [r * 1.05, h], [r * 0.97, h], [r * 0.9, h * 0.5], [r * 0.75, 0.03], [0.01, 0.03]], 24), new THREE.TorusGeometry(r * 0.9, 0.012, 6, 16, Math.PI).translate(0, h * 0.98, 0)])
const pile = (n, r, R, y, seed) => { const q = rng(seed), out = []; for (let i = 0; i < n; i++) { const a = q() * 6.28, d = Math.sqrt(q()) * R; out.push(new THREE.IcosahedronGeometry(r * (0.9 + q() * 0.2), 2).translate(Math.cos(a) * d, y + (1 - d / R) * r * 1.6 + q() * r * 0.6, Math.sin(a) * d)) } return merge(out) }
const sack = () => { const g = new THREE.SphereGeometry(0.24, 20, 14); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i) / 0.24, k = y > 0.75 ? 0.35 + (1 - y) * 1.2 : 1 - 0.1 * y; p.setXYZ(i, p.getX(i) * k * (1 + 0.05 * Math.sin(i)), Math.max(-0.16, p.getY(i)) * 1.45 + 0.23, p.getZ(i) * k) } g.computeVertexNormals(); return merge([g]) }
const cushion = () => { const g = new THREE.BoxGeometry(0.62, 0.17, 0.4, 14, 4, 10), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i) / 0.31, z = p.getZ(i) / 0.2; p.setY(i, p.getY(i) * (1 - 0.72 * Math.max(x ** 4, z ** 4)) + 0.085) } g.computeVertexNormals(); return merge([g]) }
const heap = () => { const g = new THREE.SphereGeometry(0.7, 26, 12, 0, 6.29, 0, 1.57), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const n = 1 + 0.12 * Math.sin(p.getX(i) * 13 + p.getZ(i) * 9); p.setXYZ(i, p.getX(i) * n, p.getY(i) * 0.5 * n, p.getZ(i) * n) } g.computeVertexNormals(); return merge([g]) }

const cloth = (w, d, sag, nx = 18, nz = 10) => { const g = new THREE.PlaneGeometry(w, d, nx, nz).rotateX(-Math.PI / 2), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const u = p.getX(i) / w * 2, v = p.getZ(i) / d * 2; p.setY(i, -sag * (1 - u * u) * (0.75 + 0.25 * v) + 0.03 * Math.sin(u * 9 + v * 3)) } g.computeVertexNormals(); return merge([g]) }
const hanging = (w, h, folds, open = 0) => { const g = new THREE.PlaneGeometry(w, h, folds * 6, 8).translate(0, -h / 2, 0), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const u = p.getX(i) / w + 0.5, v = -p.getY(i) / h, k = 1 - open * Math.sin(Math.min(1, v * 1.5) * Math.PI / 2); p.setXYZ(i, (u * k - 0.5) * w, p.getY(i), Math.sin(u * folds * 6.28) * 0.035 * (0.4 + v) + 0.02 * Math.sin(v * 7)) } g.computeVertexNormals(); return merge([g]) }
const onLine = () => { const out = [], q = rng(8); for (let i = 0; i < 4; i++) { const w = 0.42 + q() * 0.16, h = 0.7 + q() * 0.55, x = -1.1 + i * 0.74, g = hanging(w, h, 3); g.translate(x, -0.02 - 0.11 * (1 - (x / 1.5) ** 2), 0); out.push(g); if (i % 2) out.push(hanging(0.2, 0.36, 1).rotateZ(0.5).translate(x - w / 2, -0.12, 0), hanging(0.2, 0.36, 1).rotateZ(-0.5).translate(x + w / 2, -0.12, 0)) } return merge(out) }
const rope = (l, sag, r = 0.007) => merge(Array.from({ length: 10 }, (_, i) => { const y = (t) => -sag * (1 - (t * 2 - 1) ** 2); return rod(r, [(i / 10 - 0.5) * l, y(i / 10), 0], [((i + 1) / 10 - 0.5) * l, y((i + 1) / 10), 0], 4) }))
const braid = (r, n, l) => { const q = rng(n), out = [rod(0.012, [0, 0, 0], [0, -l, 0], 5)]; for (let i = 0; i < n; i++) { const a = i * 2.4, y = -0.12 - (i / n) * (l - 0.12); out.push(new THREE.SphereGeometry(r * (0.85 + q() * 0.3), 9, 7).scale(1, 1.15, 1).translate(Math.cos(a) * r * 0.9, y, Math.abs(Math.sin(a)) * r * 0.9 + r * 0.4)) } return merge(out) }

const KINDS = {
	marco: ['almagra', () => merge([box(0.16, 2.12, 0.03, -0.56, 1.06, 0), box(0.16, 2.12, 0.03, 0.56, 1.06, 0), box(1.28, 0.17, 0.03, 0, 2.2, 0)])],
	cortina: ['ropa', () => hanging(0.94, 1.86, 6, 0.62)],
	toldo: ['lona', () => cloth(1, 2.5, 0.16)], tirantes: ['esparto', () => merge([rod(0.012, [-0.5, 0, -1.25], [0.5, 0, -1.25], 5), rod(0.012, [-0.5, 0, 1.25], [0.5, 0, 1.25], 5)])],
	colada: ['ropa', onLine], cuerda: ['esparto', () => rope(3, 0.11)],
	puesto: ['madera', () => merge([...[-0.72, -0.36, 0, 0.36, 0.72].map((x) => box(0.34, 0.035, 0.74, x, 0.74, 0)), ...[[-0.84, 0.32], [0.84, 0.32], [-0.84, -0.32], [0.84, -0.32]].map(([x, z]) => rod(0.032, [x, -0.3, z], [x, 2.02 + (z < 0 ? 0.28 : 0), z])), rod(0.024, [-0.9, 2.02, 0.32], [0.9, 2.02, 0.32]), rod(0.024, [-0.9, 2.3, -0.32], [0.9, 2.3, -0.32]), box(1.7, 0.07, 0.04, 0, 0.68, 0.36)])],
	dosel: ['lona', () => { const g = cloth(1.95, 1.15, 0.05, 12, 8); return merge([g.rotateX(0.27).translate(0, 2.2, 0.06), hanging(1.95, 0.2, 5).translate(0, 2.05, 0.62)]) }],
	estante: ['madera', () => merge([box(1, 0.035, 0.24, 0, 0, 0), box(1, 0.035, 0.24, 0, 0.42, 0), box(0.04, 0.5, 0.2, -0.4, 0.18, 0), box(0.04, 0.5, 0.2, 0.4, 0.18, 0)])],
	poyete: ['yeso', () => { const g = new THREE.BoxGeometry(1.5, 0.42, 0.44, 12, 3, 4).translate(0, 0.21, 0), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + 0.012 * Math.sin(p.getY(i) * 19 + i), p.getY(i) - 0.018 * (Math.abs(p.getX(i)) > 0.7 ? 1 : 0), p.getZ(i) + 0.014 * Math.sin(p.getX(i) * 8)); g.computeVertexNormals(); return merge([g]) }],
	escalera: ['madera', () => merge([rod(0.028, [-0.2, 0, 0], [-0.16, 2.7, 0]), rod(0.028, [0.2, 0, 0], [0.16, 2.7, 0]), ...Array.from({ length: 8 }, (_, i) => rod(0.017, [-0.2, 0.3 + i * 0.3, 0], [0.2, 0.3 + i * 0.3, 0], 5))])],
	leñera: ['madera', () => { const q = rng(4), out = []; for (let r = 0; r < 5; r++) for (let i = 0; i < 9 - r; i++) out.push(rod(0.038 + q() * 0.016, [(i - (8 - r) / 2) * 0.1, 0.05 + r * 0.085, -0.24 - q() * 0.05], [(i - (8 - r) / 2) * 0.1 + q() * 0.03, 0.05 + r * 0.085, 0.24 + q() * 0.05], 6)); return merge(out) }],
	rollo: ['esparto', () => merge([new THREE.CylinderGeometry(0.11, 0.11, 1.25, 14).translate(0, 0.62, 0), new THREE.TorusGeometry(0.112, 0.012, 5, 14).rotateX(Math.PI / 2).translate(0, 0.3, 0), new THREE.TorusGeometry(0.112, 0.012, 5, 14).rotateX(Math.PI / 2).translate(0, 0.95, 0)])],
	soga: ['esparto', () => merge([0, 1, 2].map((i) => new THREE.TorusGeometry(0.17 - i * 0.012, 0.022, 6, 22).rotateX(Math.PI / 2).translate(0, 0.025 + i * 0.04, 0)))],
	lanzas: ['madera', () => merge([box(1.3, 0.07, 0.07, 0, 1.15, 0.05), box(1.3, 0.06, 0.16, 0, 0.12, 0.12), ...[-0.5, -0.27, -0.02, 0.22, 0.48].flatMap((x, i) => [rod(0.014, [x, 0.12, 0.2], [x + 0.02 * i, 2.15 + (i % 2) * 0.08, 0.05], 7), new THREE.ConeGeometry(0.03, 0.2, 5).scale(1, 1, 0.4).translate(x + 0.02 * i, 2.24 + (i % 2) * 0.08, 0.04)])])],
	adarga: ['cuero', () => { const g = new THREE.SphereGeometry(0.36, 26, 12, 0, 6.29, 0, 0.9).rotateX(Math.PI / 2), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setXYZ(i, x * (1 - 0.16 * Math.exp(-((p.getY(i) / 0.12) ** 2))), p.getY(i) * 1.4, p.getZ(i) * 0.7 - 0.13) } g.computeVertexNormals(); return merge([g]) }],
	maceta: ['barro', () => lathe([[0.01, 0], [0.1, 0], [0.14, 0.17], [0.16, 0.19], [0.155, 0.22], [0.13, 0.215], [0.12, 0.18], [0.01, 0.17]], 20)],
	ajos: ['ajo', () => braid(0.032, 20, 0.62)], higos: ['higo', () => braid(0.026, 26, 0.7)],
	especias: ['especia', () => merge([new THREE.ConeGeometry(0.15, 0.13, 18, 3).translate(0, 0.28, 0)])],
	telas: ['telas', () => merge(Array.from({ length: 10 }, (_, i) => box(0.36, 0.05, 0.27 - (i % 3) * 0.015, i > 4 ? 0.22 : -0.22, 0.03 + (i % 5) * 0.059, (i % 2) * 0.01)))],
	hacha: ['madera', () => merge([rod(0.014, [0, 0, 0], [0, 0.62, 0]), box(0.03, 0.12, 0.17, 0, 0.55, 0.06)])], hoz: ['hierro', () => merge([rod(0.014, [0, 0, 0], [0, 0.14, 0]), new THREE.TorusGeometry(0.13, 0.008, 4, 16, 3.6).rotateZ(-0.4).translate(-0.1, 0.24, 0)])],
	piedra: ['piedra', () => { const g = new THREE.IcosahedronGeometry(0.2, 2), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, Math.max(-0.09, Math.min(0.085, p.getY(i)))); g.computeVertexNormals(); return merge([g.translate(0, 0.09, 0)]) }],
	masa: ['pan', () => merge([new THREE.SphereGeometry(0.15, 18, 10).scale(1, 0.4, 0.85).translate(0, 0.075, 0), new THREE.SphereGeometry(0.075, 12, 8).scale(1, 0.6, 1).translate(0.24, 0.06, 0.05)])], tabla: ['madera', () => box(0.7, 0.03, 0.42, 0, 0.016, 0)],
	tinaja: ['barro', () => lathe([[0.01, 0], [0.13, 0], [0.16, 0.04], [0.29, 0.34], [0.32, 0.55], [0.27, 0.78], [0.17, 0.9], [0.165, 0.94], [0.21, 0.99], [0.19, 1.0], [0.14, 0.93], [0.01, 0.8]])],
	cantaro: ['barro', () => merge([lathe([[0.01, 0], [0.075, 0], [0.13, 0.12], [0.13, 0.19], [0.055, 0.3], [0.05, 0.34], [0.062, 0.4], [0.05, 0.4], [0.04, 0.33]]), ...[1, -1].map((s) => new THREE.TorusGeometry(0.06, 0.011, 6, 14, 3.6).rotateZ(s > 0 ? -1.75 : 1.4).translate(s * 0.075, 0.29, 0))])],
	jarrita: ['barro', () => merge([lathe([[0.01, 0], [0.032, 0], [0.028, 0.012], [0.058, 0.06], [0.05, 0.095], [0.04, 0.11], [0.052, 0.18], [0.047, 0.18], [0.036, 0.11], [0.01, 0.1]], 22), ...[1, -1].map((s) => new THREE.TorusGeometry(0.032, 0.005, 6, 12, 3.4).rotateZ(s > 0 ? -1.7 : 1.45).translate(s * 0.05, 0.12, 0))])],
	marmita: ['olla', () => merge([lathe([[0.01, 0], [0.09, 0.005], [0.15, 0.06], [0.155, 0.13], [0.115, 0.19], [0.12, 0.225], [0.11, 0.225], [0.1, 0.18], [0.01, 0.17]]), ...[0, 1, 2, 3].map((i) => new THREE.TorusGeometry(0.035, 0.009, 6, 10, 3.3).rotateZ(-1.6).translate(0.135, 0.16, 0).rotateY(i * 1.57))])],
	alcadafe: ['barro', () => lathe([[0.01, 0], [0.19, 0], [0.27, 0.15], [0.3, 0.165], [0.29, 0.18], [0.255, 0.16], [0.18, 0.03], [0.01, 0.025]])],
	ataifor: ['vidriado', () => lathe([[0.01, 0.012], [0.055, 0], [0.058, 0.018], [0.13, 0.05], [0.155, 0.085], [0.15, 0.088], [0.125, 0.058], [0.01, 0.028]])],
	candil: ['barro', () => merge([lathe([[0.01, 0], [0.035, 0], [0.045, 0.02], [0.02, 0.04], [0.022, 0.065], [0.016, 0.065], [0.014, 0.04]], 18), box(0.02, 0.014, 0.07, 0, 0.02, 0.065), rod(0.0025, [0, 0.06, 0], [0, 0.6, 0], 5)])],
	cesto: ['esparto', () => basket(0.2, 0.26)], serón: ['esparto', () => basket(0.28, 0.42)],
	manojo: ['esparto', () => merge(Array.from({ length: 26 }, (_, i) => { const q = rng(i + 3); return rod(0.006, [q() * 0.1 - 0.05, 0.02 + q() * 0.07, -0.32], [q() * 0.16 - 0.08, 0.02 + q() * 0.08, 0.32], 4) }))],
	estera: ['estera', () => new THREE.BoxGeometry(1.1, 0.012, 1.7).translate(0, 0.008, 0)],
	alfombra: ['alfombra', () => new THREE.BoxGeometry(1.24, 0.02, 2.1).translate(0, 0.012, 0)],
	cojin: ['tela', cushion], colchon: ['tela', () => { const g = cushion(); return g.scale(1.5, 1.05, 4) }],
	mesa: ['madera', () => merge([new THREE.CylinderGeometry(0.36, 0.36, 0.03, 8).translate(0, 0.25, 0), ...Array.from({ length: 8 }, (_, i) => box(0.05, 0.24, 0.02, 0, 0.12, 0.3).rotateY(i * Math.PI / 4))])],
	arca: ['madera', () => merge([box(0.95, 0.42, 0.45, 0, 0.26, 0), box(0.99, 0.05, 0.49, 0, 0.49, 0), box(0.06, 0.08, 0.06, 0.4, 0.03, 0.17), box(0.06, 0.08, 0.06, -0.4, 0.03, 0.17), box(0.06, 0.08, 0.06, 0.4, 0.03, -0.17), box(0.06, 0.08, 0.06, -0.4, 0.03, -0.17)])],
	poyo: ['madera', () => merge([box(1.5, 0.05, 0.42, 0, 0.42, 0), box(0.06, 0.42, 0.36, 0.62, 0.2, 0), box(0.06, 0.42, 0.36, -0.62, 0.2, 0)])],
	telar: ['madera', () => merge([box(0.07, 1.75, 0.07, -0.68, 0.87, 0), box(0.07, 1.75, 0.07, 0.68, 0.87, 0), rod(0.035, [-0.75, 1.62, 0], [0.75, 1.62, 0]), rod(0.035, [-0.75, 0.3, 0], [0.75, 0.3, 0]), rod(0.015, [-0.7, 1.12, 0.05], [0.7, 1.12, 0.05])])],
	urdimbre: ['telar', () => new THREE.PlaneGeometry(1.06, 1.3).translate(0, 0.96, 0.02)],
	molino: ['piedra', () => merge([lathe([[0.01, 0], [0.24, 0], [0.24, 0.09], [0.01, 0.1]]), lathe([[0.035, 0.105], [0.215, 0.105], [0.21, 0.17], [0.05, 0.2], [0.035, 0.17]]), rod(0.013, [0.15, 0.17, 0], [0.15, 0.32, 0])])],
	hogar: ['piedra', () => merge([0, 1, 2, 3, 4].map((i) => box(0.16, 0.13, 0.11, 0, 0.065, 0.24).rotateY(1.1 + i * 1.02)))],
	leña: ['madera', () => merge([0, 1, 2, 3].map((i) => rod(0.02, [Math.cos(i * 1.7) * 0.2, 0.03, Math.sin(i * 1.7) * 0.2], [-Math.cos(i * 1.7) * 0.04, 0.09, 0]))) ], brasas: ['brasa', () => new THREE.SphereGeometry(0.15, 16, 8, 0, 6.29, 0, 1.57).scale(1, 0.35, 1)],
	saco: ['saco', sack], paja: ['paja', heap],
	pan: ['pan', () => merge([0, 1, 2, 3, 4].map((i) => new THREE.SphereGeometry(0.1, 18, 10).scale(1, 0.36, 1).translate((i % 3) * 0.17 - 0.17, 0.04 + (i > 2 ? 0.055 : 0), i > 2 ? 0.02 : (i % 2) * 0.05)))],
	fruta: ['fruta', () => pile(26, 0.042, 0.16, 0.2, 5)],
	tronco: ['madera', () => merge([rod(0.045, [0, -0.1, 0], [0.05, 0.9, 0.04], 9), rod(0.026, [0.05, 0.85, 0.04], [0.35, 1.5, 0.1]), rod(0.026, [0.05, 0.85, 0.04], [-0.24, 1.55, -0.1]), rod(0.022, [0.05, 0.9, 0.04], [0.02, 1.6, 0.3])])],
}

const SMALL = new Set(['jarrita', 'ataifor', 'candil', 'pan', 'masa', 'tabla', 'hoz', 'hacha', 'soga', 'marmita', 'brasas', 'leña', 'cojin', 'estante', 'mesa', 'especias', 'molino', 'manojo', 'adarga']), TALL = new Set(['toldo', 'tirantes', 'colada', 'cuerda', 'marco', 'cortina', 'dosel', 'puesto'])
const FLAT = new Set(['estera', 'alfombra', 'brasas', 'tabla'])
const SHEER = new Set(['telar', 'ropa', 'lona'])
// Cloth and plants give way to the boy, and swing after he has gone by.
// What stands right before the lens fades, instead of being cut open by it.
const NEAR = '{ float gone = smoothstep(.95, .6, length(cameraPosition - vP)); if (gone > 0.) { diffuseColor.a = clamp(1. - gone + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5) * .25, 0., 1.); if (diffuseColor.a < .06) discard; } } '
const PARTS = /* glsl */`
	uniform vec4 uMe; uniform vec3 uGust;
	vec3 parted(vec3 vw, mat3 m, float reach, float loose){ vec3 d = vw - uMe.xyz; float l = length(d.xz), k = smoothstep(reach, reach * .25, l) * smoothstep(1.9, 1.2, d.y) * smoothstep(-.6, 0., d.y); vec3 go = vec3(d.x, 0., d.z) / max(l, .05) * max(reach - l, 0.) * .62 * uMe.w + uGust * smoothstep(reach * 1.9, reach * .4, l); return transpose(m) * (go * loose * max(k, step(.0001, dot(uGust, uGust)) * smoothstep(reach * 1.9, reach * .4, l) * .6)) / dot(m[0], m[0]); }
`
const LEAF_V = 'vec3 vw = (modelMatrix * instanceMatrix * vec4(position, 1.)).xyz; transformed.xz += sin(uTime * 1.3 + vw.xz * .7) * .025 * max(0., position.y); transformed += parted(vw, mat3(instanceMatrix), .62, clamp(position.y * 1.4, 0., 1.));'

export function createProps(scene, place) {
	const kinds = {}, mats = {}, random = rng(77), loose = []

	// ---- the dark patch where something meets the ground: without it, things seem to float
	const patches = [], flat = new THREE.Object3D(), UP = new THREE.Vector3(0, 1, 0), slope = new THREE.Vector3(), spin = new THREE.Quaternion()
	function lay(mesh, i, x, y, z, rx, rz, yaw) {
		const e = 0.16, sx = place.height(x + e, z, y + 0.1) - place.height(x - e, z, y + 0.1), sz = place.height(x, z + e, y + 0.1) - place.height(x, z - e, y + 0.1)
		Math.abs(sx) > 0.3 || Math.abs(sz) > 0.3 ? slope.set(0, 1, 0) : slope.set(-sx, 2 * e, -sz).normalize()
		flat.position.set(x, y, z).addScaledVector(slope, 0.014); flat.quaternion.setFromUnitVectors(UP, slope).multiply(spin.setFromAxisAngle(UP, yaw)); flat.scale.set(rx, 1, rz); flat.updateMatrix(); mesh.setMatrixAt(i, flat.matrix)
	}
	function patchMesh(n) {
		const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
			vertexShader: 'varying vec2 vU; varying float vF; void main(){ vU = position.xz; vec4 w = instanceMatrix * vec4(position, 1.); vF = smoothstep(42., 20., distance(w.xyz, cameraPosition) / max(.42, length(instanceMatrix[0].xyz) * 1.6)); gl_Position = projectionMatrix * viewMatrix * w; }',
			fragmentShader: 'varying vec2 vU; varying float vF; void main(){ float d = length(vU); gl_FragColor = vec4(.03, .018, .008, smoothstep(1., .30, d) * .46 * vF); }' }), n)
		m.frustumCulled = false; m.renderOrder = 1; scene.add(m); return m
	}
	let still = null
	/** Notes a patch, a little wider than the thing. Things that can be kicked take theirs with them. */
	function contact(x, y, z, rx, rz, yaw) {
		const i = patches.push([x, y, z, rx * 1.32 + 0.05, rz * 1.32 + 0.05, yaw]) - 1
		return { hide() { still.setMatrixAt(i, flat.matrix.makeScale(0, 0, 0)); still.instanceMatrix.needsUpdate = true }, show(x, y, z) { lay(still, i, x, place.height(x, z, y + 0.2), z, patches[i][3], patches[i][4], yaw); still.instanceMatrix.needsUpdate = true } }
	}
	function ground() { still = patchMesh(patches.length); patches.forEach((p, i) => lay(still, i, ...p)); feet = patchMesh(60) }
	let feet = null
	/** The same under whoever stands near. */
	function shade(people, eye) {
		let n = 0
		for (const w of people) { if (!w.on || n >= 60 || Math.hypot(w.x - eye.x, w.z - eye.z) > 24) continue; const asno = w.act.startsWith('asno'), [rx, rz] = asno ? [0.36, 0.85] : w.act === 'cabra' ? [0.2, 0.45] : w.act === 'gallina' ? [0.13, 0.18] : [w.r > 0.28 ? 0.5 : 0.34, w.r > 0.28 ? 0.5 : 0.32]; lay(feet, n++, w.x, place.height(w.x, w.z, w.y + 0.2), w.z, rx, rz, w.yaw) }
		feet.count = n; feet.instanceMatrix.needsUpdate = true
	}
	function material(look) {
		return (mats[look] ??= (() => {
			const m = patch(new THREE.MeshStandardMaterial({ alphaToCoverage: true, side: SHEER.has(look) ? THREE.DoubleSide : THREE.FrontSide }), NEAR + LOOKS[look], { fine: { barro: 0, madera: 8, piedra: 3, yeso: 1, almagra: 1 }[look], vertex: 'vL = position;' + (look === 'ropa' ? 'vec3 vw = (instanceMatrix * vec4(position, 1.)).xyz; transformed.z += sin(uTime * 1.5 + vw.x * 1.1 + vw.z * .9 + position.x * 3.) * .055 * max(0., -position.y); transformed += parted(vw, mat3(instanceMatrix), .8, clamp(-position.y * 1.1, 0., 1.));' : look === 'lona' ? 'vec3 vw = (instanceMatrix * vec4(position, 1.)).xyz; transformed.y += sin(uTime * 1.1 + vw.x * 2. + vw.z * 2.) * .02;' : '') }), before = m.onBeforeCompile
			m.onBeforeCompile = (sh) => { before(sh); sh.vertexShader = 'uniform float uTime; varying vec3 vL;\n' + (look === 'ropa' ? PARTS : '') + sh.vertexShader; sh.fragmentShader = 'varying vec3 vL;\n' + sh.fragmentShader }
			m.customProgramCacheKey = () => 'prop-' + look
			return m
		})())
	}
	const t = new Float32Array(5)
	function put(kind, x, y, z, yaw = 0, { size = 1, wide = 1, shade = random(), variant = 0, solid = 0, tilt = 0 } = {}) {
		place.light(x, z, t, 0, y);
		(kinds[kind] ??= []).push({ x, y, z, yaw, size, wide, tilt, li: [t[0], t[1], t[2], t[3]], aux: [1, t[4], shade, variant] })
		if (solid) place.posts.push([x, z, solid])
		kinds[kind].at(-1).fixed = !!(solid || tilt)
	}
	function build() {
		const one = new THREE.Object3D()
		for (const [kind, every] of Object.entries(kinds)) {
			const [look, make] = KINDS[kind], shape = make(), cells = new Map()
			for (const p of every) { const key = `${Math.floor(p.x / 14)},${Math.floor(p.z / 14)}`; cells.has(key) ? cells.get(key).push(p) : cells.set(key, [p]) }
			for (const list of cells.values()) {
			const g = shape.clone(), li = new Float32Array(list.length * 4), aux = new Float32Array(list.length * 4), m = new THREE.InstancedMesh(g, material(look), list.length)
			const box = shape.boundingBox ?? (shape.computeBoundingBox(), shape.boundingBox), wide = [(box.max.x - box.min.x) / 2, (box.max.z - box.min.z) / 2]
			list.forEach((p, i) => { p.mesh = m; p.i = i; const floor = !TALL.has(kind) && Math.abs(p.y - place.height(p.x, p.z, p.y + 0.1)) < 0.09
				if (floor && !FLAT.has(kind)) p.contact = contact(p.x, p.y, p.z, wide[0] * p.size, wide[1] * p.size, p.yaw)
				if (floor && !p.fixed && HEAVY[kind] && !place.kept?.(p.x, p.z, HEAVY[kind])) place.posts.push([p.x, p.z, HEAVY[kind] * p.size])
				if (floor && !p.fixed && LOOSE[kind]) loose.push([kind, p])
				one.position.set(p.x, p.y, p.z); one.rotation.set(p.tilt, p.yaw, 0, 'YXZ'); one.scale.set(p.size * p.wide, p.size, p.size); one.updateMatrix(); m.setMatrixAt(i, one.matrix); li.set(p.li, i * 4); aux.set(p.aux, i * 4) })
			g.setAttribute('li', new THREE.InstancedBufferAttribute(li, 4)); g.setAttribute('aux', new THREE.InstancedBufferAttribute(aux, 4))
			m.castShadow = m.receiveShadow = true; m.computeBoundingSphere(); scene.add(m); greens.push({ m, far: kind === 'tronco' ? 90 : SMALL.has(kind) ? 9 : TALL.has(kind) ? 40 : 20, c: m.boundingSphere.center })
			}
		}
	}

	// ---- flames and smoke, drawn as one batch of sprites that face you
	const flames = []
	function flame(x, y, z, size, smoke = 0) { flames.push([x, y, z, size, smoke]) }
	let fires
	function buildFlames() {
		const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), a = []
		for (const [x, y, z, s, k] of flames) { a.push([x, y, z, s, 0, random()]); for (let i = 0; i < k; i++) a.push([x, y, z, s, 1, i / k]) }
		g.index = q.index; g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv)
		g.setAttribute('at', new THREE.InstancedBufferAttribute(new Float32Array(a.flatMap((p) => p.slice(0, 4))), 4)); g.setAttribute('how', new THREE.InstancedBufferAttribute(new Float32Array(a.flatMap((p) => p.slice(4))), 2)); g.instanceCount = a.length
		fires = new THREE.Mesh(g, new THREE.ShaderMaterial({
			transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { uTime: U.uTime, lit: { value: 1 }, small: { value: 0 }, air: { value: new THREE.Color(1, 1, 1) } },
			vertexShader: `attribute vec4 at; attribute vec2 how; uniform float uTime, small; varying vec2 vU; varying vec2 vH; varying float vL;
				void main(){ vU = uv; vH = how; vec3 p = at.xyz; float s = at.w; vL = 1.; if (how.x < .5) { if (s < .1) vL = small; s *= .92 + .12 * sin(uTime * 13. + how.y * 40.); }
				else { float t = fract(uTime * .075 + how.y); vL = smoothstep(0., .12, t) * (1. - t) * .16; p.y += .3 + t * 5.5; p.x += t * t * 2.2 + sin(t * 9. + how.y * 20.) * .14; s = .35 + t * 2.3; }
				vec3 up = vec3(0, 1, 0), side = normalize(cross(cameraPosition - p, up)); vec3 w = p + side * position.x * s * (how.x < .5 ? .55 : 1.) + up * (position.y - (how.x > .5 ? .5 : 0.)) * s; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`,
			fragmentShader: `uniform float uTime, lit; uniform vec3 air; varying vec2 vU; varying vec2 vH; varying float vL;
				float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); } float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
				void main(){ vec2 p = vU * 2. - 1.;
				if (vH.x < .5) { float y = vU.y, w = n(vec2(p.x * 2.5, y * 3. - uTime * 4.5 + vH.y * 30.)) - .5; float r = abs(p.x + w * .7 * y) / (sqrt(max(y, 0.)) * (1. - y) * 1.35 + .001); float a = smoothstep(1., .35, r) * smoothstep(0., .1, y) * vL; vec3 c = mix(vec3(1., .16, .01), vec3(1., .66, .18), smoothstep(.95, .2, r) * (1. - y * .6)) * 7.; gl_FragColor = vec4(c * a, a * .3); }
				else { float d = length(p); float a = smoothstep(1., .1, d) * (.35 + .9 * n(p * 2.2 + vH.y * 40. + uTime * .2)) * vL; gl_FragColor = vec4(air * a, a); } }`,
		}))
		fires.frustumCulled = false; fires.renderOrder = 5; scene.add(fires)
	}
	/** Swallows that wheel over the roofs by day. */
	function birds(n = 26) {
		const g = new THREE.InstancedBufferGeometry(), at = new Float32Array(n * 4)
		g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.16, -0.05, 0, 0, 0.05, 0, 0, 0, 0, -0.13, -0.05, 0, 0, 0.05, 0, 0, -0.05, 0, 0.05, -0.36, 0, -0.10, -0.05, 0, -0.04, 0.05, 0, 0.05, 0.05, 0, -0.04, 0.36, 0, -0.10], 3))
		for (let i = 0; i < n; i++) at.set([random() * 6.28, 9 + random() * 26, 9 + random() * 15, 0.25 + random() * 0.3], i * 4)
		g.setAttribute('at', new THREE.InstancedBufferAttribute(at, 4)); g.instanceCount = n
		flock = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uTime: U.uTime }, vertexShader: `attribute vec4 at; uniform float uTime; vec3 way(float t){ return vec3(-8. + sin(t) * at.y + sin(t * 2.3 + at.x) * 7., at.z + sin(t * 1.7 + at.x * 3.) * 3., -2. + cos(t * .9 + at.x) * at.y); }
			void main(){ float t = uTime * at.w + at.x * 9.; vec3 p = way(t), f = normalize(way(t + .02) - p), s = normalize(cross(vec3(0., 1., 0.), f)), u = cross(f, s); float flap = sin(uTime * 17. + at.x * 20.) * step(.2, sin(uTime * .9 + at.x * 5.)); vec3 q = position; q.y += abs(q.x) * flap * .8; gl_Position = projectionMatrix * viewMatrix * vec4(p + s * q.x + u * q.y + f * q.z, 1.); }`, fragmentShader: 'void main(){ gl_FragColor = vec4(.03, .032, .045, 1.); }' }))
		flock.frustumCulled = false; scene.add(flock)
	}
	let flock
	function moment(id, air) { if (flock) flock.visible = id !== 'noche'; fires.material.uniforms.small.value = id === 'dia' ? 0 : 1; fires.material.uniforms.air.value.copy(air) }

	// ---- foliage: cards cut from a drawn sprig
	function sprig(kind) {
		const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d'), q = rng(kind.length * 7)
		x.scale(2, 2); x.translate(128, 250)
		if (kind === 'esparto') for (let i = 0; i < 90; i++) { const a = (q() - 0.5) * 1.9, l = 130 + q() * 115; x.strokeStyle = `hsl(${45 + q() * 24} ${17 + q() * 15}% ${28 + q() * 29}%)`; x.lineWidth = 1.6 + q() * 1.6; x.beginPath(); x.moveTo((q() - 0.5) * 24, 0); x.quadraticCurveTo(Math.sin(a) * l * 0.35, -l * 0.75, Math.sin(a) * l, -Math.cos(a) * l * 0.9); x.stroke() }
		else {
			const leaf = (px, py, a, s) => { x.save(); x.translate(px, py); x.rotate(a); x.fillStyle = kind === 'mata' ? `hsl(${62 + q() * 34} ${20 + q() * 16}% ${25 + q() * 27}%)` : `hsl(${76 + q() * 26} ${24 + q() * 20}% ${23 + q() * 27}%)`; x.beginPath(); x.ellipse(0, -s, s * (kind === 'mata' ? 0.3 : 0.26), s, 0, 0, 7); x.fill(); x.restore() }
			for (let b = 0; b < 15; b++) { let px = 0, py = 0, a = (q() - 0.5) * 2.3; const n = 13; for (let i = 0; i < n; i++) { const nx = px + Math.sin(a) * 14, ny = py - Math.cos(a) * 14; x.strokeStyle = '#4a3a26'; x.lineWidth = 2.4 * (1 - i / n) + 0.6; x.beginPath(); x.moveTo(px, py); x.lineTo(nx, ny); x.stroke(); px = nx; py = ny; a += (q() - 0.5) * 0.5; if (i > 1) for (const s of [1, -1]) leaf(px, py, a + s * (0.7 + q() * 0.6), 7 + q() * 6) } }
		}
		const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8
		return tex
	}
	function cards(n, r, h, y0, seed, dome) {
		const q = rng(seed), out = []
		for (let i = 0; i < n; i++) {
			const s = h * (0.75 + q() * 0.5), g = new THREE.PlaneGeometry(s, s).translate(0, s * 0.42, 0), a = q() * 6.28, d = Math.sqrt(q()) * r
			g.rotateX((q() - 0.5) * (dome ? 2.2 : 0.7)); g.rotateY(q() * 6.28); g.translate(Math.cos(a) * d, y0 + (dome ? (q() - 0.3) * r * 1.2 : 0), Math.sin(a) * d)
			const N = g.attributes.normal, P = g.attributes.position; for (let k = 0; k < N.count; k++) { const v = new THREE.Vector3(P.getX(k), P.getY(k) - y0 + (dome ? 0 : 0.3), P.getZ(k)).normalize(); N.setXYZ(k, v.x, Math.max(0.25, v.y), v.z) } out.push(g)
		}
		return mergeGeometries(out)
	}
	const greens = []
	function foliage(given) {
		// Scrub grows in patches: round every bush there are smaller ones, drier and closer to the colour of the soil.
		const more = [], h = (i, k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v) }
		for (let i = 0; i < given.length; i += 6) if (given[i + 4] < 2 && Math.abs(place.landHeight(given[i], given[i + 2]) - given[i + 1]) < 0.12) for (let k = 0, n = 3 + (h(i, 1) * 5 | 0); k < n; k++) {
			const a = h(i, k * 5 + 2) * 6.28, d = 0.35 + h(i, k * 5 + 3) ** 0.7 * 2.9, x = given[i] + Math.cos(a) * d, z = given[i + 2] + Math.sin(a) * d
			if (place.room(x, z) !== place.fuera || place.solid(x, z, 0.1) || place.trodden(x, z) || place.height(x, z) - place.landHeight(x, z) > 0.02) continue
			more.push(x, place.landHeight(x, z) - 0.02, z, given[i + 3] * (0.22 + h(i, k * 5 + 4) * 0.38), h(i, k * 5 + 5) < 0.45 ? 0 : 1, h(i, k * 5 + 6))
		}
		const plants = new Float32Array(given.length + more.length); plants.set(given); plants.set(more, given.length)
		for (let i = 0; i < given.length; i += 6) if (plants[i + 4] < 2 && Math.abs(place.height(plants[i], plants[i + 2]) - plants[i + 1]) < 0.6) plants[i + 1] = Math.min(plants[i + 1], place.height(plants[i], plants[i + 2]) - 0.02 - plants[i + 3] * 0.07) // roots in the ground
		for (let i = 0; i < plants.length; i += 6) { const k = plants[i + 4], s = plants[i + 3], r = { 0: 0.5, 1: 0.3, 2: 0.35, 4: 0.95, 5: 0.8 }[k]; if (r && s * r > 0.17 && Math.abs(place.height(plants[i], plants[i + 2]) - plants[i + 1]) < 0.4 && patches.length < 16000) contact(plants[i], place.landHeight(plants[i], plants[i + 2]), plants[i + 2], s * r, s * r, 0) }
		const tex = { mata: sprig('mata'), esparto: sprig('esparto'), arbol: sprig('arbol') }
		const make = (map) => {
			const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.85 })
			m.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, { uTime: U.uTime, uMe: U.uMe, uGust: U.uGust }); sh.vertexShader = 'uniform float uTime;\n' + PARTS + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + LEAF_V); sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\nirradiance *= .9; radiance *= .25;').replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);').replace('#include <map_fragment>', '#include <map_fragment>\nif (length(vViewPosition) < 1.3) discard;') }
			return m
		}
		const M = { mata: make(tex.mata), esparto: make(tex.esparto), arbol: make(tex.arbol) }
		const stone = patch(new THREE.MeshStandardMaterial(), `s = tile(3, uv * .55 + vAux.x * 3.); s.c = tone(s.c, mix(vec3(.40, .335, .25), vec3(.47, .43, .365), vAux.x), .72) * (.72 + .5 * fbm(uv * 1.9)); s.c = mix(s.c, vec3(.33, .25, .13), smoothstep(.6, .72, fbm(uv * 4. + 3.)) * .4); s.c = mix(s.c, vec3(.30, .235, .16), smoothstep(.62, .5, wn.y * .5 + .5) * .35);`, { bake: 'vec4(.86, .12, .12, .12)', lamp: '0.', fine: 3 })
		const crown = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })
		// kind: [shapes, material, size of a patch, how far it shows]
		// Only the largest rocks are worth many triangles.
		const G = [[[cards(9, 0.28, 0.75, 0, 1), cards(12, 0.36, 0.6, 0, 5)], M.mata, 26, 150], [[cards(6, 0.10, 0.85, 0, 2), cards(8, 0.14, 0.7, 0, 6)], M.esparto, 24, 110], [[cards(64, 1.15, 0.95, 2.1, 3, true)], M.arbol, 90, 700], [[tree(1.9, 1.6, 1), tree(1.5, 1.7, 2)], crown, 260, 2400], [[rock(1, 5), rock(2, 5), rock(3, 2), rock(4, 2)], stone, 40, 260], [[5, 6].map((n) => rock(n, 1)), stone, 18, 34], [[tree(1.3, 4.6, 3), tree(1.7, 3.2, 4)], crown, 260, 2400]]
		const by = new Map(), one = new THREE.Object3D(), col = new THREE.Color()
		for (let i = 0; i < plants.length; i += 6) { const k = plants[i + 4], s = G[k][2], form = k === 4 ? (plants[i + 3] > 0.95 ? 0 : 2) + (Math.floor(plants[i + 5] * 997) % 2) : Math.floor(plants[i + 5] * 997) % G[k][0].length, key = `${k}|${form}|${Math.floor(plants[i] / s)}|${Math.floor(plants[i + 2] / s)}`; by.has(key) ? by.get(key).push(i) : by.set(key, [i]) }
		for (const [key, list] of by) {
			const [kind, form] = key.split('|').map(Number), [shapes, mat, , far] = G[kind], hard = kind === 4 || kind === 5, g = hard ? shapes[form].clone() : shapes[form], m = new THREE.InstancedMesh(g, mat, list.length), aux = new Float32Array(list.length * 4)
			list.forEach((i, j) => {
				const r = plants[i + 5], size = plants[i + 3]
				one.position.set(plants[i], plants[i + 1], plants[i + 2]); one.rotation.set(hard ? (r - 0.5) * 0.5 : 0, r * 40, 0); one.scale.setScalar(size); if (hard) one.scale.set(size * (0.8 + (r * 13 % 1) * 0.7), size * (0.6 + (r * 29 % 1) * 0.5), size); one.updateMatrix(); m.setMatrixAt(j, one.matrix)
				if (hard) { aux.set([r, 0, 1, 0], j * 4); if (size > 0.7 && place.near?.(plants[i], plants[i + 2])) place.posts.push([plants[i], plants[i + 2], size * 0.75]) } else { const dry = kind < 2 ? (r * 23) % 1 : 0; m.setColorAt(j, col.setRGB(0.72 + r * 0.35 + dry * 0.22, 0.72 + r * 0.22 + dry * 0.02, 0.78 + ((r * 7) % 1) * 0.3 + dry * 0.1)) }
			})
			if (hard) { g.setAttribute('aux', new THREE.InstancedBufferAttribute(aux, 4)); g.setAttribute('li', new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4)) }
			m.computeBoundingSphere(); m.receiveShadow = true; m.castShadow = kind === 2 || kind === 4; scene.add(m); greens.push({ m, far, c: m.boundingSphere.center, orchard: kind === 3 || kind === 6 })
			if (kind === 2) for (const i of list) put('tronco', plants[i], plants[i + 1], plants[i + 2], plants[i + 5] * 40, { size: plants[i + 3] * 1.35, solid: 0.18 })
		}
	}
	/** A block of limestone: a ball cut by a few planes and roughened. */
	function rock(seed, detail) {
		const q = rng(seed * 31), g0 = new THREE.IcosahedronGeometry(1, detail); g0.deleteAttribute('uv'); g0.deleteAttribute('normal')
		const g = mergeVertices(g0, 1e-3), p = g.attributes.position, v = new THREE.Vector3(), cuts = Array.from({ length: 13 }, () => [new THREE.Vector3(q() - 0.5, (q() - 0.4) * 0.9, q() - 0.5).normalize(), 0.52 + q() * 0.34])
		for (let i = 0; i < p.count; i++) {
			v.fromBufferAttribute(p, i)
			for (const [n, d] of cuts) { const o = v.dot(n) - d; if (o > 0) v.addScaledVector(n, -o * 0.94) }
			const w = 1 + 0.05 * Math.sin(v.x * 9 + v.y * 5 + seed) * Math.sin(v.z * 8 - v.y * 7) + 0.022 * Math.sin(v.x * 23 + seed * 3) * Math.sin(v.y * 27) * Math.sin(v.z * 21); p.setXYZ(i, v.x * w, v.y * w, v.z * w)
		}
		g.computeVertexNormals(); return g
	}
	/** A tree of the valley, only ever seen from far above: a lumpy crown, darker underneath. */
	function tree(r, h, seed) {
		const q = rng(seed * 17), g0 = new THREE.OctahedronGeometry(1, 1); g0.deleteAttribute('uv'); g0.deleteAttribute('normal')
		const g = mergeVertices(g0, 1e-3), p = g.attributes.position, c = new Float32Array(p.count * 3)
		for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = 0.82 + q() * 0.36, s = 0.55 + 0.45 * (y * 0.5 + 0.5); p.setXYZ(i, p.getX(i) * r * k, (y * 0.5 + 0.62) * h * (0.9 + k * 0.1), p.getZ(i) * r * k); c.set([0.135 * s, 0.175 * s, 0.062 * s], i * 3) }
		g.computeVertexNormals(); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g
	}
	// Pebbles, dry grass and thyme round the camera, always the same ones in the same place.
	const near3 = [], known = new Map(), spotted = new THREE.Vector3(1e9, 0, 0)
	function scatter(max) {
		const stone = greens.find((g) => g.m.geometry.attributes.aux && g.far === 34).m
		const kinds = [[stone.geometry.clone(), stone.material, max], [cards(5, 0.07, 0.34, 0, 21), greens.find((g) => g.far === 110).m.material, max], [cards(6, 0.13, 0.3, 0, 22), greens.find((g) => g.far === 150).m.material, max >> 1]]
		for (const [g, mat, n] of kinds) {
			const m = new THREE.InstancedMesh(g, mat, n), rock = near3.length === 0
			if (rock) { const aux = new Float32Array(n * 4); for (let i = 0; i < n; i++) aux.set([random(), 0, 1, 0], i * 4); g.setAttribute('aux', new THREE.InstancedBufferAttribute(aux, 4)); g.setAttribute('li', new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4)) }
			else { const c = new THREE.Color(); for (let i = 0; i < n; i++) m.setColorAt(i, c.setRGB(1 + random() * 0.35, 0.84 + random() * 0.2, 0.62 + random() * 0.25)) }
			m.frustumCulled = false; m.receiveShadow = true; m.count = 0; scene.add(m); near3.push(m)
		}
	}
	function sprinkle(p, reach) {
		if (!near3.length || Math.hypot(p.x - spotted.x, p.z - spotted.z) < 0.35) return
		spotted.copy(p); const one = new THREE.Object3D(), step = 0.42, n = [0, 0, 0], h = (i, j, k) => { const v = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453; return v - Math.floor(v) }
		if (known.size > 40000) known.clear()
		for (let i = Math.floor((p.x - reach) / step); i <= (p.x + reach) / step; i++) for (let j = Math.floor((p.z - reach) / step); j <= (p.z + reach) / step; j++) {
			const x = (i + h(i, j, 1)) * step, z = (j + h(i, j, 2)) * step, d = Math.hypot(x - p.x, z - p.z)
			if (d > reach) continue
			const key = i * 100003 + j; let s = known.get(key)
			if (s === undefined) {
				const patch3 = h(Math.floor(x / 3.1), Math.floor(z / 3.1), 5), kind = h(i, j, 3) < 0.42 ? 0 : h(i, j, 3) < 0.42 + patch3 * 0.42 ? 1 : h(i, j, 3) > 0.95 ? 2 : -1, path = kind > 0 && (place.trodden(x, z) || (place.lived(x, z) && (h(i, j, 6) > 0.3 || !place.solid(x, z, 0.45))))
				s = kind < 0 || path || place.room(x, z) !== place.fuera || place.solid(x, z, 0.05) || place.height(x, z) - place.landHeight(x, z) > 0.02 ? null : [kind, x, place.landHeight(x, z), z]
				known.set(key, s)
			}
			if (!s || n[s[0]] >= near3[s[0]].instanceMatrix.count) continue
			const k = s[0], r = h(i, j, 4), fade = Math.min(1, (reach - d) / 3.5); one.position.set(s[1], s[2] - 0.01, s[3]); one.rotation.set(0, r * 40, 0)
			if (k) one.scale.setScalar((0.55 + r * 0.8) * fade); else { const size = (0.018 + 0.075 * r ** 4) * fade; one.scale.set(size * 1.3, size * 0.8, size) }
			one.updateMatrix(); near3[k].setMatrixAt(n[k]++, one.matrix)
		}
		near3.forEach((m, k) => { m.count = n[k]; m.instanceMatrix.needsUpdate = true })
	}
	function cull(p, k) { for (const g of greens) g.m.visible = !(g.orchard && U.uHoy.value > 0.4) && Math.hypot(g.c.x - p.x, g.c.z - p.z) < g.far * k + g.m.boundingSphere.radius }
	function bush(x, y, z, size) { const m = new THREE.InstancedMesh(cards(26, 0.6, 0.8, 1.55, 9, true), new THREE.MeshStandardMaterial({ map: sprig('arbol'), alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.8 }), 1); m.setMatrixAt(0, new THREE.Matrix4().makeScale(size, size, size).setPosition(x, y, z)); m.castShadow = m.receiveShadow = true; scene.add(m); put('tronco', x, y, z, 0, { size: size * 0.95, solid: 0.12 }) }

	function water(pool) {
		const shape = new THREE.Shape(pool.p.map(([x, z]) => new THREE.Vector2(x, -z))), g = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2)
		const m = new THREE.MeshStandardMaterial({ color: pool.h === 'castillo' ? 0x0d1a17 : 0x26342a, roughness: 0.05, transparent: true, opacity: pool.h === 'castillo' ? 0.86 : 0.72, envMapIntensity: 0.4 })
		m.onBeforeCompile = (sh) => { sh.uniforms.uTime = U.uTime; sh.vertexShader = 'varying vec3 vQ;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvQ = position;'); sh.fragmentShader = 'uniform float uTime; varying vec3 vQ;\n' + sh.fragmentShader.replace('#include <normal_fragment_maps>', 'vec2 q = vQ.xz, w = vec2(0.); // ripples that cross at odd angles, so that no pattern shows\nw += vec2(.91, .42) * sin(dot(q, vec2(5.1, 2.35)) + uTime * 1.1) + vec2(-.42, .91) * .7 * sin(dot(q, vec2(-3.7, 8.0)) - uTime * .9 + sin(q.x * 2.3)) + vec2(.80, -.59) * .5 * sin(dot(q, vec2(13.1, -9.7)) + uTime * 1.7 + 1.4 * sin(q.y * 1.9)) + vec2(.2, .98) * .35 * sin(dot(q, vec2(4.6, 22.5)) - uTime * 2.1 + 1.7 * sin(q.x * 3.1));\nnormal = normalize(normal + mat3(viewMatrix) * vec3(w.x, 0., w.y) * .012);') }
		const w = new THREE.Mesh(g, m); w.position.y = pool.y - 0.16; if (pool.h === 'castillo') { const before = m.onBeforeCompile; m.onBeforeCompile = (sh) => { before(sh); sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\nradiance *= vec3(.20, .165, .12); irradiance *= .2;') } } // under a vault the water has no sky to mirror
		 w.receiveShadow = true; scene.add(w)
	}
	return { loose, ground, shade, material, scatter, sprinkle, birds, put, build, flame, buildFlames, moment, foliage, cull, bush, water, random }
}
