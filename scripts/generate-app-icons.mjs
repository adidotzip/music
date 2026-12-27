import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Resvg } from '@resvg/resvg-js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const iconSet = resolve(root, 'ios icons/music.icon')
const assets = resolve(iconSet, 'Assets')
const output = resolve(root, 'src-tauri/icons')
const webOutput = resolve(root, 'static/icons')
const definition = JSON.parse(await readFile(resolve(iconSet, 'icon.json'), 'utf8'))
const layers = definition.groups?.[0]?.layers

if (!Array.isArray(layers) || layers.length === 0) {
	throw new Error('The iOS music.icon set does not contain any artwork layers.')
}

const inner = (svg, name) => {
	const start = svg.indexOf('>')
	const end = svg.lastIndexOf('</svg>')
	if (start < 0 || end <= start) {
		throw new Error(`Could not parse ${name}`)
	}
	return svg.slice(start + 1, end)
}

const renderedLayers = await Promise.all(
	[...layers].reverse().map(async (layer, index) => {
		const name = layer['image-name']
		if (!name) {
			throw new Error('An icon layer is missing its image-name.')
		}
		const svg = await readFile(resolve(assets, name), 'utf8')
		const scale = layer.position?.scale ?? 1
		const [x = 0, y = 0] = layer.position?.['translation-in-points'] ?? [0, 0]
		const transform = `translate(750 750) translate(${x} ${y}) scale(${scale}) translate(-750 -750)`
		const id = `icon-layer-${index}`
		const artwork = `<g id="${id}" tra¶»§q«^