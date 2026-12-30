import { describe, expect, it } from 'vitest'
import { getNowPlaying } from '../now-playing.ts'

const track = { name: 'Song', fileName: 'song.mp3', artists: ['A', 'B'], album: 'Album' }

const APP_NAME = /adi music|discover/i

describe('getNowPlaying', () => {
	it('describes a tagged track', () => {
		expect(getNowPlaying(track)).toEqual({ title: 'Song', artist: 'A, B', album: 'Album' })
	})

	it.each(['', '   ', '~\0unknown', '01. My song (live).flac'])(
		'uses the file name instead of the title %j',
		(name) => {
			expect(
				getNowPlaying({ ...track, name, fileName: '01. My song (live).flac' }).title,
			).toBe('01. My song (live)')
		},
	)

	it('keeps dots that are not a file extension', () => {
		expect(getNowPlaying({ ...track, name: '', fileName: 'Mr. Brightside' }).title).toBe(
			'Mr. Brightside',
		)
	})

	it('never uses the name of the app or a page', () => {
		const { title } = getNowPlaying({ name: '', fileName: '', artists: [], album: '' })

		expect(title).not.toBe('')
		expect(title).not.toMatch(APP_NAME)
	})

	it('leaves out placeholders', () => {
		expect(
			getNowPlaying({ ...track, artists: ['Unknown artist'], album: 'Single' }),
		).toMatchObject({ artist: '', album: undefined })
	})
})
