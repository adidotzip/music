import { describe, expect, it } from 'vitest'
import { UNKNOWN_ITEM } from '../entities.ts'
import { getAlbumKey, getArtistCredits, getArtistKey, getCoverKey } from '../identity.ts'

describe('getArtistKey', () => {
	it.each([
		['Beyoncé', 'beyonce'],
		['Queen - Topic', 'Queen'],
		['QueenVEVO', 'queen'],
		['Simon & Garfunkel', 'Simon and Garfunkel'],
		['Florence + The Machine', 'Florence & the Machine'],
		['JAY‐Z', 'Jay Z'],
		['Guns N’ Roses', "Guns N' Roses"],
		['ＹＯＡＳＯＢＩ', 'YOASOBI'],
	])('matches "%s" with "%s"', (a, b) => {
		expect(getArtistKey(a)).toBe(getArtistKey(b))
	})

	it.each([
		['ばか', 'はか'],
		['The Band', 'Band'],
		['???', '!!!'],
	])('tells "%s" from "%s"', (a, b) => {
		expect(getArtistKey(a)).not.toBe(getArtistKey(b))
	})

	it('keeps unknown artists apart from any name', () => {
		expect(getArtistKey(UNKNOWN_ITEM)).toBe(UNKNOWN_ITEM)
		expect(getArtistKey('unknown')).not.toBe(UNKNOWN_ITEM)
	})
})

describe('getAlbumKey', () => {
	it('ignores what iTunes adds to the names of short releases', () => {
		expect(getAlbumKey('Stay - Single')).toBe(getAlbumKey('STAY'))
		expect(getAlbumKey('Four - EP')).toBe(getAlbumKey('Four'))
	})

	it('tells editions and names made of symbols apart', () => {
		expect(getAlbumKey('1989')).not.toBe(getAlbumKey('1989 (Deluxe)'))
		expect(getAlbumKey('÷ (Deluxe)')).not.toBe(getAlbumKey('= (Deluxe)'))
	})
})

describe('getArtistCredits', () => {
	const getNames = (artists: string[]) => getArtistCredits(artists).map(({ name }) => name)

	it('separates guests and lists everyone once', () => {
		expect(getNames(['Drake feat. Rihanna'])).toEqual(['Drake', 'Rihanna'])
		expect(getNames(['Drake (ft. Rihanna)', 'RIHANNA'])).toEqual(['Drake', 'Rihanna'])
		expect(getNames(['Queen - Topic', 'Queen'])).toEqual(['Queen'])
	})

	it('leaves names alone that only look alike', () => {
		expect(getNames(['Little Feat', 'Daft Punk', 'Ft. Minor'])).toEqual([
			'Little Feat',
			'Daft Punk',
			'Ft. Minor',
		])
	})

	it('has nobody to name for unknown artists', () => {
		expect(getArtistCredits([UNKNOWN_ITEM, ''])).toEqual([])
	})
})

describe('getCoverKey', () => {
	it('is the same for every size', () => {
		expect(getCoverKey('https://lh3.googleusercontent.com/abc=w60-h60-l90-rj')).toBe(
			getCoverKey('https://lh3.googleusercontent.com/abc=w544-h544-l90-rj'),
		)
		expect(getCoverKey('https://is1-ssl.mzstatic.com/image/a.jpg/100x100bb.jpg')).toBe(
			getCoverKey('https://is1-ssl.mzstatic.com/image/a.jpg/600x600bb.jpg'),
		)
	})
})
