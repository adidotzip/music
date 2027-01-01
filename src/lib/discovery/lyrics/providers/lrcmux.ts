import { getQueryArtists } from '../match.ts'
import { asArray, asNumber, asObject, asString } from '../read-json.ts'
import { requestJson } from '../request.ts'
import type { LyricsLine, LyricsQuery, ProviderLyrics } from '../types.ts'
import { fitWordsToLine } from '../words.ts'
import { getProviderName } from './names.ts'
import {
	type LyricsProvider,
	normalizeLines,
	normalizeLyrics,
	toDurationParam,
} from './provider.ts'

const API_URL = 'https://api.lrcmux.dev/get'

const readLine = (entry: unknown): LyricsLine[] => {
	const { text: rawText, start, end, words: rawWords } = asObject(entry)
	const text = asString(rawText)
	const startMs = asNumber(start)
	if (!text || startMs === undefined) {
		return []
	}

	const endMs = Math.max(startMs, asNumber(end) ?? startMs)
	const words = asArray(rawWords)
		.map(asObject)
		.map((word) => ({
			text: word.text,
			startMs: asNumber(word.start),
			endMs: asNumber(word.end),
		}))

	return [{ text, startMs, endMs, words: fitWordsToLine(text, words, endMs) }]
}

const parseLrcmux = (response: unknown, query: LyricsQuery): ProviderLyrics | undefined => {
	const result = asObject(response)
	const { level, source, instrumental } = asObject(result.meta)
	const lines = asArray(result.lines)
	if (instrumental === true) {
		return undefined
	}

	const lyrics =
		level === 'none'
			? normalizeLyrics(
					{ plain: lines.map((line) => asString(asObject(line).text) ?? '').join('\n') },
					query.durationSeconds,
				)
			: normalizeLines(lines.flatMap(readLine))
	if (!lyrics) {
		return undefined
	}

	const track = asObject(result.track)
	const artist = asString(track.artist)
	const provider = asString(asObject(source).name)

	return {
		...lyrics,
		source: { name: provider ? getProviderName(provider) : 'lrcmux' },
		metadata: {
			title: asString(track.title),
			artists: artist ? [artist] : undefined,
			album: asString(track.album),
			durationSeconds: asNumber(track.duration) || undefined,
			isrc: asString(track.isrc),
		},
	}
}

/** Passes on lyrics of Deezer, KuGou and YouTube Music. */
export const lrcmux: LyricsProvider = {
	id: 'lrcmux',
	isAvailable: () => true,
	find: async (query, signal) =>
		parseLrcmux(
			await requestJson(
				API_URL,
				{
					title: query.title,
					artist: getQueryArtists(query)[0],
					album: query.album,
					isrc: query.isrc,
					duration: toDurationParam(query.durationSeconds),
				},
				signal,
			),
			query,
		),
}
