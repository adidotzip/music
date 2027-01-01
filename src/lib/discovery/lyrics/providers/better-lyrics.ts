import { hasOnlineCatalog } from '#lib/platform/desktop.ts'
import { getQueryArtists } from '../match.ts'
import { asObject, asString } from '../read-json.ts'
import { LyricsRequestError, requestJson } from '../request.ts'
import type { ProviderLyrics } from '../types.ts'
import { type LyricsProvider, normalizeLyrics, toDurationParam } from './provider.ts'

const API_URL = 'https://api.betterlyrics.org/getLyrics'

const parseBetterLyrics = (
	response: unknown,
	durationSeconds: number,
): ProviderLyrics | undefined => {
	const lyrics = normalizeLyrics({ ttml: asString(asObject(response).ttml) }, durationSeconds)

	return (
		lyrics && {
			...lyrics,
			source: { name: 'Better Lyrics', url: 'https://better-lyrics.boidu.dev' },
		}
	)
}

export const betterLyrics: LyricsProvider = {
	id: 'better-lyrics',
	// It does not let other websites read its answers. The search is only reliable with a length.
	isAvailable: (query) => hasOnlineCatalog() && query.durationSeconds > 0,
	find: async (query, signal) => {
		try {
			const response = await requestJson(
				API_URL,
				{
					s: query.title,
					a: getQueryArtists(query)[0],
					al: query.album,
					d: toDurationParam(query.durationSeconds),
				},
				signal,
			)

			return parseBetterLyrics(response, query.durationSeconds)
		} catch (error) {
			// Without a key, which is not given out, it only has songs others asked for before.
			if (error instanceof LyricsRequestError && error.kind === 'unauthorized') {
				return undefined
			}
			throw error
		}
	},
}
