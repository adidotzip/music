import { parseLyricsfile } from '../lyricsfile.ts'
import { findBestMatch, getQueryArtists } from '../match.ts'
import { asArray, asNumber, asObject, asString, type JsonObject } from '../read-json.ts'
import { requestJson } from '../request.ts'
import type { LyricsQuery, LyricsSongMetadata, ProviderLyrics } from '../types.ts'
import {
	type LyricsProvider,
	normalizeLines,
	normalizeLyrics,
	toDurationParam,
} from './provider.ts'

const API_URL = 'https://lrclib.net/api'

const readMetadata = (record: unknown): LyricsSongMetadata => {
	const { trackName, artistName, albumName, duration } = asObject(record)
	const artist = asString(artistName)

	return {
		title: asString(trackName),
		artists: artist ? [artist] : undefined,
		album: asString(albumName),
		durationSeconds: asNumber(duration),
	}
}

const normalizeRecord = (record: JsonObject, durationSeconds: number) => {
	const lyricsfile = record.hasWordSync === true ? asString(record.lyricsfile) : undefined
	const lines = lyricsfile && parseLyricsfile(lyricsfile)

	return (
		(lines && normalizeLines(lines)) ||
		normalizeLyrics(
			{ lrc: asString(record.syncedLyrics), plain: asString(record.plainLyrics) },
			durationSeconds,
		)
	)
}

const parseLrclib = (response: unknown, query: LyricsQuery): ProviderLyrics | undefined => {
	const record = asObject(response)
	const lyrics = normalizeRecord(record, query.durationSeconds)

	return lyrics && { ...lyrics, source: { name: 'LRCLIB' }, metadata: readMetadata(record) }
}

/** Words are better than lines, as long as they belong to the same recording. */
const pickRecord = (response: unknown, query: LyricsQuery): number | undefined => {
	const records = asArray(response).map(asObject)
	const pick = (property: string) =>
		findBestMatch(
			query,
			records.filter((record) => record[property] === true),
			readMetadata,
		)
	const match = pick('hasWordSync') ?? pick('hasSyncedLyrics') ?? pick('hasPlainLyrics')

	return asNumber(match?.candidate.id)
}

export const lrclib: LyricsProvider = {
	id: 'lrclib',
	isAvailable: (query) => getQueryArtists(query).length > 0,
	find: async (query, signal) => {
		const names = { track_name: query.title, artist_name: getQueryArtists(query)[0] }
		const exact = parseLrclib(
			await requestJson(
				`${API_URL}/get`,
				{
					...names,
					album_name: query.album,
					duration: toDurationParam(query.durationSeconds),
				},
				signal,
			),
			query,
		)
		if (exact && exact.sync !== 'plain') {
			return exact
		}

		// This search lists what there is without the lyrics, which are large.
		const id = pickRecord(await requestJson(`${API_URL}/v2/search`, names, signal), query)
		const found =
			id && parseLrclib(await requestJson(`${API_URL}/get/${id}`, {}, signal), query)

		return found || exact
	},
}
