// The whole city travels in the link: seed, light, camera and strokes, not the buildings.
import { STYLES } from './city.js'

export const UNIT = 4 // metres between the points a stroke can use
const VERSION = 1, MAX_POINTS = 20000
const LIGHTS = ['dia', 'tarde', 'noche']

export function encode({ seed, light, view, strokes }) {
	const out = [VERSION, seed & 255, seed >> 8, LIGHTS.indexOf(light)]
	const num = (n) => { n = Math.round(n); n = n < 0 ? -n * 2 - 1 : n * 2; while (n > 127) { out.push((n & 127) | 128); n = Math.floor(n / 128) } out.push(n) }
	num(view.x); num(view.z); num(view.d); num(view.az * 100); num(view.pol * 100)
	for (const s of strokes) {
		out.push((s.style + 1) << 4 | s.level, s.r / 10)
		num(s.points.length)
		let x = 0, z = 0
		for (const p of s.points) { num(p.x / UNIT - x); num(p.z / UNIT - z); x = p.x / UNIT; z = p.z / UNIT }
	}
	return btoa(String.fromCharCode(...out.length < 60000 ? out : out.slice(0, 60000))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Returns null for anything that is not a complete, valid city. */
export function decode(text) {
	try {
		const bytes = Uint8Array.from(atob(text.replace(/^#/, '').replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
		let at = 4, total = 0
		const byte = () => { if (at >= bytes.length) throw new Error('short'); return bytes[at++] }
		const num = () => { let n = 0, k = 1, b; do { b = byte(); n += (b & 127) * k; k *= 128 } while (b > 127 && k < 2 ** 40); return n % 2 ? -(n + 1) / 2 : n / 2 }
		if (bytes[0] !== VERSION || !LIGHTS[bytes[3]]) return null
		const view = { x: num(), z: num(), d: num(), az: num() / 100, pol: num() / 100 }
		if (Math.hypot(view.x, view.z) > 6000 || view.d < 50 || view.d > 9000 || view.pol < 0 || view.pol > 3) return null
		const strokes = []
		while (at < bytes.length) {
			const head = byte(), r = byte() * 10, n = num(), style = (head >> 4) - 1, points = []
			if (style >= STYLES.length || r < 20 || r > 300 || n < 1 || (total += n) > MAX_POINTS) return null
			let x = 0, z = 0
			for (let i = 0; i < n; i++) {
				x += num(); z += num()
				if (Math.abs(x) > 1000 || Math.abs(z) > 1000) return null
				points.push({ x: x * UNIT, z: z * UNIT })
			}
			strokes.push({ style, level: head & 15, r, points })
		}
		return { seed: bytes[1] | bytes[2] << 8, light: LIGHTS[bytes[3]], view, strokes }
	} catch { return null }
}
