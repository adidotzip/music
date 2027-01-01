import { createAttribution } from '../attribution.ts'
import { getQueryArtists } from '../match.ts'
import { asHttpsUrl, asNumber, asObject, asString } from '../read-json.ts'
import { requestJson } from '../request.ts'
import type { LyricsContributor, LyricsQuery, ProviderLyrics } from '../types.ts'
import { type LyricsProvider, normalizeLyrics, toDurationParam } from './provider.ts'

const SITE_URL = 'https://unison.betterlyrics.org'
/** The lyrics belong to this video or recording itself, not to a song that looks the same. */
const EXACT_MATCHES = new Set(['isrc', 'spotify', 'apple_music', 'tidal'])

const readSubmitter = (value: unknown): LyricsContributor | undefined => {
	const submitter = asObject(value)
	const name = asString(submitter.displayName)
	const id = asString(submitter.keyId)

	return name
		? {
				id,
				name,
				avatarUrl: asHttpsUrl(submitter.avatarUrl),
				profileUrl: id && `${SITE_URL}/curator/${encodeURIComponent(id)}`,
			}
		: undefined
}

export const parseUnison = (
	response: unknown,
	query: LyricsQuery,
): ProviderLyrics | undefined => {
	const data = asObject(asObject(response).data)
	const content = asString(data.lyrics)
	const format = { ttml: 'ttml', lrc: 'lrc', plain: 'plain' }[asString(data.format) ?? '']
	const lyrics =
		content && format && normalizeLyrics({ [format]: content }, query.durationSeconds)
	if (!lyrics) {
		return undefined
	}

	const videoId = asString(data.videoId)
	const matchedBy = asString(data.matchedBy)
	const artist = asString(data.artist)

	return {
		...lyrics,
		source: {
			name: 'Unison',
			url: videoId ? `${SITE_URL}/song/${encodeURIComponent(videoId)}` : SITE_URL,
		},
		attribution: createAttribution(readSubmitter(data.submitter)),
		metadata: {
			title: asString(data.song),
			artists: artist ? [artist] : undefined,
			album: asString(data.album),
			durationSeconds: asNumber(data.duration),
			isrc: asString(data.isrc),
		},
		isMatchedById: matchedBy
			? EXACT_MATCHES.has(matchedBy)
			: videoId !== undefined && videoId === query.youtubeVideoId,
	}
}

export const unison: LyricsProvider = {
	id: 'unison',
	isPreferred: true,
	isAvailable: () => true,
	find: async (query, signal) =>
		parseUnison(
			await requestJson(
				`${SITE_URL}/lyrics`,
				{
					v: query.youtubeVideoId,
					isrc: query.isrc,
					song: query.title,
					artist: getQueryArtists(query)[0],
					duration: toDurationParam(query.durationSeconds),
				},
				signal,
			),
			query,
		),
}
