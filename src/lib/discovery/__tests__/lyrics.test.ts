import { afterEach, describe, expect, it, vi } from 'vitest'
import { getInnerTubeLyrics } from '#lib/discovery/innertube.ts'
import {
	clearLyricsCache,
	findLyrics,
	getLyricsSource,
	lrcToTtml,
	plainLyricsToTtml,
} from '#lib/discovery/lyrics.ts'
import { hasOnlineCatalog } from '#lib/platform/desktop.ts'

vi.mock('#lib/discovery/innertube.ts', () => ({ getInnerTubeLyrics: vi.fn() }))
vi.mock('#lib/platform/desktop.ts', () => ({ hasOnlineCatalog: vi.fn() }))

const query = {
	title: 'Song',
	artist: 'Artist',
	album: 'Single',
	durationSeconds: 60,
	youtubeVideoId: 'video',
}

const mockApi = (response: Response) => {
	const fetchMock = vi.fn((_url: string) => Promise.resolve(response))
	vi.stubGlobal('fetch', fetchMock)

	return fetchMock
}

describe('ttml conversion', () => {
	it('ends every line where the next one starts', () => {
		const ttml = lrcToTtml('[00:01.50]First\n[00:03.250]\n[01:02]Second', 65_000)

		expect(ttml).toContain('<p begin="00:00:01.500" end="00:01:02.000">First</p>')
		expect(ttml).toContain('<p begin="00:01:02.000" end="00:01:05.000">Second</p>')
	})

	it('escapes markup', () => {
		expect(plainLyricsToTtml('<b> & "you"', 1000)).toContain('&lt;b&gt; &amp; &quot;you&quot;')
	})

	it('returns nothing without text', () => {
		expect(lrcToTtml('no timestamps', 1000)).toBeUndefined()
		expect(plainLyricsToTtml(' \n ', 1000)).toBeUndefined()
	})
})

describe('lyrics source', () => {
	it('skips labels that only describe storage', () => {
		expect(getLyricsSource({ lyrics: { provider: 'cache' }, sources: ['lrclib'] })).toBe(
			'LRCLIB',
		)
		expect(getLyricsSource({ lyrics: { provider: 'local' } })).toBeUndefined()
	})

	it('shows the actual provider when the API marks lyrics as locally stored', () => {
		expect(
			getLyricsSource({
				lyrics: { provider: 'local' },
				sources: ['lrc-red'],
			}),
		).toBe('LRC.red')
	})

	it.each([
		['musixmatch', 'Musixmatch'],
		['Genius', 'Genius'],
		['LRC_Red', 'LRC.red'],
		['community', 'Community Lyrics'],
		['YouTube Music', 'YouTube Music'],
		['Some New Provider', 'Some New Provider'],
	])('names the provider %s', (provider, name) => {
		expect(getLyricsSource({ lyrics: { provider } })).toBe(name)
	})

	it('claims no source when it is not known which provider was chosen', () => {
		const lyrics = { provider: 'cache' }
		const genius = { provider: 'genius', ok: true }

		expect(getLyricsSource({ lyrics, providerStatuses: [genius] })).toBe('Genius')
		expect(
			getLyricsSource({
				lyrics,
				providerStatuses: [genius, { provider: 'lrclib', ok: true }],
			}),
		).toBeUndefined()
	})
})

describe('findLyrics', () => {
	afterEach(() => {
		clearLyricsCache()
		vi.unstubAllGlobals()
		vi.restoreAllMocks()
		vi.resetAllMocks()
	})

	it('sends the duration in seconds and no placeholder album', async () => {
		const fetchMock = mockApi(
			Response.json({ lyrics: { ttml: '<tt/>', provider: 'adi-lyrics' } }),
		)

		expect(await findLyrics(query)).toEqual({ ttml: '<tt/>', source: 'Adi Lyrics' })
		const url = new URL(fetchMock.mock.calls[0]?.[0] ?? '')
		expect(url.searchParams.get('duration')).toBe('60')
		expect(url.searchParams.has('album')).toBe(false)
	})

	it('falls back to the YouTube transcript', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {})
		mockApi(new Response(null, { status: 500 }))
		vi.mocked(hasOnlineCatalog).mockReturnValue(true)
		vi.mocked(getInnerTubeLyrics).mockResolvedValue({
			videoId: 'video',
			cues: [{ startOffsetMs: 500, text: 'Hello' }],
		})

		const lyrics = await findLyrics(query)

		expect(lyrics?.source).toBe('YouTube Music')
		expect(lyrics?.ttml).toContain('Hello')
	})

	it('asks once for the same song', async () => {
		const fetchMock = mockApi(Response.json({ lyrics: { ttml: '<tt/>' } }))

		const [first, second] = await Promise.all([findLyrics(query), findLyrics({ ...query })])

		expect(first).toBe(second)
		expect(fetchMock).toHaveBeenCalledTimes(1)
	})

	it('asks again for a different song, and when nothing was found', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => Response.json({ found: false })),
		)

		await findLyrics(query)
		await findLyrics(query)
		await findLyrics({ ...query, title: 'Other' })

		expect(fetch).toHaveBeenCalledTimes(3)
	})

	it('finds nothing in a browser when the API has no match', async () => {
		mockApi(Response.json({ found: false }))

		expect(await findLyrics(query)).toBeUndefined()
		expect(getInnerTubeLyrics).not.toHaveBeenCalled()
	})
})
