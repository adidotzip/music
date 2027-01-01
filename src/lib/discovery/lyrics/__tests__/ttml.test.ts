import { describe, expect, it } from 'vitest'
import { describeTtml, getTtmlText, linesToTtml, plainLyricsToTtml } from '../ttml.ts'

const word = (text: string, startMs: number, endMs: number) => ({ text, startMs, endMs })

describe('linesToTtml', () => {
	it('keeps words, singers, background vocals and translations', () => {
		const ttml = linesToTtml([
			{
				text: 'Hello you',
				startMs: 1000,
				endMs: 3000,
				words: [
					{ ...word('Hel', 1000, 1200), isPartOfWord: true },
					word('lo', 1200, 1500),
					word('you', 1500, 2000),
				],
				background: [word('ooh', 2000, 3000)],
				speaker: 'v2',
				translation: 'Hallo <du>',
				pronunciation: 'he-lo',
			},
		])

		expect(ttml).toContain(
			'<span begin="00:00:01.000" end="00:00:01.200">Hel</span><span begin="00:00:01.200" end="00:00:01.500">lo</span> <span',
		)
		expect(ttml).toContain('ttm:agent="v2"')
		expect(ttml).toContain(
			'<span ttm:role="x-bg"><span begin="00:00:02.000" end="00:00:03.000">ooh</span></span>',
		)
		expect(ttml).toContain('<text for="L0">Hallo &lt;du&gt;</text>')
		expect(ttml).toContain('<transliteration><text for="L0">he-lo</text>')
	})

	it('stays readable with markup and control characters', () => {
		const ttml = linesToTtml([{ text: '<b> & "you"\u0001', startMs: 0, endMs: 1 }]) ?? ''

		expect(describeTtml(ttml)?.sync).toBe('line')
		expect(getTtmlText(ttml)).toBe('<b> & "you"')
	})

	it('returns nothing without text', () => {
		expect(linesToTtml([{ text: ' ', startMs: 0, endMs: 1 }])).toBeUndefined()
		expect(plainLyricsToTtml(' \n ', 1000)).toBeUndefined()
	})
})

describe('plainLyricsToTtml', () => {
	it('spreads lines over the song without times that were left in the text', () => {
		const ttml = plainLyricsToTtml('First\n[00:12.15] Second', 20_000) ?? ''

		expect(getTtmlText(ttml)).toBe('First\nSecond')
		expect(ttml).toContain('<p begin="00:00:10.000" end="00:00:20.000"')
	})
})

describe('describeTtml', () => {
	const wrap = (body: string) => `<tt xmlns="http://www.w3.org/ns/ttml"><body>${body}</body></tt>`

	it.each([
		[
			'word',
			'<p begin="1.5" end="3"><span begin="1.5" end="2">a</span> <span begin="2" end="3">b</span></p>',
			1500,
		],
		// The whole line in one span is not synchronized by word.
		['line', '<p begin="0:01.5" end="3"><span begin="1.5" end="3">a b</span></p>', 1500],
		['line', '<p begin="00:01:00.000" end="61s">a</p>', 60_000],
		['plain', '<p>a</p><p>b</p>', 0],
	])('recognizes lyrics synchronized by %s', (sync, body, lastStartMs) => {
		expect(describeTtml(wrap(body))).toEqual({ sync, lastStartMs })
	})

	it('refuses what is no TTML or empty', () => {
		expect(describeTtml('<html><p>')).toBeUndefined()
		expect(describeTtml(wrap('<p begin="1" end="2"> </p>'))).toBeUndefined()
	})
})
