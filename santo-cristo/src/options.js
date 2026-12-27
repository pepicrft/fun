const pick = (key, label, options) => ({ type: 'pick', key, label, options: Object.entries(options).map(([value, l]) => ({ value, label: l })) })
const color = (key, label, options) => ({ ...pick(key, label, options), type: 'color' })
const range = (key, label, min, max, low, high) => ({ type: 'range', key, label, min, max, low, high })

export const TABS = [
	{ id: 'pelo', label: 'Cabello', view: 'rostro', controls: [
		pick('pelo', 'Peinado', { talla: 'De la talla', larga: 'Melena larga', rizado: 'Rizado', recogido: 'Recogido', corto: 'Corto' }),
		color('peloColor', 'Color', { '#3b1d0f': 'Castaño de la talla', '#0d0907': 'Negro', '#5a3219': 'Castaño', '#7a3d1a': 'Cobrizo', '#a8783f': 'Rubio', '#8d8780': 'Canoso' }),
		range('peloLargo', 'Largo', 0.6, 1.5, 'Corto', 'Largo'), range('peloOnda', 'Onda', 0, 2, 'Liso', 'Ondulado'), range('peloVolumen', 'Volumen', 0.7, 1.7, 'Ceñido', 'Abundante')
	] },
	{ id: 'rostro', label: 'Rostro', view: 'rostro', controls: [
		pick('barba', 'Barba', { talla: 'Bífida', corta: 'Corta', larga: 'Larga', no: 'Sin barba' }),
		pick('corona', 'Corona de espinas', { natural: 'Natural', oro: 'Dorada', plata: 'Plateada', no: 'Sin corona' })
	] },
	{ id: 'torso', label: 'Torso', view: 'torso', controls: [
		range('complexion', 'Complexión', -1, 1, 'Enjuta', 'Fuerte'),
		color('piel', 'Policromía', { '#b8956b': 'De la talla', '#dcb892': 'Clara', '#b17f50': 'Tostada', '#8a5a36': 'Morena', '#5c3823': 'Oscura', '#d8d0bd': 'Marfil' }),
		range('sangre', 'Sangre', 0, 1, 'Ninguna', 'Intensa'), range('patina', 'Pátina', 0, 1, 'Restaurada', 'Antigua'), range('barniz', 'Barniz', 0, 1, 'Mate', 'Brillante')
	] },
	{ id: 'falda', label: 'Falda', view: 'falda', controls: [
		pick('bordado', 'Bordado', { arbol: 'Árbol de la vida', custodia: 'Custodia', cenefa: 'Cenefa', liso: 'Liso' }),
		color('telaColor', 'Color', { '#6d0614': 'Granate', '#3a1260': 'Morado', '#ece4d2': 'Marfil', '#0b3a26': 'Verde', '#10224f': 'Azul', '#0c0a0d': 'Negro', '#d98a9c': 'Flor de melocotón' }),
		pick('tela', 'Tejido', { velvet: 'Terciopelo', satin: 'Raso', linen: 'Lino' }),
		color('hilo', 'Hilo y flecos', { '#e6b659': 'Oro', '#c9ccd2': 'Plata', '#b5673c': 'Cobre' }),
		range('faldaLargo', 'Largo', 0.8, 1.35, 'Corta', 'Larga'), range('faldaVuelo', 'Vuelo', 0, 1.2, 'Recta', 'Amplia'),
		pick('flecos', 'Flecos', { si: 'Con flecos', no: 'Sin flecos' })
	] },
	{ id: 'cruz', label: 'Cruz', view: 'cruz', controls: [
		pick('cruz', 'Cruz', { oro: 'Dorada', madera: 'Madera', plata: 'Plata' }),
		pick('rafaga', 'Ráfaga', { oro: 'Dorada', plata: 'Plateada', no: 'Sin ráfaga' }),
		pick('encaje', 'Paño de encaje', { '#fffaf0': 'Blanco', '#d9c39a': 'Crudo', '#0b0a0c': 'Negro', no: 'Sin paño' }),
		pick('cordones', 'Cordones', { si: 'Con cordones', no: 'Sin cordones' })
	] },
	{ id: 'trono', label: 'Trono', view: 'todo', controls: [
		pick('trono', 'Trono', { si: 'Con trono', no: 'Sin trono' }),
		pick('flores', 'Flores', { rosas: 'Rosas rojas', blancas: 'Rosas blancas', lirios: 'Lirios amarillos', moradas: 'Lirios morados', melocoton: 'Flor de melocotón', no: 'Sin flores' }),
		color('tulipas', 'Tulipas', { '#c4122f': 'Rojas', '#f1e6d2': 'Blancas', '#6b2bb0': 'Moradas', '#e39a2d': 'Ámbar' }),
		pick('luces', 'Luces', { si: 'Encendidas', no: 'Apagadas' })
	] },
	{ id: 'escena', label: 'Lugar', view: 'todo', controls: [
		pick('escena', 'Lugar', { calle: 'Plaza de día', noche: 'Calle de noche', templo: 'Templo', estudio: 'Fondo negro' })
	] }
]

