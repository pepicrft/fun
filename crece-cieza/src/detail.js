import * as THREE from 'three'
import { clamp, HALF } from './land.js'
import { shared } from './materials.js'

const TILE = 250, COUNT = 16, WINDOW = 4 // metres per tile, tiles per side of the map and of the texture

/** Keeps the sharp photo of the square kilometre in view. Tile (i, j) always lives at (i % 4, j % 4), so moving only replaces what left. */
export class Detail {
	constructor(renderer, size) {
		this.renderer = renderer
		this.size = size / WINDOW
		const t = (this.texture = new THREE.FramebufferTexture(size, size))
		t.colorSpace = THREE.SRGBColorSpace
		t.wrapS = t.wrapT = THREE.RepeatWrapping
		t.magFilter = THREE.LinearFilter
		t.minFilter = THREE.LinearMipmapLinearFilter
		t.generateMipmaps = true
		t.anisotropy = 8
		t.needsUpdate = true
		renderer.initTexture(t)
		shared.uDetail.value = t
		this.slots = shared.uSlots.value
		this.loading = new Map()
		this.ready = []
	}

	update(x, z, distance, dt) {
		for (const s of this.slots) if (s.z > 0) s.z = Math.min(1, s.z + dt * 3)
		for (const tile of this.ready.splice(0, 2)) this.place(tile)
		if (distance > 3000) return
		const i0 = clamp(Math.round((x + HALF) / TILE) - 2, 0, COUNT - WINDOW), j0 = clamp(Math.round((z + HALF) / TILE) - 2, 0, COUNT - WINDOW)
		this.wanted = (i, j) => i >= i0 && i < i0 + WINDOW && j >= j0 && j < j0 + WINDOW
		const missing = []
		for (let j = j0; j < j0 + WINDOW; j++) for (let i = i0; i < i0 + WINDOW; i++) {
			const s = this.slots[(j % WINDOW) * WINDOW + (i % WINDOW)]
			if ((s.x !== i || s.y !== j) && !this.loading.has(i + '-' + j)) missing.push([Math.hypot((i + 0.5) * TILE - HALF - x, (j + 0.5) * TILE - HALF - z), i, j])
		}
		missing.sort((a, b) => a[0] - b[0])
		for (const [, i, j] of missing.slice(0, 5 - this.loading.size)) this.load(i, j)
	}

	async load(i, j) {
		const key = i + '-' + j
		this.loading.set(key, true)
		try {
			const res = await fetch(`detalle/${key}.webp`)
			if (!res.ok) throw new Error(key + ': ' + res.status)
			const image = await createImageBitmap(await res.blob(), { resizeWidth: this.size, resizeHeight: this.size, resizeQuality: 'high' })
			this.ready.push({ i, j, image })
			this.loading.delete(key)
		} catch (e) {
			// The base photo is still there. Try again in a while, not on every frame.
			console.warn('detalle', e)
			setTimeout(() => this.loading.delete(key), 8000)
		}
	}

	place({ i, j, image }) {
		if (this.wanted(i, j)) {
			const source = new THREE.Texture(image)
			source.colorSpace = THREE.SRGBColorSpace
			source.flipY = false
			source.generateMipmaps = false
			source.minFilter = THREE.LinearFilter
			source.needsUpdate = true
			const u = i % WINDOW, v = j % WINDOW
			this.renderer.copyTextureToTexture(source, this.texture, null, new THREE.Vector2(u * this.size, v * this.size))
			source.dispose()
			this.slots[v * WINDOW + u].set(i, j, 0.01)
		}
		image.close()
	}
}
