import { describe, expect, it } from 'vitest'
import type { InnerTubeRelease } from '#lib/discovery/innertube.ts'
import { getLatestRelease } from '../latest-release.ts'

const release = (id: string, year?: string): InnerTubeRelease => ({
	id,
	title: id,
	kind: 'album',
	year,
	thumbnail: '',
})

describe('getLatestRelease', () => {
	it.each([
		['the newest of both lists', ['2024'], ['2026', '2020'], 'album-0'],
		['the single when both are from the same year', ['2026'], ['2026'], 'single-0'],
		['the first of a year', ['2025', '2025'], [], 'single-0'],
		['nothing without years', [undefined], [undefined], undefined],
	])('picks %s', (_name, singles, albums, expected) => {
		const latest = getLatestRelease({
			singles: { items: singles.map((year, index) => release(`single-${index}`, year)) },
			albums: { items: albums.map((year, index) => release(`album-${index}`, year)) },
		})

		expect(latest?.id).toBe(expected)
	})
})
