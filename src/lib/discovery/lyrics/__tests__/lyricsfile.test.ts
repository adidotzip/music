import { expect, it } from 'vitest'
import { parseLyricsfile } from '../lyricsfile.ts'

const FILE = `version: '1.0'
metadata:
  title: Lantern
  duration_ms: 20000
lines:
- text: I'm here
  start_ms: 1000
  end_ms: 3000
  words:
  - text: 'I''m '
    start_ms: 1000
  - text: here
    start_ms: 1500
- text: "Say \\"hi\\""
  start_ms: 4000
plain: |-
  I'm here
  text: not a line
`

it('reads lines and words', () => {
	expect(parseLyricsfile(FILE)).toEqual([
		{
			text: "I'm here",
			startMs: 1000,
			endMs: 3000,
			words: [
				{ text: "I'm", startMs: 1000, endMs: 1500, isPartOfWord: false },
				{ text: 'here', startMs: 1500, endMs: 3000, isPartOfWord: false },
			],
		},
		{ text: 'Say "hi"', startMs: 4000, endMs: 4000, words: undefined },
	])
})

it('leaves files alone that it does not understand', () => {
	expect(parseLyricsfile('lines:\n- text: |-\n    Two\n    rows\n  start_ms: 1')).toBeUndefined()
	expect(parseLyricsfile('lines:\n- text: No time')).toBeUndefined()
	expect(parseLyricsfile('')).toBeUndefined()
})

it('has no words for a line when they do not make it up', () => {
	const broken = FILE.replace('- text: here\n    start_ms: 1500\n', '')

	expect(parseLyricsfile(broken)?.[0]?.words).toBeUndefined()
})
