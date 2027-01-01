import { hasOnlineCatalog } from '#lib/platform/desktop.ts'
import {
	getSpicyLyricsKeyStatus,
	invalidateSpicyLyricsKeyStatus,
} from '#lib/platform/spicy-lyrics-key.ts'
import { readUploadAttribution } from '../attribution.ts'
import { findBestMatch, getQueryArtists, normalizeIsrc } from '../match.ts'
import { asArray, asNumber, asObject, asString, type JsonObject } from '../read-json.ts'
import { LyricsRequestError, requestJson } from '../request.ts'
import { getSdkLyrics, searchSdkTracks } from '../spicy-lyrics-sdk.ts'
import type {
	LyricsLine,
	LyricsQuery,
	LyricsSongMetadata,
	LyricsWord,
	ProviderLyrics,
} from '../types.ts'
import {
	type LyricsProvider,
	normalizeLines,
	normalizeLyrics,
	toDurationParam,
} from './provider.ts'

/** The native side adds the key of the listener to requests to this host. */
const API_URL = 'https://api.spicylyrics.org/v1'
const MAX_RESULTS = 5
const TRUSTED_TIERS = new Set(['exact', 'likely'])
/** Contributors can withdraw their lyrics, so its terms do not allow to keep them any longer. */
const MAX_STORAGE_DAYS = 30
const COMMUNITY_SOURCE = 'spicy_lyrics'
/** Lyrics that did not come from the community, but were loaded through Spicy Lyrics. */
const CATALOG_NAMES: Record<string, string> = {
	apple_music: 'Spicy Lyrics (Apple Music)',
	unknown: 'Spicy Lyrics (unknown source)',
}

const toMs = (seconds: unknown, fallback = 0): number => {
	const value = asNumber(seconds)

	return value === undefined ? fallback : Math.round(value * 1000)
}

const readWords = (group: JsonObject): LyricsWord[] => {
	const groupStart = toMs(group.StartTime)
	const groupEnd = toMs(group.EndTime, groupStart)

	return asArray(group.Syllables).flatMap((entry) => {
		const syllable = asObject(entry)
		const text = asString(syllable.Text)
		// Words without times of their own would look as if they were synchronized.
		if (!text || asNumber(syllable.StartTime) === undefined) {
			return []
		}

		const startMs = toMs(syllable.StartTime)

		return [
			{
				text,
				startMs,
				endMs: Math.max(startMs, toMs(syllable.EndTime, groupEnd)),
				isPartOfWord: syllable.IsPartOfWord === true,
			},
		]
	})
}

const joinWords = (words: readonly LyricsWord[]): string =>
	words
		.map(({ text, isPartOfWord }) => (isPartOfWord ? text : `${text} `))
		.join('')
		.trim()

const readLine = (entry: unknown, isSyllableSynced: boolean): LyricsLine[] => {
	const vocal = asObject(entry)
	const lead = isSyllableSynced ? asObject(vocal.Lead) : vocal
	const words = isSyllableSynced ? readWords(lead) : []
	const text = isSyllableSynced ? joinWords(words) : asString(lead.Text)
	if (!text) {
		return []
	}

	const startMs = toMs(lead.StartTime, words[0]?.startMs)
	const background = asArray(vocal.Background).flatMap((group) => readWords(asObject(group)))

	return [
		{
			text,
			startMs,
			endMs: Math.max(startMs, toMs(lead.EndTime, words.at(-1)?.endMs)),
			speaker: vocal.OppositeAligned === true ? 'v2' : 'v1',
			translation: asString(lead.TranslatedText),
			pronunciation: asString(lead.TransliteratedText),
			...(words.length > 0 ? { words } : {}),
			...(background.length > 0 ? { background } : {}),
		},
	]
}

const readBody = (response: unknown): JsonObject => {
	const object = asObject(response)

	return 'Body' in object ? asObject(object.Body) : object
}

const normalizeBody = (body: JsonObject, durationSeconds: number) => {
	if (body.Type === 'Static') {
		const plain = asArray(body.Lines)
			.map((line) => asString(asObject(line).Text) ?? '')
			.join('\n')

		return normalizeLyrics({ plain }, durationSeconds)
	}

	return body.Type === 'Syllable' || body.Type === 'Line'
		? normalizeLines(
				asArray(body.Content).flatMap((entry) => readLine(entry, body.Type === 'Syllable')),
			)
		: undefined
}

