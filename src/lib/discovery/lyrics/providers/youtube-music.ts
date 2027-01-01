import { hasOnlineCatalog } from '#lib/platform/desktop.ts'
import { getInnerTubeLyrics, type InnerTubeTranscript } from '../../innertube.ts'
import type { ProviderLyrics } from '../types.ts'
import { type LyricsProvider, normalizeLines } from './provider.ts'

export const parseTranscript = (
	transcript: InnerTubeTranscript,
	durationSeconds: number,
): ProviderLyrics | undefined => {
	const cues = transcript.cues.filter((cue) => cue.text.trim())
	const lyrics = normalizeLines(
		cues.map(({ startOffsetMs, text }, index) => ({
			text: text.trim(),
			startMs: startOffsetMs,
			endMs:
				cues[index + 1]?.startOffsetMs ?? Math.max(startOffsetMs, durationSeconds * 1000),
		})),
	)

	return lyrics && { ...lyrics, source: { name: 'YouTube Music' }, isMatchedById: true }
}

export const youtubeMusic: LyricsProvider = {
	id: 'youtube-music',
	isAvailable: (query) => Boolean(query.youtubeVideoId) && hasOnlineCatalog(),
	find: async ({ youtubeVideoId, durationSeconds }) =>
		youtubeVideoId
			? parseTranscript(await getInnerTubeLyrics(youtubeVideoId), durationSeconds)
			: undefined,
}