export const DEFAULTS = {
	pelo: 'talla', peloColor: '#3b1d0f', peloLargo: 1, peloOnda: 1, peloVolumen: 1, barba: 'talla', corona: 'natural',
	complexion: 0, piel: '#b8956b', sangre: 0.75, patina: 0.5, barniz: 0.5,
	bordado: 'arbol', telaColor: '#6d0614', tela: 'velvet', hilo: '#e6b659', faldaLargo: 1, faldaVuelo: 0.55, flecos: 'si',
	cruz: 'oro', rafaga: 'oro', encaje: '#fffaf0', cordones: 'si', trono: 'si', flores: 'rosas', tulipas: '#c4122f', luces: 'no', escena: 'calle'
}

export const PRESETS = [
	{ label: 'Santo Cristo', set: {} },
	{ label: 'Viernes Santo', set: { telaColor: '#3a1260', flores: 'moradas', escena: 'noche', luces: 'si' } },
	{ label: 'Nipis de Manila', set: { telaColor: '#ece4d2', tela: 'linen', bordado: 'cenefa', flores: 'blancas', tulipas: '#f1e6d2', escena: 'templo' } },
	{ label: 'Floración', set: { telaColor: '#d98a9c', tela: 'satin', flores: 'melocoton', tulipas: '#f1e6d2' } },
	{ label: 'Luto', set: { telaColor: '#0c0a0d', hilo: '#c9ccd2', bordado: 'custodia', cruz: 'madera', rafaga: 'plata', encaje: '#0b0a0c', flores: 'blancas', tulipas: '#f1e6d2', luces: 'si', escena: 'estudio' } }
]

const CONTROLS = Object.fromEntries(TABS.flatMap((t) => t.controls).map((c) => [c.key, c]))

export function encode(state) {
	const q = new URLSearchParams()
	for (const k in DEFAULTS) if (state[k] !== DEFAULTS[k]) q.set(k, typeof state[k] === 'number' ? +state[k].toFixed(2) : state[k])
	return q.toString()
}

export function decode(hash) {
	const state = { ...DEFAULTS }
	for (const [k, v] of new URLSearchParams(hash.replace(/^#/, ''))) {
		const c = CONTROLS[k]
		if (!c) continue
		if (c.type === 'range') { const n = parseFloat(v); if (Number.isFinite(n)) state[k] = Math.min(c.max, Math.max(c.min, n)) }
		else if (c.options.some((o) => o.value === v) || (c.type === 'color' && /^#[0-9a-f]{6}$/i.test(v))) state[k] = v
	}
	return state
}

export function shuffle(state) {
	const next = { ...state }, any = (a) => a[Math.floor(Math.random() * a.length)]
	for (const c of Object.values(CONTROLS)) {
		if (['trono', 'cordones', 'flecos', 'escena', 'luces'].includes(c.key)) continue
		if (c.type === 'range') next[c.key] = c.min + (c.max - c.min) * (0.2 + 0.6 * Math.random())
		else next[c.key] = any(c.options.filter((o) => o.value !== 'no')).value
	}
	return next
}
