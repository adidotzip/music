import { normalizeSongArtist, normalizeSongTitle, splitArtistCredit } from '../song.ts'
import type { LyricsQuery, LyricsSongMetadata } from './types.ts'

/** Below this it is more likely another song than the same one described differently. */
export const MIN_CONFIDENCE = 0.7
/** From here on it is taken for exactly this recording. */
export const EXACT_CONFIDENCE = 0.85
/** The service did not say what it found, but searched by title, artist and length itself. */
const UNVERIFIED_CONFIDENCE = EXACT_CONFIDENCE

const TITLE_WEIGHT = 0.45
const ARTIST_WEIGHT = 0.35
const DURATION_WEIGHT = 0.2
const ALBUM_BONUS = 0.05
const EXPLICIT_PENALTY = 0.05
const PARTIAL_ARTIST_SCORE = 0.8
const ALTERNATIVE_TITLE_SCORE = 0.95
/** Trimmed silence and different encoders explain this much. */
const SAME_DURATION_SECONDS = 2
/** Lyrics of a version that differs this much do not fit anymore. */
const MAX_DURATION_DIFFERENCE_SECONDS = 15

const BRACKETED = /[([]([^)\]]*)[)\]]/g
const DASH_SUFFIX = /\s[-–—]\s(.+)$/
const FEATURED = /\b(?:feat|ft|featuring|with)\b\.?\s*(.*)$/i
const COLLABORATION = /\s+(?:&|x|×|and|vs\.?)\s+|\s*[,;/]\s*|\s+(?:feat|ft|featuring)\.?\s+/i
const LEADING_ARTICLE = /^the /
const CLEAN = /\b(?:clean|censored)\b/i
const EXPLICIT = /\b(?:explicit|uncensored|dirty)\b/i
const ISRC_SEPARATORS = /[\s-]/g

/** Versions of a song that are timed or sung differently. Remasters are not among them. */
const VERSIONS: readonly [name: string, pattern: RegExp][] = [
	['live', /\b(?:live|unplugged|concert)\b/i],
	['remix', /\b(?:remix|rmx|mix|bootleg|edit|rework|flip|mashup)\b/i],
	['acoustic', /\b(?:acoustic|piano|stripped|orchestral)\b/i],
	['instrumental', /\b(?:instrumental|karaoke|backing track|off vocal)\b/i],
	['cover', /\b(?:cover|tribute)\b/i],
	['demo', /\bdemo\b/i],
	['slowed', /\b(?:slowed|reverb|chopped)\b/i],
	['sped up', /\b(?:sped up|speed up|nightcore)\b/i],
	['extended', /\bextended\b/i],
	['a cappella', /\b(?:a ?cappella|acapella)\b/i],
]
/** These name the usual version. */
const NEUTRAL_EDIT = /\b(?:radio edit|single edit|album mix|original mix|stereo mix|mono mix)\b/gi

const getQualifiers = (title: string): string[] => {
	const brackets = [...title.matchAll(BRACKETED)].map(([, content = '']) => content)
	const suffix = DASH_SUFFIX.exec(title.replace(BRACKETED, ' '))?.[1]

	return suffix ? [...brackets, suffix] : brackets
}

/** Only what qualifies the title counts, `Live Forever` is no live version. */
const getVersions = (title: string): string => {
	const qualifiers = getQualifiers(title).join(' ').replace(NEUTRAL_EDIT, '')

	return VERSIONS.filter(([, pattern]) => pattern.test(qualifiers))
		.map(([name]) => name)
		.join()
}

/** Whether the title names the censored or the explicit version. */
const getRating = (title: string): boolean | undefined => {
	const qualifiers = getQualifiers(title).join(' ')
	if (CLEAN.test(qualifiers)) {
		return false
	}

	return EXPLICIT.test(qualifiers) ? true : undefined
}

const normalizeTitle = (title: string): string =>
	// Titles like `(?)` or `...` have nothing else to compare.
	normalizeSongTitle(title) || title.normalize('NFKC').trim().toLowerCase()

/** The title without what qualifies it, and what is in brackets, often its other name. */
const getTitleForms = (title: string): { main: Set<string>; alternative: Set<string> } => {
	const withoutBrackets = title.replace(BRACKETED, ' ')
	const withoutSuffix = withoutBrackets.replace(DASH_SUFFIX, '').replace(FEATURED, '')
	const main = [title, withoutSuffix].map(normalizeTitle)
	const alternative = getQualifiers(title)
		.filter((part) => !FEATURED.test(part))
		.map((part) => normalizeSongTitle(part))

	return {
		main: new Set(main.filter(Boolean)),
		alternative: new Set(alternative.filter(Boolean)),
	}
}

const isSharing = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => !a.isDisjointFrom(b)

const getSimilarity = (a: string, b: string): number => {
	const wordsA = new Set(a.split(' '))
	const wordsB = new Set(b.split(' '))

	return (2 * wordsA.intersection(wordsB).size) / (wordsA.size + wordsB.size)
}

