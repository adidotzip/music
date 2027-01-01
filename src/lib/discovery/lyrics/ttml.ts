import type { LyricsLine, LyricsSync, LyricsWord } from './types.ts'

const MIN_PLAIN_LINE_DURATION_MS = 2500
const LINE_BREAK = /\r?\n|\r/
/** Left in the plain version of synchronized lyrics by some services. */
const TIME_TAG = /^\s*(?:\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]\s*)+/
const XML_SPECIAL_CHARACTERS = /[&<>"']/g
/** Not allowed in XML at all, a single one makes the whole document unreadable. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: These are the characters to remove.
const XML_FORBIDDEN_CHARACTERS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g
const XML_ENTITIES: Record<string, string> = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
	"'": '&apos;',
}
const TIME_WITH_UNIT = /^(\d+(?:\.\d+)?)(ms|h|m|s)$/
const UNIT_MS: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 }

const escapeXml = (value: string): string =>
	value
		.replace(XML_FORBIDDEN_CHARACTERS, '')
		.replace(XML_SPECIAL_CHARACTERS, (character) => XML_ENTITIES[character] ?? character)

const formatTime = (milliseconds: number): string => {
	const ms = Math.max(0, Math.floor(milliseconds))
	const hours = String(Math.floor(ms / 3_600_000)).padStart(2, '0')
	const minutes = String(Math.floor((ms % 3_600_000) / 60_000)).padStart(2, '0')
	const seconds = ((ms % 60_000) / 1000).toFixed(3).padStart(6, '0')

	return `${hours}:${minutes}:${seconds}`
}

const timeAttributes = ({ startMs, endMs }: Pick<LyricsWord, 'startMs' | 'endMs'>): string =>
	`begin="${formatTime(startMs)}" end="${formatTime(endMs)}"`

const wordsToTtml = (words: readonly LyricsWord[]): string =>
	words
		.map(
			(word, index) =>
				`<span ${timeAttributes(word)}>${escapeXml(word.text)}</span>${
					word.isPartOfWord || index === words.length - 1 ? '' : ' '
				}`,
		)
		.join('')

const lineToTtml = (line: LyricsLine, key: string): string => {
	const content = line.words ? wordsToTtml(line.words) : escapeXml(line.text)
	const background = line.background?.length
		? `<span ttm:role="x-bg">${wordsToTtml(line.background)}</span>`
		: ''

	return `<p ${timeAttributes(line)} itunes:key="${key}" ttm:agent="${line.speaker ?? 'v1'}">${content}${background}</p>`
}

const createHead = (lines: readonly LyricsLine[]): string => {
	const entries = (
		property: 'translation' | 'pronunciation',
		list: string,
		item: string,
	): string => {
		const texts = lines.flatMap((line, index) =>
			line[property] ? [`<text for="L${index}">${escapeXml(line[property])}</text>`] : [],
		)

		return texts.length > 0 ? `<${list}><${item}>${texts.join('')}</${item}></${list}>` : ''
	}
	const metadata =
		entries('translation', 'translations', 'translation') +
		entries('pronunciation', 'transliterations', 'transliteration')

	return `<head><metadata><ttm:agent type="person" xml:id="v1"/><ttm:agent type="person" xml:id="v2"/>${
		metadata
			? `<iTunesMetadata xmlns="http://music.apple.com/lyric-ttml-internal">${metadata}</iTunesMetadata>`
			: ''
	}</metadata></head>`
}

/** Undefined when there is nothing to show. */
export const linesToTtml = (lines: readonly LyricsLine[]): string | undefined => {
	const visible = lines.filter((line) => line.text.trim())
	if (visible.length === 0) {
		return undefined
	}

	const paragraphs = visible.map((line, index) => lineToTtml(line, `L${index}`))

	return `<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" xmlns:itunes="http://music.apple.com/lyric-ttml-internal">${createHead(visible)}<body><div>${paragraphs.join('')}</div></body></tt>`
}

export const getLinesSync = (lines: readonly LyricsLine[]): LyricsSync =>
	lines.some((line) => line.words) ? 'word' : 'line'

/** Untimed lyrics are spread evenly so that they still scroll with the song. */
export const plainLyricsToTtml = (plain: string, durationMs: number): string | undefined => {
	const lines = plain
		.split(LINE_BREAK)
		.map((line) => line.replace(TIME_TAG, '').trim())
		.filter(Boolean)
	const interval = Math.max(MIN_PLAIN_LINE_DURATION_MS, durationMs / Math.max(lines.length, 1))

	return linesToTtml(
		lines.map((text, index) => ({
			text,
			startMs: index * interval,
			endMs: (index + 1) * interval,
		})),
	)
}

const parseTime = (value: string | null): number | undefined => {
	const time = value?.trim().toLowerCase()
	if (!time) {
		return undefined
	}

	const [, amount, unit = ''] = TIME_WITH_UNIT.exec(time) ?? []
	const seconds = time.split(':').reduce((total, part) => total * 60 + Number(part), 0)
	const ms = amount ? Number(amount) * (UNIT_MS[unit] ?? 1) : seconds * 1000

	return Number.isFinite(ms) ? ms : undefined
}

const isTimed = (element: Element): boolean =>
	parseTime(element.getAttribute('begin')) !== undefined &&
	parseTime(element.getAttribute('end')) !== undefined

interface TtmlDescription {
	sync: LyricsSync
	/** When the last line starts, zero for untimed lyrics. */
	lastStartMs: number
}

/** Undefined when it is no TTML or has no text, which providers return for missing lyrics. */
export const describeTtml = (ttml: string): TtmlDescription | undefined => {
	const document = new DOMParser().parseFromString(ttml, 'text/xml')
	if (document.getElementsByTagName('parsererror').length > 0) {
		return undefined
	}

	const lines = [...document.getElementsByTagName('p')].filter((line) => line.textContent?.trim())
	if (lines.length === 0) {
		return undefined
	}

	const starts = lines.map(
		(line) =>
			parseTime(line.getAttribute('begin')) ??
			parseTime(line.getElementsByTagName('span')[0]?.getAttribute('begin') ?? null) ??
			0,
	)
	const lastStartMs = starts.reduce((latest, start) => Math.max(latest, start), 0)
	if (lastStartMs === 0 && lines.length > 1) {
		return { sync: 'plain', lastStartMs }
	}

	// Some services wrap a whole line in one span, which is not synchronized any better.
	const isWordSynced = lines.some(
		(line) => [...line.getElementsByTagName('span')].filter(isTimed).length > 1,
	)

	return { sync: isWordSynced ? 'word' : 'line', lastStartMs }
}

/** Text of all lines, for lyrics that have to be timed again. */
export const getTtmlText = (ttml: string): string =>
	[...new DOMParser().parseFromString(ttml, 'text/xml').getElementsByTagName('p')]
		.map((line) => line.textContent?.trim() ?? '')
		.join('\n')
