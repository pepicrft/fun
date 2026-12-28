/** Downloads a gzipped file made by tools/, reporting progress, and returns its header and bytes. */
export async function pack(url, size, onProgress) {
	const res = await fetch(url)
	if (!res.ok) throw new Error(`${url}: ${res.status}`)
	const reader = res.body.getReader(), chunks = []
	let got = 0
	for (;;) {
		const { done, value } = await reader.read()
		if (done) break
		chunks.push(value); got += value.length; onProgress?.(Math.min(1, got / size))
	}
	let blob = new Blob(chunks)
	const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer())
	// Some servers undo the gzip on the way. Only unpack when it is still packed.
	if (head[0] === 0x1f && head[1] === 0x8b) blob = await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).blob()
	const buf = await blob.arrayBuffer(), n = new Uint32Array(buf, 0, 1)[0]
	const info = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), base = 4 + n
	return { info, view: (Type, at, length) => new Type(buf, base + at, length) }
}

export function rng(seed) {
	let s = seed >>> 0
	return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}
