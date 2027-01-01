import type { LyricsLine } from './types.ts'
import { fitWordsToLine } from './words.ts'

const LINE_BREAK = /\r?\n/
const SECTION = /^(\w+):/
const FIELD = /^(\s*)(- )?(text|start_ms|end_ms):\s?(.*)$/
/** Texts over several lines, which are not worth a complete YAML parser. */
const BLOCK_TEXT = /^[|>]/

interface Entry {
	text?: string
	start_ms?: number
	end_ms?: number
	words: Entry[]
}

const parseText = (value: string): string | undefined => {
	if (BLOCK_TEXT.test(value)) {
		return undefined
	}

	if (value.startsWith("'")) {
		return value.endsWith("'") && value.length > 1
			? value.slice(1, -1).replaceAll("''", "'")
			: undefined
	}

	if (value.startsWith('"')) {
		try {
			return String(JSON.parse(value))
		} catch {
			return undefined
		}
	}

	return value
}

const readEntries = (yaml: string): Entry[] | undefined => {
	const lines: Entry[] = []
	let isInLines = false
	for (const row of yaml.split(LINE_BREAK)) {
		const section = SECTION.exec(row)?.[1]
		if (section) {
			isInLines = section === 'lines'
			continue
		}

		const [, indent = '', isNew, name, value = ''] = FIELD.exec(row) ?? []
		if (!(isInLines && name)) {
			continue
		}

		const isWord = indent.length + (isNew ? 2 : 0) > 2
		const list = isWord ? lines.at(-1)?.words : lines
		if (isNew) {
			list?.push({ words: [] })
		}
		const entry = list?.at(-1)
		if (!entry) {
			return undefined
		}

		if (name === 'text') {
			const text = parseText(value)
			if (text === undefined) {
				return undefined
			}
			entry.text = text
		} else {
			entry[name as 'start_ms' | 'end_ms'] = Number(value)
		}
	}

	return lines
}

/**
 * Reads the word times of a Lyricsfile, the YAML format of LRCLIB. Undefined when it is written
 * in a way this does not understand, the same lyrics are available as LRC then.
 */
export const parseLyricsfile = (yaml: string): LyricsLine[] | undefined => {
	const entries = readEntries(yaml)
	const isTimed = entries?.every((entry) => Number.isFinite(entry.start_ms))
	if (!(entries?.length && isTimed)) {
		return undefined
	}

	return entries.flatMap((entry, index) => {
		const text = entry.text?.trim()
		if (!text) {
			return []
		}

		const startMs = entry.start_ms ?? 0
		const nextStartMs = entries[index + 1]?.start_ms
		const endMs = Math.max(startMs, entry.end_ms ?? nextStartMs ?? startMs)
		const words = entry.words.map((word) => ({
			text: word.text,
			startMs: word.start_ms,
			endMs: word.end_ms,
		}))

		return [{ text, startMs, endMs, words: fitWordsToLine(text, words, endMs) }]
	})
}
