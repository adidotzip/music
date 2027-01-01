import { findBestMatch, getQueryArtists } from '../match.ts'
import { asArray, asNumber, asObject, asString } from '../read-json.ts'
import { requestJson } from '../request.ts'
import type { LyricsQuery, LyricsSongMetadata, ProviderLyrics } from '../types.ts'
import { type LyricsProvider, normalizeLyrics } from './provider.ts'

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

/** The search also finds songs that are listed without synchronized lyrics. */
export const parseLrclib = (
	response: unknown,
	query: LyricsQuery,
): ProviderLyrics | undefined => {
	const records = asArray(response).map(asObject)
	const synced = records.filter((record) => asString(record.syncedLyrics))
	const plain = records.filter((record) => asString(record.plainLyrics))
	const match =
		findBestMatch(query, synced, readMetadata) ?? findBestMatch(query, plain, readMetadata)
	if (!match) {
		return undefined
	}

	const lyrics = normalizeLyrics(
		{
			lrc: asString(match.candidate.syncedLyrics),
			plain: asString(match.candidate.plainLyrics),
		},
		query.durationSeconds,
	)

	return (
		lyrics && {
			...lyrics,
			source: { name: 'LRCLIB' },
			metadata: readMetadata(match.candidate),
		}
	)
}

export const lrclib: LyricsProvider = {
	id: 'lrclib',
	isAvailable: () => true,
	// The search answers with all versions at once, where `/get` needs the exact album and length.
	find: async (query, signal) =>
		parseLrclib(
			await requestJson(
				`${API_URL}/search`,
				{ track_name: query.title, artist_name: getQueryArtists(query)[0] },
				signal,
			),
			query,
		),
}
