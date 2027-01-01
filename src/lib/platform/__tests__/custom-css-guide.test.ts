import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const PART = /data-part="([a-z-]+)"/g
const PART_ROW = /^\| ((?:`[a-z-]+`(?:, )?)+) \|/gm
const NAME = /`([a-z-]+)`/g

const names = (text: string, pattern: RegExp): string[] =>
	[...text.matchAll(pattern)].map(([, name = '']) => name)

it('documents exactly the parts that custom CSS can use', () => {
	const components = readdirSync('src', { recursive: true, encoding: 'utf8' })
		.filter((file) => file.endsWith('.svelte'))
		.flatMap((file) => names(readFileSync(`src/${file}`, 'utf8'), PART))
	const guide = readFileSync('CUSTOM_CSS.md', 'utf8')
	const section = guide.slice(guide.indexOf('\n## Parts'), guide.indexOf('\n## Pages and states'))
	const documented = names(section, PART_ROW).flatMap((row) => names(row, NAME))

	expect(documented.toSorted()).toEqual([...new Set(components)].toSorted())
})