const parseSpicyLyrics = (
	response: unknown,
	durationSeconds: number,
): Omit<ProviderLyrics, 'metadata'> | undefined => {
	const body = readBody(response)
	const lyrics = normalizeBody(body, durationSeconds)
	if (!lyrics) {
		return undefined
	}

	const source = asString(body.source)

	return {
		...lyrics,
		maxStorageDays: MAX_STORAGE_DAYS,
		source: { name: CATALOG_NAMES[source ?? ''] ?? 'Spicy Lyrics' },
		attribution:
			source === COMMUNITY_SOURCE ? readUploadAttribution(body.UploadAttribution) : undefined,
	}
}

const readTrack = (value: unknown): LyricsSongMetadata & { id: string | undefined } => {
	const track = asObject(value)

	return {
		id: asString(track.id),
		title: asString(track.title),
		artists: asArray(track.artists).flatMap((artist) => asString(artist) ?? []),
		album: asString(track.album),
		durationSeconds: asNumber(track.duration),
		isrc: asString(asObject(track.ids).isrc),
		isExplicit: typeof track.explicit === 'boolean' ? track.explicit : undefined,
	}
}

/** One way to reach Spicy Lyrics. Both answer the same. */
interface SpicyLyricsAccess {
	searchTracks: (query: LyricsQuery, signal: AbortSignal) => Promise<unknown>
	getLyrics: (id: string, signal: AbortSignal) => Promise<unknown>
}

const sdkAccess: SpicyLyricsAccess = {
	searchTracks: (query, signal) => {
		const { title, album } = query
		const artist = getQueryArtists(query)[0]
		const duration = toDurationParam(query.durationSeconds)

		return searchSdkTracks(
			{
				title,
				...(artist ? { artist } : {}),
				...(album ? { album } : {}),
				...(duration ? { duration: Number(duration) } : {}),
				limit: MAX_RESULTS,
			},
			signal,
		)
	},
	getLyrics: getSdkLyrics,
}

/** Only in the installed apps. */
const ownKeyAccess: SpicyLyricsAccess = {
	searchTracks: (query, signal) =>
		requestJson(
			`${API_URL}/tracks/search`,
			{
				title: query.title,
				artist: getQueryArtists(query)[0],
				album: query.album,
				duration: toDurationParam(query.durationSeconds),
				limit: String(MAX_RESULTS),
			},
			signal,
		),
	getLyrics: (id, signal) =>
		requestJson(`${API_URL}/lyrics/${encodeURIComponent(id)}`, {}, signal),
}

const hasOwnKey = async (): Promise<boolean> => {
	if (!hasOnlineCatalog()) {
		return false
	}

	try {
		return (await getSpicyLyricsKeyStatus()).state === 'valid'
	} catch (error) {
		console.warn('Could not read the status of the Spicy Lyrics key', error)

		return false
	}
}

const findTrack = async (access: SpicyLyricsAccess, query: LyricsQuery, signal: AbortSignal) => {
	const response = await access.searchTracks(query, signal)
	// The other tiers are covers, other versions, and songs that only look similar.
	const tracks = asArray(readBody(response).results)
		.filter((track) => TRUSTED_TIERS.has(asString(asObject(track).tier) ?? ''))
		.map(readTrack)

	return findBestMatch(query, tracks, (track) => track)?.candidate
}

const find = async (
	access: SpicyLyricsAccess,
	query: LyricsQuery,
	signal: AbortSignal,
): Promise<ProviderLyrics | undefined> => {
	const loadLyrics = async (id: string) =>
		parseSpicyLyrics(await access.getLyrics(id, signal), query.durationSeconds)
	if (query.isrc) {
		const lyrics = await loadLyrics(normalizeIsrc(query.isrc))
		if (lyrics) {
			return { ...lyrics, isMatchedById: true }
		}
	}

	const track = await findTrack(access, query, signal)
	const lyrics = track?.id ? await loadLyrics(track.id) : undefined

	return lyrics && { ...lyrics, metadata: track }
}

export const spicyLyrics: LyricsProvider = {
	id: 'spicy-lyrics',
	isPreferred: true,
	isAvailable: () => true,
	find: async (query, signal) => {
		if (await hasOwnKey()) {
			try {
				return await find(ownKeyAccess, query, signal)
			} catch (error) {
				if (!(error instanceof LyricsRequestError && error.kind === 'unauthorized')) {
					throw error
				}
				// The native side remembers that the key was refused and does not send it again.
				invalidateSpicyLyricsKeyStatus()
			}
		}

		return find(sdkAccess, query, signal)
	},
}
