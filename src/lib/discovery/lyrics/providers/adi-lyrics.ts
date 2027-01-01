import { readUploadAttribution } from '../attribution.ts'
import { asArray, asNumber, asObject, asString } from '../read-json.ts'
import { requestJson } from '../request.ts'
import type { LyricsQuery, LyricsSongMetadata, ProviderLyrics } from '../types.ts'
import { getProviderKey, getProviderName } from './names.ts'
import { type LyricsProvider, normalizeLyrics, toDurationParam } from './provider.ts'

const API_URL = 'https://lyrics.adi.rest/api/lyrics'

/** Labels describing where the API stored the lyrics rather than who provided them. */
const STORAGE_LABELS = new Set([
	'local',
	'cache',
	'cached',
	'database',
	'db',
	'storage',
	'unknown',
	'none',
	'adimusic',
])
/** The service that made the lyrics, Adi Lyrics also passes on those of others. */
const getAdiLyricsSource = (response: unknown): string | undefined => {
	const { lyrics, sources, providerStatuses } = asObject(response)
	const answered = asArray(providerStatuses)
		.map(asObject)
		.filter((status) => status.ok === true)
	const names = [
		asObject(lyrics).provider,
		...asArray(sources),
		// Among several that answered, nothing tells whose lyrics were chosen.
		...(answered.length === 1 ? answered.map((status) => status.provider) : []),
	]
	const name = names
		.map(asString)
		.find((value) => value && !STORAGE_LABELS.has(getProviderKey(value)))

	return name && getProviderName(name)
}

/**
 * The entry of a music catalog, if there is one. `track`, `artist` and `duration` next to it
 * only repeat what was asked for and say nothing about what was found.
 */
const readCatalogMetadata = (value: unknown): LyricsSongMetadata | undefined => {
	const { track, artist, album, duration } = asObject(value)
	const title = asString(track)
	const artistName = asString(artist)

	return title && artistName
		? {
				title,
				artists: [artistName],
				album: asString(album),
				durationSeconds: asNumber(duration),
			}
		: undefined
}

const parseAdiLyrics = (response: unknown, query: LyricsQuery): ProviderLyrics | undefined => {
	const result = asObject(response)
	const found = asObject(result.lyrics)
	const lyrics =
		result.found === false
			? undefined
			: normalizeLyrics(
					{
						ttml: asString(found.ttml),
						lrc: asString(found.syncedLyrics),
						plain: asString(found.plainLyrics),
					},
					query.durationSeconds,
				)
	if (!lyrics) {
		return undefined
	}

	const source = getAdiLyricsSource(response)
	const metadata = readCatalogMetadata(found.metadata)
	// It takes the first result of YouTube Music, which exists for any search.
	if (source === getProviderName('youtube-music') && !metadata) {
		return undefined
	}

	return {
		...lyrics,
		source: source ? { name: source } : undefined,
		attribution: readUploadAttribution(found.UploadAttribution ?? result.UploadAttribution),
		...(source === getProviderName('youtube-music') ? { metadata } : {}),
	}
}

/** Also searches NetEase Cloud Music, QQ Music, Musixmatch and others, and names them. */
export const adiLyrics: LyricsProvider = {
	id: 'adi-lyrics',
	isPreferred: true,
	isAvailable: () => true,
	find: async (query, signal) =>
		parseAdiLyrics(
			await requestJson(
				API_URL,
				{
					track: query.title,
					artist: query.artist,
					album: query.album,
					duration: toDurationParam(query.durationSeconds),
					prefer: 'word',
				},
				signal,
			),
			query,
		),
}
