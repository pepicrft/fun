import * as THREE from 'three'
import { pack } from './load.js'
import { U } from './light.js'

/** Today's Cieza, which rises from the valley as uHoy grows. */
export async function createToday(scene, [cx, cz]) {
	const [{ info, view }, photo] = await Promise.all([pack('cieza.bin.gz', 980000), new THREE.TextureLoader().loadAsync('cieza-hoy.webp')])
	photo.colorSpace = THREE.SRGBColorSpace; photo.anisotropy = 4; U.tHoy.value = photo
	const q = view(Uint16Array, info.pos, info.n * 3), at = new Float32Array(info.n * 3)
	for (let i = 0; i < info.n; i++) for (let c = 0; c < 3; c++) at[i * 3 + c] = info.lo[c] + q[i * 3 + c] / 65535 * info.s[c]
	// The relief ends before the photograph does. Nothing is left standing on air.
	const all = view(Uint32Array, info.idx, info.i), idx = new Uint32Array(all.length)
	let k = 0
	for (let i = 0; i < all.length; i += 3) if (at[all[i] * 3 + 2] > -2400 && at[all[i] * 3] < 2040 && at[all[i] * 3] > -1820) { idx[k++] = all[i]; idx[k++] = all[i + 1]; idx[k++] = all[i + 2] }
	const g = new THREE.BufferGeometry()
	g.setAttribute('position', new THREE.BufferAttribute(at, 3)); g.setIndex(new THREE.BufferAttribute(idx.subarray(0, k), 1))
	const m = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.85, side: THREE.DoubleSide })
	m.onBeforeCompile = (sh) => {
		sh.uniforms.uHoy = U.uHoy; sh.uniforms.tHoy = U.tHoy
		sh.vertexShader = 'uniform float uHoy; varying vec3 vQ;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\nvQ = position; float far = uHoy * 4600.; transformed.y -= 70. * smoothstep(far - 420., far, distance(position.xz, vec2(${cx.toFixed(1)}, ${cz.toFixed(1)})));`)
		sh.fragmentShader = 'uniform sampler2D tHoy; varying vec3 vQ;\n' + sh.fragmentShader.replace('#include <map_fragment>', `
			vec3 fn = normalize(cross(dFdx(vQ), dFdy(vQ))); vec2 h = (vQ.xz - vec2(-1889.5, -3476.4)) / 4000.; vec3 roof = textureLod(tHoy, vec2(h.x, 1. - h.y), 0.).rgb;
			vec2 lot = floor(vQ.xz / 11.); float r = fract(sin(dot(lot, vec2(12.99, 78.23))) * 43758.5); vec3 wall = mix(vec3(.62, .52, .40), vec3(.70, .66, .58), r);
			float along = abs(fn.x) > abs(fn.z) ? vQ.z : vQ.x, w = step(.3, fract(along / 3.1)) * step(fract(along / 3.1), .62) * step(.35, fract(vQ.y / 3.1)) * step(fract(vQ.y / 3.1), .8);
			diffuseColor.rgb = abs(fn.y) > .6 ? roof : mix(wall, wall * .45, w * smoothstep(2600., 900., length(vViewPosition)));`)
	}
	const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.visible = false
	scene.add(mesh)
	return mesh
}
