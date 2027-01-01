import type { LyricsLine, LyricsWord } from './types.ts'

const LINE_BREAK = /\r?\n|\r/
const LINE_TAGS = /^\s*((?:\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]\s*)+)(.*)$/
const LINE_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g
/** Some files put square brackets around the words as well. */
const WORD_TAG = /[<[](\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?[>\]]/g
const OFFSET_TAG = /^\s*\[offset:\s*([+-]?\d+)\s*\]/im
const SPEAKER = /^(v[12]):\s*/i
const WHITESPACE = /\s+/g
const ENDS_WITH_SPACE = /\s$/
const STARTS_WITH_SPACE = /^\s/

interface StartedLine {
	startMs: number
	text: string
	words?: { text: string; startMs: number; endMs: number | undefined; isPartOfWord: boolean }[]
	speaker?: 'v1' | 'v2'
}

const parseTime = (minutes = '0', seconds = '0', fraction = '0'): number =>
	(Number(minutes) * 60 + Number(seconds)) * 1000 + Number(fraction.padEnd(3, '0'))

const parseWords = (content: string, offsetMs: number): StartedLine['words'] => {
	const tags = [...content.matchAll(WORD_TAG)]
	if (tags.length === 0) {
		return undefined
	}

	const words: NonNullable<StartedLine['words']> = []
	for (const [index, tag] of tags.entries()) {
		const next = tags[index + 1]
		const text = content.slice(tag.index + tag[0].length, next?.index)
		// A tag without text says when the previous word ends.
		if (!text.trim()) {
			continue
		}

		const following = next && content.slice(next.index + next[0].length, tags[index + 2]?.index)
		words.push({
			text: text.trim(),
			startMs: Math.max(0, parseTime(tag[1], tag[2], tag[3]) - offsetMs),
			endMs: next && Math.max(0, parseTime(next[1], next[2], next[3]) - offsetMs),
			isPartOfWord: Boolean(
				following?.trim() &&
					!ENDS_WITH_SPACE.test(text) &&
					!STARTS_WITH_SPACE.test(following),
			),
		})
	}

	return words.length > 0 ? words : undefined
}

const parseStartedLines = (lrc: string): StartedLine[] => {
	// A positive offset shows the lyrics earlier.
	const offsetMs = Number(OFFSET_TAG.exec(lrc)?.[1] ?? 0)
	const lines: StartedLine[] = []
	for (const row of lrc.split(LINE_BREAK)) {
		const [, tags = '', rawContent = ''] = LINE_TAGS.exec(row) ?? []
		if (!tags) {
			continue
		}

		const speaker = SPEAKER.exec(rawContent)?.[1]?.toLowerCase() as 'v1' | 'v2' | undefined
		const content = rawContent.replace(SPEAKER, '')
		const starts = [...tags.matchAll(LINE_TAG)].map(([, minutes, seconds, fraction]) =>
			Math.max(0, parseTime(minutes, seconds, fraction) - offsetMs),
		)
		// The times of words belong to one occurrence of a line that is repeated.
		const words = starts.length === 1 ? parseWords(content, offsetMs) : undefined
		const text = content.replace(WORD_TAG, '').replace(WHITESPACE, ' ').trim()
		lines.push(...starts.map((startMs) => ({ startMs, text, words, speaker })))
	}

	return lines.sort((a, b) => a.startMs - b.startMs)
}

const finishWords = (words: NonNullable<StartedLine['words']>, lineEndMs: number): LyricsWord[] =>
	words.map((word, index) => ({
		...word,
		endMs: Math.max(word.startMs, word.endMs ?? words[index + 1]?.startMs ?? lineEndMs),
	}))

/**
 * Reads LRC with times per line or per word. A line lasts until the next one starts, which can
 * be one without text, marking a pause.
 */
export const parseLrc = (lrc: string, durationMs: number): LyricsLine[] => {
	const started = parseStartedLines(lrc)

	return started.flatMap(({ startMs, text, words, speaker }, index) => {
		if (!text) {
			return []
		}

		// Translations are often separate lines with the same time as the original.
		const nextStart = started.slice(index + 1).find((line) => line.startMs > startMs)?.startMs
		const lastWordEnd = words?.at(-1)?.endMs
		const endMs = Math.max(startMs, lastWordEnd ?? nextStart ?? durationMs)

		return [
			{
				text,
				startMs,
				endMs,
				...(words ? { words: finishWords(words, endMs) } : {}),
				...(speaker ? { speaker } : {}),
			},
		]
	})
}