const scoreTitle = (wanted: string, found: string): number => {
	const a = getTitleForms(wanted)
	const b = getTitleForms(found)
	if (isSharing(a.main, b.main)) {
		return 1
	}

	if (isSharing(a.main, b.alternative) || isSharing(a.alternative, b.main)) {
		return ALTERNATIVE_TITLE_SCORE
	}

	const [mainA = ''] = a.main
	const [mainB = ''] = b.main
	const similarity = getSimilarity(mainA, mainB)

	// `One` and `One More Time` share words, but are different songs.
	return similarity >= 0.75 ? similarity * 0.9 : 0
}

const normalizeArtist = (artist: string): string =>
	normalizeSongArtist(artist).replace(LEADING_ARTICLE, '') || artist.trim().toLowerCase()

const getArtistNames = (artists: readonly string[], title: string): string[] => {
	const featured = [title, ...artists].flatMap((text) => {
		const names = FEATURED.exec(text.replaceAll(/[()[\]]/g, ' '))?.[1]

		return names ? names.split(COLLABORATION) : []
	})
	// A credit can be one name with `&` in it or several, both are compared.
	const names = [
		...artists,
		...artists.flatMap((artist) => artist.split(COLLABORATION)),
		...featured,
	]

	return [...new Set(names.map(normalizeArtist).filter(Boolean))]
}

const scoreArtists = (
	wanted: readonly string[],
	found: readonly string[],
	wantedTitle: string,
	foundTitle: string,
): number => {
	const namesA = getArtistNames(wanted, wantedTitle)
	const namesB = new Set(getArtistNames(found, foundTitle))
	const [primary] = namesA
	if (primary !== undefined && namesB.has(primary)) {
		return 1
	}

	return namesA.some((name) => namesB.has(name)) ? PARTIAL_ARTIST_SCORE : 0
}

const scoreDuration = (wanted: number, found: number): number => {
	const difference = Math.abs(wanted - found)
	if (difference <= SAME_DURATION_SECONDS) {
		return 1
	}

	return Math.max(
		0,
		1 -
			(difference - SAME_DURATION_SECONDS) /
				(MAX_DURATION_DIFFERENCE_SECONDS - SAME_DURATION_SECONDS),
	)
}

export const normalizeIsrc = (isrc: string): string =>
	isrc.replace(ISRC_SEPARATORS, '').toUpperCase()

export const getQueryArtists = ({ artist, artists }: LyricsQuery): readonly string[] => {
	if (artists?.length) {
		return artists
	}

	return splitArtistCredit(artist)
}

/**
 * How certain it is that the metadata describes the wanted song, from 0 to 1. Details that one
 * side does not know neither help nor hurt, but at least title and artist have to agree.
 */
export const getConfidence = (query: LyricsQuery, found: LyricsSongMetadata): number => {
	if (query.isrc && found.isrc && normalizeIsrc(query.isrc) === normalizeIsrc(found.isrc)) {
		return 1
	}

	if (!found.title) {
		return UNVERIFIED_CONFIDENCE
	}

	const title = scoreTitle(query.title, found.title)
	if (title === 0 || getVersions(query.title) !== getVersions(found.title)) {
		return 0
	}

	const queryArtists = getQueryArtists(query)
	const areArtistsKnown = queryArtists.length > 0 && Boolean(found.artists?.length)
	const artist = areArtistsKnown
		? scoreArtists(queryArtists, found.artists ?? [], query.title, found.title)
		: undefined
	if (artist === 0) {
		return 0
	}

	const isDurationKnown = query.durationSeconds > 0 && Boolean(found.durationSeconds)
	const duration = isDurationKnown
		? scoreDuration(query.durationSeconds, found.durationSeconds ?? 0)
		: undefined
	if (duration === 0) {
		return 0
	}

	// Many songs share a title, so without the artist only the length can confirm it.
	if (artist === undefined && duration === undefined) {
		return 0
	}

	const parts = [
		[title, TITLE_WEIGHT],
		[artist, ARTIST_WEIGHT],
		[duration, DURATION_WEIGHT],
	] as const
	let score = 0
	let weight = 0
	for (const [value, partWeight] of parts) {
		if (value !== undefined) {
			score += value * partWeight
			weight += partWeight
		}
	}
	score /= weight
	// What is missing leaves room for doubt.
	score -= (1 - weight) * 0.25
	if (query.album && found.album && normalizeTitle(query.album) === normalizeTitle(found.album)) {
		score += ALBUM_BONUS
	}
	const rating = getRating(query.title)
	const foundRating = getRating(found.title) ?? found.isExplicit
	if (rating !== undefined && foundRating !== undefined && rating !== foundRating) {
		score -= EXPLICIT_PENALTY
	}

	return Math.min(1, Math.max(0, score))
}

/** Picks the best description of the wanted song, undefined when none fits well enough. */
export const findBestMatch = <T>(
	query: LyricsQuery,
	candidates: readonly T[],
	getMetadata: (candidate: T) => LyricsSongMetadata,
): { candidate: T; confidence: number } | undefined => {
	let best: { candidate: T; confidence: number } | undefined
	for (const candidate of candidates) {
		const confidence = getConfidence(query, getMetadata(candidate))
		if (confidence >= MIN_CONFIDENCE && confidence > (best?.confidence ?? 0)) {
			best = { candidate, confidence }
		}
	}

	return best
}
