import { findBestMatch, getQueryArtists } from '../match.ts'
import { asArray, asNumber, asObject, asString } from '../read-json.ts'
import { requestJson } from '../request.ts'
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

const SITE_URL = 'https://lrc.red'

const toMs = (seconds: unknown, fallback = 0): number =>
	Math.round((asNumber(seconds) ?? fallback / 1000) * 1000)

/** Every word is a list of its syllables. */
const readWords = (words: unknown, startMs: number, endMs: number): LyricsWord[] =>
	asArray(words).flatMap((syllables) => {
		const entries = asArray(syllables).map(asObject)

		return entries.flatMap((syllable, index) => {
			const text = asString(syllable.text)

			return text
				? [
						{
							text,
							startMs: toMs(syllable.begin, startMs),
							endMs: toMs(syllable.end, endMs),
							isPartOfWord: index < entries.length - 1,
						},
					]
				: []
		})
	})

const readLines = (value: unknown): LyricsLine[] => {
	const lyrics = asObject(value)

	return asArray(lyrics.lines).flatMap((entry) => {
		const line = asObject(entry)
		const text = asString(line.text)
		if (!text) {
			return []
		}

		const startMs = toMs(line.begin)
		const endMs = toMs(line.end, startMs)
		const words = lyrics.sync === 'word' ? readWords(line.words, startMs, endMs) : []

		return [
			{
				text,
				startMs,
				endMs,
				speaker: line.voice === 'b' ? ('v2' as const) : ('v1' as const),
				...(words.length > 0 ? { words } : {}),
			},
		]
	})
}

const parseLrcRed = (
	response: unknown,
	query: LyricsQuery,
	match: Pick<ProviderLyrics, 'metadata' | 'isMatchedById'>,
): ProviderLyrics | undefined => {
	const song = asObject(response)
	// The original also has background vocals and translations, which the JSON leaves out.
	const lyrics =
		normalizeLyrics({ ttml: asString(song.source) }, query.durationSeconds) ??
		normalizeLines(readLines(song.lyrics))
	if (!lyrics) {
		return undefined
	}

	return {
		...lyrics,
		// A model placed these times, nobody checked them.
		timing: song.byModel === true ? 'estimated' : lyrics.timing,
		source: { name: 'LRC.red' },
		...match,
	}
}

const readHit = (hit: unknown): LyricsSongMetadata => {
	const { title, artist, album, duration, isrc } = asObject(hit)
	const artistName = asString(artist)

	return {
		title: asString(title),
		artists: artistName ? [artistName] : undefined,
		album: asString(album),
		durationSeconds: asNumber(duration),
		isrc: asString(isrc),
	}
}

const findSong = async (
	query: LyricsQuery,
	signal: AbortSignal,
): Promise<LyricsSongMetadata | undefined> => {
	const response = await requestJson(
		`${SITE_URL}/match.json`,
		{
			track: query.title,
			artist: getQueryArtists(query)[0],
			album: query.album,
			duration: toDurationParam(query.durationSeconds),
		},
		signal,
	)
	const hits = asArray(asObject(response).hits).map(readHit)

	// Remixes and covers are listed as well.
	return findBestMatch(query, hits, (hit) => hit)?.candidate
}

export const lrcRed: LyricsProvider = {
	id: 'lrc-red',
	isAvailable: (query) => Boolean(query.isrc || getQueryArtists(query).length > 0),
	find: async (query, signal) => {
		const load = (isrc: string) =>
			requestJson(`${SITE_URL}/s/${encodeURIComponent(isrc)}.song.json`, {}, signal)
		const byId =
			query.isrc && parseLrcRed(await load(query.isrc), query, { isMatchedById: true })
		if (byId) {
			return byId
		}

		const song = await findSong(query, signal)

		return song?.isrc
			? parseLrcRed(await load(song.isrc), query, { metadata: song })
			: undefined
	},
}
