import { describe, expect, it } from 'vitest'
import { EXACT_CONFIDENCE, findBestMatch, getConfidence, MIN_CONFIDENCE } from '../match.ts'
import type { LyricsSongMetadata } from '../types.ts'

const query = { title: 'Lantern', artist: 'The Harbors', album: 'Tides', durationSeconds: 200 }
const song = { title: 'Lantern', artists: ['The Harbors'], durationSeconds: 200 }
const rate = (found: LyricsSongMetadata, changes = {}) =>
	getConfidence({ ...query, ...changes }, { ...song, ...found })

describe('getConfidence', () => {
	it.each<[string, LyricsSongMetadata, object]>([
		['the same song', {}, {}],
		['case, accents and punctuation', { title: 'LÁNTERN!', artists: ['harbors'] }, {}],
		['a remaster', { title: 'Lantern - Remastered 2011' }, {}],
		['a radio edit', { title: 'Lantern (Radio Edit)' }, {}],
		['a featured artist in the title', { title: 'Lantern (feat. Mira)' }, {}],
		['a featured artist in the credit', { artists: ['The Harbors & Mira'] }, {}],
		['another name in brackets', { title: '灯 (Lantern)' }, {}],
		['a slightly different length', { durationSeconds: 203 }, {}],
		['an unknown length', { durationSeconds: undefined }, {}],
	])('accepts %s', (_name, found, changes) => {
		expect(rate(found, changes)).toBeGreaterThanOrEqual(EXACT_CONFIDENCE)
	})

	it.each<[string, LyricsSongMetadata, object]>([
		['another artist', { artists: ['Someone Else'] }, {}],
		['another song', { title: 'Lighthouse' }, {}],
		['a longer title with the same words', { title: 'Lantern in the Storm' }, {}],
		['a live version', { title: 'Lantern (Live at the Pier)' }, {}],
		['a remix', { title: 'Lantern - Mira Remix' }, {}],
		['an instrumental', { title: 'Lantern (Instrumental)' }, {}],
		['the usual version of a remix', {}, { title: 'Lantern (Mira Remix)' }],
		['a version of another length', { durationSeconds: 260 }, {}],
		['the title alone', { durationSeconds: undefined, artists: undefined }, {}],
	])('refuses %s', (_name, found, changes) => {
		expect(rate(found, changes)).toBeLessThan(MIN_CONFIDENCE)
	})

	it('does not take words of a title for a version', () => {
		const live = { title: 'Live Lantern' }

		expect(rate(live, live)).toBeGreaterThanOrEqual(EXACT_CONFIDENCE)
	})

	it('trusts the same ISRC in any notation', () => {
		expect(rate({ title: 'Other', isrc: 'us-abc-12-34567' }, { isrc: 'USABC1234567' })).toBe(1)
	})

	it('compares titles without letters', () => {
		expect(rate({ title: '...' }, { title: '...' })).toBeGreaterThanOrEqual(EXACT_CONFIDENCE)
		expect(rate({ title: '???' }, { title: '...' })).toBe(0)
	})
})

describe('findBestMatch', () => {
	it('prefers the better match to the first one', () => {
		const candidates = [
			{ ...song, title: 'Lantern (Live)' },
			{ ...song, durationSeconds: 208 },
			{ ...song, album: 'Tides' },
		]

		expect(findBestMatch(query, candidates, (found) => found)?.candidate).toBe(candidates[2])
		expect(findBestMatch(query, candidates.slice(0, 1), (found) => found)).toBeUndefined()
	})

	it('prefers the clean version when it is the one that plays', () => {
		const candidates = [
			{ ...song, isExplicit: true },
			{ ...song, isExplicit: false },
		]
		const clean = { ...query, title: 'Lantern (Clean)' }

		expect(findBestMatch(clean, candidates, (found) => found)?.candidate).toBe(candidates[1])
	})
})
