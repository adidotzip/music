import { type StringOrUnknownItem, UNKNOWN_ITEM } from './entities.ts'

/**
 * Tags, YouTube Music and iTunes write the same artist or album differently. Records are
 * therefore matched by these keys, while their names stay as they were found.
 */

const COMBINING_MARKS = /[\u0300-\u036f]/g
const AMPERSAND = /\s+[&+]\s+|&/g
const APOSTROPHES = /['’‘`´]/g
/** Symbols stay, as they can be all that tells albums such as "÷" and "×" apart. */
const SEPARATORS = /[\p{P}\s]+/gu
/** Channels that YouTube creates for the songs of an artist. */
const CHANNEL_SUFFIX = /\s+-\s+topic$|\s*vevo$/i
/** iTunes adds it to the names of short releases, YouTube Music does not. */
const RELEASE_SUFFIX = /\s+-\s+(?:single|ep)$/i
const FEATURED = /\s*[([]?\s*(?<![\p{L}\p{N}])(?:feat\.?|ft\.?|featuring)\s+/iu
const CLOSING_BRACKETS = /[\s)\]]+$/

const createKey = (name: string): string => {
	const folded = name
		.normalize('NFKD')
		.replace(COMBINING_MARKS, '')
		.normalize('NFC')
		.toLowerCase()
		.trim()
	const key = folded
		.replace(AMPERSAND, ' and ')
		.replace(APOSTROPHES, '')
		.replace(SEPARATORS, ' ')
		.trim()

	// Names such as "???" consist of nothing else.
	return key || folded
}

const withoutChannelSuffix = (name: string): string =>
	name.replace(CHANNEL_SUFFIX, '').trim() || name.trim()

export const getArtistKey = (name: StringOrUnknownItem): string =>
	name === UNKNOWN_ITEM ? UNKNOWN_ITEM : createKey(withoutChannelSuffix(name))

export const getAlbumKey = (name: StringOrUnknownItem): string =>
	name === UNKNOWN_ITEM ? UNKNOWN_ITEM : createKey(name.replace(RELEASE_SUFFIX, ''))

export interface ArtistCredit {
	key: string
	name: string
}

/** Everyone who takes part in a song, once each. Guests may be named in the same tag. */
export const getArtistCredits = (artists: readonly StringOrUnknownItem[]): ArtistCredit[] => {
	const credits = new Map<string, ArtistCredit>()
	for (const artist of artists) {
		if (artist === UNKNOWN_ITEM) {
			continue
		}

		const parts = artist.split(FEATURED)
		const names = parts[0]?.trim()
			? parts.map((part, index) => (index > 0 ? part.replace(CLOSING_BRACKETS, '') : part))
			: [artist]
		for (const part of names) {
			const name = withoutChannelSuffix(part)
			const key = getArtistKey(name)
			if (key && !credits.has(key)) {
				credits.set(key, { key, name })
			}
		}
	}

	return [...credits.values()]
}

const GOOGLE_IMAGE_OPTIONS = /=[\w-]+$/
const APPLE_IMAGE_FILE = /\/[^/]*$/

/** The same for every size of an online cover. */
export const getCoverKey = (url: string): string =>
	url.includes('mzstatic.com')
		? url.replace(APPLE_IMAGE_FILE, '')
		: url.replace(GOOGLE_IMAGE_OPTIONS, '')
