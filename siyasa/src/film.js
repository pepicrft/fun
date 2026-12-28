/** What happens to the picture after it is drawn: shade where things meet, light that spills, and the grade of the film. */
import * as THREE from 'three'

const VERT = 'out vec2 u; void main(){ u = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }'
const pass = (uniforms, fragmentShader, more = {}) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, toneMapped: false, uniforms, vertexShader: VERT, fragmentShader: 'precision highp float; in vec2 u; out vec4 o;\n' + fragmentShader, ...more })

export function createFilm(renderer, { shade = true, steps = 4 } = {}) {
	const size = new THREE.Vector2(), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
	quad.frustumCulled = false
	// The materials already write finished screen colours, haze and sky included. three.js only keeps that in a target marked like a headset's.
	const shot = new THREE.WebGLRenderTarget(4, 4, { samples: 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType), colorSpace: THREE.SRGBColorSpace, generateMipmaps: false })
	shot.isXRRenderTarget = true; shot.texture.internalFormat = 'RGBA8'
	const plain = { depthBuffer: false, generateMipmaps: false, type: renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float') ? THREE.HalfFloatType : THREE.UnsignedByteType }, dark = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, generateMipmaps: false }), glow = Array.from({ length: steps }, () => new THREE.WebGLRenderTarget(4, 4, plain))
	const px = { value: new THREE.Vector2() }, pr = { value: new THREE.Vector4() }, range = { value: new THREE.Vector2() }

	const occlude = pass({ tD: { value: shot.depthTexture }, px, pr, range }, /* glsl */`
		uniform highp sampler2D tD; uniform vec2 px, range; uniform vec4 pr;
		float far(vec2 p){ float d = texture(tD, p).r * 2. - 1.; return 2. * range.x * range.y / (range.y + range.x - d * (range.y - range.x)); }
		vec3 at(vec2 p){ p = (floor(p / px) + .5) * px; float z = far(p); return vec3((p * 2. - 1.) * pr.xy * z, -z); }
		void main(){
			vec3 p = at(u); if (-p.z > 90.) { o = vec4(1.); return; }
			vec3 r = at(u + vec2(px.x, 0.)) - p, l = p - at(u - vec2(px.x, 0.)), t = at(u + vec2(0., px.y)) - p, b = p - at(u - vec2(0., px.y));
			vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));
			float turn = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711056, .00583715)))) * 6.2832, sum = 0., reach = .34 + -p.z * .012;
			vec2 wide = reach / (pr.xy * -p.z) * .5; wide = min(wide, vec2(.16, .16 * pr.x / pr.y));
			for (int i = 0; i < 12; i++) { float a = turn + float(i) * 2.39996, s = sqrt((float(i) + .5) / 12.); vec2 q = u + vec2(cos(a), sin(a)) * s * wide; if (q.x < 0. || q.y < 0. || q.x > 1. || q.y > 1.) continue;
				vec3 v = at(q) - p; float dd = dot(v, v), up = dot(v, n) - .012 - -p.z * .0011; sum += max(0., up) / (dd + .012) * smoothstep(reach * reach, reach * reach * .25, dd) * sqrt(dd); }
			o = vec4(1. - .72 * (1. - exp(-sum * .26)), clamp(-p.z / 90., 0., 1.), 0., 1.); }`)
	const down = pass({ t: { value: null }, d: { value: new THREE.Vector2() }, first: { value: 0 } }, /* glsl */`
		uniform sampler2D t; uniform vec2 d; uniform float first;
		vec3 g(vec2 q){ vec3 c = texture(t, q).rgb; if (first > .5) { float l = max(c.r, max(c.g, c.b)); c = c * c * smoothstep(.70, 1., l); } return c; }
		void main(){ o = vec4((g(u) * 4. + g(u + d) + g(u - d) + g(u + vec2(d.x, -d.y)) + g(u - vec2(d.x, -d.y))) / 8., 1.); }`)
	const up = pass({ t: { value: null }, d: { value: new THREE.Vector2() } }, /* glsl */`
		uniform sampler2D t; uniform vec2 d;
		void main(){ o = vec4((texture(t, u + vec2(d.x * 2., 0.)).rgb + texture(t, u - vec2(d.x * 2., 0.)).rgb + texture(t, u + vec2(0., d.y * 2.)).rgb + texture(t, u - vec2(0., d.y * 2.)).rgb + 2. * (texture(t, u + d).rgb + texture(t, u - d).rgb + texture(t, u + vec2(d.x, -d.y)).rgb + texture(t, u - vec2(d.x, -d.y)).rgb)) / 12., 1.); }`, { blending: THREE.AdditiveBlending, transparent: true })
	const print = pass({ tC: { value: shot.texture }, tA: { value: dark.texture }, tG: { value: glow[0].texture }, px, night: { value: 0 }, wide: { value: 1 } }, /* glsl */`
		uniform sampler2D tC, tA, tG; uniform vec2 px; uniform float night, wide;
		float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
		void main(){
			vec3 c = texture(tC, u).rgb, n = texture(tC, u + vec2(0., px.y)).rgb, s = texture(tC, u - vec2(0., px.y)).rgb, e = texture(tC, u + vec2(px.x, 0.)).rgb, w = texture(tC, u - vec2(px.x, 0.)).rgb;
			vec3 lo = min(c, min(min(n, s), min(e, w))), hi = max(c, max(max(n, s), max(e, w))); // a little sharper, never past what stands next to it
			c = clamp(c + (c * 4. - n - s - e - w) * .16, lo, hi);
			${shade ? `vec2 m = texture(tA, u).rg; float a = m.x * 2., k = 2.; // the grain of the shade is blurred along each surface
			for (int i = 0; i < 12; i++) { vec2 f = vec2(float(i % 4) - 1.5, float(i / 4) - 1.) * 2.; vec2 q = texture(tA, u + f * px * 1.35).rg; float g = step(abs(q.y - m.y), .004 + m.y * .03); a += q.x * g; k += g; }
			a /= k; float light = dot(c, vec3(.3, .55, .15)); c *= mix(vec3(1.), mix(vec3(a) * vec3(1.02, .99, .96), vec3(1.), smoothstep(.55, 1., light) * .55), .85);` : ''}
			c += texture(tG, u).rgb * mix(.10, .20, night) * (1. - c * .7);
			float l = dot(c, vec3(.3, .55, .15)); c = mix(vec3(l), c, 1.05);
			c = mix(c, c * c * (3. - 2. * c), .15); // contrast
			c += (vec3(.012, .004, -.012) * smoothstep(.3, .9, l) + vec3(-.006, .0, .010) * smoothstep(.4, .0, l)) * (1. - night);
			vec2 v = (u - .5) * vec2(wide > 1. ? 1. : .8, 1.); c *= 1. - dot(v, v) * .28;
			c += (h(gl_FragCoord.xy) - .5) / 160.; o = vec4(c, 1.); }`)

	function resize() {
		renderer.getDrawingBufferSize(size); if (size.x === shot.width && size.y === shot.height) return
		shot.setSize(size.x, size.y); dark.setSize(Math.ceil(size.x / 2), Math.ceil(size.y / 2)); px.value.set(1 / size.x, 1 / size.y)
		glow.forEach((g, i) => g.setSize(Math.max(2, size.x >> (i + 2)), Math.max(2, size.y >> (i + 2))))
	}
	const draw = (mat, to) => { quad.material = mat; renderer.setRenderTarget(to); renderer.render(quad, flat) }
	function render(scene, camera, night) {
		resize(); const clear = renderer.autoClear
		renderer.setRenderTarget(shot); renderer.render(scene, camera)
		const shadows = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false
		const e = camera.projectionMatrixInverse.elements; pr.value.set(e[0], e[5], 0, 0); range.value.set(camera.near, camera.far)
		if (shade) draw(occlude, dark)
		for (let i = 0; i < steps; i++) { const from = i ? glow[i - 1] : shot; down.uniforms.t.value = from.texture; down.uniforms.first.value = i ? 0 : 1; down.uniforms.d.value.set((i ? 1 : 2) / from.width, (i ? 1 : 2) / from.height); draw(down, glow[i]) }
		renderer.autoClear = false
		for (let i = steps - 1; i > 0; i--) { up.uniforms.t.value = glow[i].texture; up.uniforms.d.value.set(0.5 / glow[i].width, 0.5 / glow[i].height); draw(up, glow[i - 1]) }
		print.uniforms.night.value = night; print.uniforms.wide.value = camera.aspect
		draw(print, null)
		renderer.autoClear = clear; renderer.shadowMap.autoUpdate = shadows
	}
	return { render }
}
