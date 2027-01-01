import { describe, expect, it } from 'vitest'
import { parseLrc } from '../lrc.ts'

describe('parseLrc', () => {
	it('ends a line where the next one or a pause starts', () => {
		expect(parseLrc('[00:01.50]First\n[00:03.250]\n[01:02]Second', 65_000)).toEqual([
			{ text: 'First', startMs: 1500, endMs: 3250 },
			{ text: 'Second', startMs: 62_000, endMs: 65_000 },
		])
	})

	it('reads fractions of any length and minutes above 99', () => {
		const starts = parseLrc('[00:01.5]a\n[00:02.05]b\n[00:03:007]c\n[120:00.00]d', 0)

		expect(starts.map((line) => line.startMs)).toEqual([1500, 2050, 3007, 7_200_000])
	})

	it('repeats lines with several times and sorts them', () => {
		const lines = parseLrc('[00:10.00][00:30.00]Chorus\n[00:20.00]Verse', 40_000)

		expect(lines.map(({ text, startMs }) => [text, startMs])).toEqual([
			['Chorus', 10_000],
			['Verse', 20_000],
			['Chorus', 30_000],
		])
	})

	it('applies the offset and ignores other tags', () => {
		expect(parseLrc('[ar:Someone]\n[offset:+500]\n[00:02.00]Line', 9000)).toEqual([
			{ text: 'Line', startMs: 1500, endMs: 9000 },
		])
		expect(parseLrc('[offset:9000]\n[00:02.00]Line', 9000)[0]?.startMs).toBe(0)
	})

	it('reads the words of enhanced LRC', () => {
		const [line] = parseLrc(
			'[00:01.00]<00:01.00>Hel<00:01.20>lo, <00:01.50>you<00:02.00>\n[00:05.00]Next',
			9000,
		)

		expect(line).toEqual({
			text: 'Hello, you',
			startMs: 1000,
			endMs: 2000,
			words: [
				{ text: 'Hel', startMs: 1000, endMs: 1200, isPartOfWord: true },
				{ text: 'lo,', startMs: 1200, endMs: 1500, isPartOfWord: false },
				{ text: 'you', startMs: 1500, endMs: 2000, isPartOfWord: false },
			],
		})
	})

	it('ends the last word with its line when its end is missing', () => {
		const [line] = parseLrc('[00:01.00]<00:01.00>One <00:02.00>two\n[00:04.00]Next', 9000)

		expect(line?.words?.at(-1)).toMatchObject({ text: 'two', endMs: 4000 })
	})

	it('tells two singers apart', () => {
		const lines = parseLrc('[00:01.00]v1: One\n[00:02.00]v2: Two', 9000)

		expect(lines.map(({ text, speaker }) => [text, speaker])).toEqual([
			['One', 'v1'],
			['Two', 'v2'],
		])
	})

	it('keeps lines with the same time, which are often translations', () => {
		const lines = parseLrc('[00:01.00]Hallo\n[00:01.00]Hello\n[00:03.00]Next', 9000)

		expect(lines.slice(0, 2).map((line) => line.endMs)).toEqual([3000, 3000])
	})

	it('finds nothing without times', () => {
		expect(parseLrc('just text\n[Chorus]', 9000)).toEqual([])
		expect(parseLrc('', 9000)).toEqual([])
	})
})
