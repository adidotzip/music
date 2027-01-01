import type { LyricsWord } from './types.ts'

interface StartedWord {
	text: unknown
	startMs: number | undefined
	endMs?: number
}

const STARTS_WITH_SPACE = /^\s/

/**
 * Brings words of services that write spaces differently into the common form. Undefined when
 * they are not all timed or do not make up the line, because words would be missing then.
 */
export const fitWordsToLine = (
	line: string,
	words: readonly StartedWord[],
	lineEndMs: number,
): LyricsWord[] | undefined => {
	const fitted: LyricsWord[] = []
	let rest = line.trim()
	for (const [index, word] of words.entries()) {
		const text = typeof word.text === 'string' ? word.text.trim() : ''
		if (!text) {
			continue
		}

		rest = rest.trimStart()
		if (word.startMs === undefined || !rest.startsWith(text)) {
			return undefined
		}

		rest = rest.slice(text.length)
		const nextStartMs = words[index + 1]?.startMs
		fitted.push({
			text,
			startMs: word.startMs,
			endMs: Math.max(word.startMs, word.endMs ?? nextStartMs ?? lineEndMs),
			isPartOfWord: rest !== '' && !STARTS_WITH_SPACE.test(rest),
		})
	}

	return fitted.length > 0 && rest.trim() === '' ? fitted : undefined
}
