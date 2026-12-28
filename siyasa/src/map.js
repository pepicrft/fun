/** A round map that turns with you, drawn from the same data you walk on. */
export function createMap(place, info, canvas) {
	const far = info.land.at(-1), K = 1.6, F = 5, g = info.grid
	const wide = Object.assign(document.createElement('canvas'), { width: (far.w - 1) * far.r * K, height: (far.h - 1) * far.r * K }), a = wide.getContext('2d')
	a.fillStyle = '#b79c72'; a.fillRect(0, 0, wide.width, wide.height)
	// Hill shading from the west.
	const im = a.getImageData(0, 0, wide.width, wide.height)
	for (let j = 0; j < im.height; j += 2) for (let i = 0; i < im.width; i += 2) {
		const x = far.x + i / K, z = far.z + j / K, s = Math.max(-1, Math.min(1, (place.landHeight(x + 4, z + 3) - place.landHeight(x - 4, z - 3)) / 7)) * 42
		for (const o of [0, 4, im.width * 4, im.width * 4 + 4]) { const k = (j * im.width + i) * 4 + o; im.data[k] += s; im.data[k + 1] += s; im.data[k + 2] += s }
	}
	a.putImageData(im, 0, 0); a.setTransform(K, 0, 0, K, -far.x * K, -far.z * K)
	const line = (c, pts, color, w) => { c.strokeStyle = color; c.lineWidth = w; c.lineJoin = c.lineCap = 'round'; c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p))); c.stroke() }
	line(a, info.road, '#e6d2a4', 3.4); line(a, info.trail, '#e6d2a4', 2.4)
	a.fillStyle = '#6e4a30'
	for (const p of info.solids) { a.beginPath(); p.forEach((q, i) => (i ? a.lineTo(...q) : a.moveTo(...q))); a.fill() }
	const near = Object.assign(document.createElement('canvas'), { width: g.w * g.r * F, height: g.h * g.r * F }), b = near.getContext('2d'), px = b.createImageData(near.width, near.height)
	for (let j = 0; j < px.height; j++) for (let i = 0; i < px.width; i++) {
		const x = g.x + (i + 0.5) / F, z = g.z + (j + 0.5) / F, r = info.rooms[place.room(x, z)], wall = place.clear(x, z) < 0.1, c = wall ? [84, 53, 34] : r.k === 'fuera' ? null : r.k === 'calle' || r.k === 'cobertizo' ? [240, 224, 186] : r.k === 'patio' || r.k === 'corral' ? [216, 186, 134] : [172, 122, 82]
		if (c) px.data.set([...c, 255], (j * px.width + i) * 4)
	}
	b.putImageData(px, 0, 0)
	const ctx = canvas.getContext('2d')

	function draw(x, z, yaw, route, span = 34) {
		const d = Math.min(2, devicePixelRatio), size = Math.round(canvas.clientWidth * d)
		if (!size) return
		if (canvas.width !== size) canvas.width = canvas.height = size
		const k = size / 2 / span
		ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#8f7650'; ctx.fillRect(0, 0, size, size)
		ctx.translate(size / 2, size * 0.58); ctx.rotate(yaw); ctx.scale(k, k); ctx.translate(-x, -z)
		ctx.drawImage(wide, far.x, far.z, wide.width / K, wide.height / K); ctx.drawImage(near, g.x, g.z, g.w * g.r, g.h * g.r)
		if (route) line(ctx, route, '#f5b729', 5 / k * d * 0.7)
		// The castle is always on the map, at the rim when it is far away.
		const [lx, lz] = info.look, dx = lx - x, dz = lz - z, l = Math.hypot(dx, dz), m = Math.min(1, span * 0.8 / l)
		ctx.translate(x + dx * m, z + dz * m); ctx.rotate(-yaw); const u = (d * 1.0) / k
		ctx.fillStyle = '#f5b729'; ctx.strokeStyle = '#3a2413'; ctx.lineWidth = 1.5 * u; ctx.beginPath()
		for (const [i, j] of [[-6, 6], [-6, -6], [-3, -6], [-3, -3], [-1.5, -3], [-1.5, -6], [1.5, -6], [1.5, -3], [3, -3], [3, -6], [6, -6], [6, 6]]) ctx.lineTo(i * u, j * u)
		ctx.closePath(); ctx.stroke(); ctx.fill()
		ctx.setTransform(d, 0, 0, d, size / 2, size * 0.58); ctx.fillStyle = '#fff'; ctx.strokeStyle = '#3a2413'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, -8); ctx.lineTo(6, 7); ctx.lineTo(0, 3.5); ctx.lineTo(-6, 7); ctx.closePath(); ctx.stroke(); ctx.fill()
	}
	return { draw }
}
