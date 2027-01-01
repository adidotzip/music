import { parseLrc } from '../lrc.ts'
import {
	describeTtml,
	getLinesSync,
	getTtmlText,
	linesToTtml,
	plainLyricsToTtml,
} from '../ttml.ts'
import type { LyricsLine, LyricsQuery, ProviderLyrics } from '../types.ts'

export interface LyricsProvider {
	id: string
	/** Asked first. The others only follow when these have no lyrics synchronized by word. */
	isPreferred?: boolean
	/** Whether it can be asked for this song at all, without asking it. */
	isAvailable: (query: LyricsQuery) => boolean | Promise<boolean>
	/**
	 * Resolves to undefined when it has no lyrics, and rejects when it could not be asked. The
	 * metadata it returns is compared with the song afterwards.
	 */
	find: (query: LyricsQuery, signal: AbortSignal) => Promise<ProviderLyrics | undefined>
}

type NormalizedLyrics = Pick<ProviderLyrics, 'ttml' | 'sync' | 'timing'>

export const normalizeLines = (lines: readonly LyricsLine[]): NormalizedLyrics | undefined => {
	const ttml = linesToTtml(lines)

	return ttml ? { ttml, sync: getLinesSync(lines), timing: 'provider' } : undefined
}

const normalizePlain = (plain: string, durationMs: number): NormalizedLyrics | undefined => {
	const ttml = plainLyricsToTtml(plain, durationMs)

	return ttml ? { ttml, sync: 'plain', timing: 'estimated' } : undefined
}

const normalizeTtml = (ttml: string, durationMs: number): NormalizedLyrics | undefined => {
	const sync = describeTtml(ttml)?.sync
	if (!sync) {
		return undefined
	}

	return sync === 'plain'
		? normalizePlain(getTtmlText(ttml), durationMs)
		: { ttml, sync, timing: 'provider' }
}

/** Uses the best of the formats a provider returned. */
export const normalizeLyrics = (
	formats: { ttml?: string; lrc?: string; plain?: string },
	durationSeconds: number,
): NormalizedLyrics | undefined => {
	const durationMs = durationSeconds * 1000

	return (
		(formats.ttml ? normalizeTtml(formats.ttml, durationMs) : undefined) ??
		normalizeLines(parseLrc(formats.lrc ?? '', durationMs)) ??
		normalizePlain(formats.plain ?? '', durationMs)
	)
}

/** Services take whole seconds. */
export const toDurationParam = (durationSeconds: number): string | undefined =>
	durationSeconds > 0 ? String(Math.round(durationSeconds)) : undefined
