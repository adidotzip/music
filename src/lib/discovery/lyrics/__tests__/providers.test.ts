import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hasOnlineCatalog } from '#lib/platform/desktop.ts'
import { requestLyricsService } from '#lib/platform/lyrics-service.ts'
import {
	getSpicyLyricsKeyStatus,
	invalidateSpicyLyricsKeyStatus,
} from '#lib/platform/spicy-lyrics-key.ts'
import { requestSpicyLyricsPage } from '#lib/platform/spicy-lyrics-page.ts'
import { getInnerTubeLyrics } from '../../innertube.ts'
import { adiLyrics } from '../providers/adi-lyrics.ts'
import { betterLyrics } from '../providers/better-lyrics.ts'
import { LYRICS_PROVIDERS } from '../providers/index.ts'
import { lrcRed } from '../providers/lrc-red.ts'
import { lrclib } from '../providers/lrclib.ts'
import { lrcmux } from '../providers/lrcmux.ts'
import type { LyricsProvider } from '../providers/provider.ts'
import { spicyLyrics } from '../providers/spicy-lyrics.ts'
import { unison } from '../providers/unison.ts'
import { youtubeMusic } from '../providers/youtube-music.ts'
import { LyricsRequestError } from '../request.ts'
import { describeTtml, getTtmlText } from '../ttml.ts'
import type { LyricsQuery } from '../types.ts'

vi.mock('#lib/platform/desktop.ts', () => ({ hasOnlineCatalog: vi.fn(() => true) }))
vi.mock('#lib/platform/lyrics-service.ts', () => ({ requestLyricsService: vi.fn() }))
vi.mock('#lib/platform/spicy-lyrics-key.ts', () => ({
	getSpicyLyricsKeyStatus: vi.fn(),
	invalidateSpicyLyricsKeyStatus: vi.fn(),
}))
const sdk = vi.hoisted(() => ({
	getLyrics: vi.fn(),
	search: vi.fn(),
	setChallengeContainer: vi.fn(),
	destroy: vi.fn(),
}))
vi.mock('@spicylyrics/client-sdk', () => ({
	createClient: () => sdk,
	isSpicyLyricsError: (error: unknown) =>
		error instanceof Error && error.name === 'SpicyLyricsError',
}))
vi.mock('#lib/platform/spicy-lyrics-page.ts', () => ({ requestSpicyLyricsPage: vi.fn() }))
vi.mock('../../innertube.ts', () => ({ getInnerTubeLyrics: vi.fn() }))

const query: LyricsQuery = {
	title: 'Lantern',
	artist: 'The Harbors, Mira',
	artists: ['The Harbors', 'Mira'],
	album: 'Tides',
	durationSeconds: 60.4,
}
const TTML =
	'<tt xmlns="http://www.w3.org/ns/ttml"><body><div><p begin="1" end="3"><span begin="1" end="2">Light</span> <span begin="2" end="3">up</span></p></div></body></tt>'

interface Answer {
	status?: number
	body?: unknown
	retryAfter?: number
}

/** Answers requests by the path they ask for, everything else is not found. */
const serve = (answers: Record<string, Answer>): void => {
	vi.mocked(requestLyricsService).mockImplementation((url) => {
		const { pathname } = new URL(url)
		const { status = 200, body, retryAfter } = answers[pathname] ?? { status: 404, body: {} }

		return Promise.resolve({
			status,
			retryAfter,
			body: typeof body === 'string' ? body : JSON.stringify(body),
		})
	})
}

const getRequests = (): URL[] =>
	vi.mocked(requestLyricsService).mock.calls.map(([url]) => new URL(url))

const find = (provider: LyricsProvider, changes: Partial<LyricsQuery> = {}) =>
	provider.find({ ...query, ...changes }, new AbortController().signal)

beforeEach(() => {
	vi.mocked(hasOnlineCatalog).mockReturnValue(true)
	vi.mocked(getSpicyLyricsKeyStatus).mockResolvedValue({ state: 'valid', isPersistent: true })
})

afterEach(() => {
	vi.useRealTimers()
	vi.resetAllMocks()
})

describe('every provider that is asked over the network', () => {
	const providers = LYRICS_PROVIDERS.filter((provider) => provider !== youtubeMusic)

	it.each(providers)('$id has nothing for an unknown song', async (provider) => {
		serve({})

		expect(await find(provider)).toBeUndefined()
	})

	it.each(providers)('$id survives answers without the expected fields', async (provider) => {
		for (const body of [{}, [], null, { lyrics: null, hits: [{}], results: 1, data: 'x' }]) {
			vi.mocked(requestLyricsService).mockResolvedValue({
				status: 200,
				body: JSON.stringify(body),
				retryAfter: undefined,
			})

			expect(await find(provider)).toBeUndefined()
		}
	})

	it.each(providers)('$id reports what is no JSON', async (provider) => {
		vi.mocked(requestLyricsService).mockResolvedValue({
			status: 200,
			body: '<html>',
			retryAfter: undefined,
		})

		await expect(find(provider)).rejects.toMatchObject({ kind: 'invalid-response' })
	})

	it.each(providers)('$id reports an outage after trying once more', async (provider) => {
		vi.useFakeTimers()
		vi.mocked(requestLyricsService).mockResolvedValue({
			status: 503,
			body: '',
			retryAfter: undefined,
		})
		const result = expect(find(provider)).rejects.toMatchObject({ kind: 'server' })
		await vi.runAllTimersAsync()

		await result
		expect(requestLyricsService).toHaveBeenCalledTimes(2)
	})

	it.each(providers)('$id does not repeat requests over its limit', async (provider) => {
		vi.mocked(requestLyricsService).mockResolvedValue({ status: 429, body: '', retryAfter: 30 })

		await expect(find(provider)).rejects.toMatchObject({
			kind: 'rate-limited',
			retryAfterSeconds: 30,
		})
		expect(requestLyricsService).toHaveBeenCalledTimes(1)
	})
})

describe('requests', () => {
	it('gives up after a while', async () => {
		vi.useFakeTimers()
		vi.spyOn(AbortSignal, 'timeout').mockImplementation((milliseconds) => {
			const controller = new AbortController()
			setTimeout(() => controller.abort(), milliseconds)

			return controller.signal
		})
		vi.mocked(requestLyricsService).mockImplementation(
			(_url, signal) =>
				new Promise((_resolve, reject) => {
					signal.addEventListener('abort', () => reject(signal.reason))
				}),
		)
		const result = expect(find(unison)).rejects.toMatchObject({ kind: 'timeout' })
		await vi.runAllTimersAsync()

		await result
		vi.restoreAllMocks()
	})

	it('names neither the song nor the address in errors', async () => {
		serve({ '/lyrics': { status: 400, body: {} } })
		const error = await find(unison).catch((reason: unknown) => reason)

		expect(error).toBeInstanceOf(LyricsRequestError)
		expect(String(error)).toBe('LyricsRequestError: unison.betterlyrics.org: invalid-response')
	})
})

describe('Spicy Lyrics', () => {
	const contributor = (id: string, username: string, rest = {}) => ({
		id,
		username,
		url: `https://spicylyrics.org/uid/${id}`,
		...rest,
	})
	const syllable = (Text: string, StartTime: number, EndTime: number, IsPartOfWord = false) => ({
		Text,
		StartTime,
		EndTime,
		IsPartOfWord,
	})
	const body = {
		Type: 'Syllable',
		Content: [
			{
				Type: 'Vocal',
				OppositeAligned: true,
				Lead: {
					StartTime: 1,
					EndTime: 3,
					Syllables: [
						syllable('Lan', 1, 1.5, true),
						syllable('tern,', 1.5, 2),
						syllable('glow', 2, 3),
					],
				},
				Background: [{ StartTime: 2.5, EndTime: 4, Syllables: [syllable('ooh', 2.5, 4)] }],
			},
		],
		id: 'spotify1',
		source: 'spicy_lyrics',
		UploadAttribution: {
			Uploader: contributor('1', 'ada', {
				avatar: 'https://cdn.discordapp.com/avatars/1/a.webp',
				hasProfileBanner: true,
			}),
			Maker: contributor('2', 'ben', { avatar: null, hasProfileBanner: false }),
		},
	}
	const track = {
		id: 'spotify1',
		title: 'Lantern',
		artists: ['The Harbors'],
		duration: 60,
		tier: 'exact',
	}
	const search = (results: unknown[]) => ({ body: { Body: { results }, Status: 200 } })

	it('searches the song and keeps syllables, singers and background vocals', async () => {
		serve({
			'/v1/tracks/search': search([{ ...track, id: 'cover', tier: 'other_artist' }, track]),
			'/v1/lyrics/spotify1': { body: { Body: body, Status: 200 } },
		})
		const lyrics = await find(spicyLyrics)

		expect(lyrics).toMatchObject({
			sync: 'word',
			timing: 'provider',
			source: { name: 'Spicy Lyrics' },
			maxStorageDays: 30,
			attribution: {
				uploader: {
					id: '1',
					name: 'ada',
					avatarUrl: 'https://cdn.discordapp.com/avatars/1/a.webp',
					profileUrl: 'https://spicylyrics.org/uid/1',
					hasProfileBanner: true,
				},
				maker: { id: '2', name: 'ben', avatarUrl: undefined, hasProfileBanner: false },
			},
		})
		expect(getTtmlText(lyrics?.ttml ?? '')).toBe('Lantern, glowooh')
		expect(lyrics?.ttml).toContain('ttm:agent="v2"')
		expect(getRequests()[0]?.searchParams.get('artist')).toBe('The Harbors')
	})

	it('credits nobody when the lyrics are not from the community', async () => {
		serve({
			'/v1/tracks/search': search([track]),
			'/v1/lyrics/spotify1': { body: { Body: { ...body, source: 'apple_music' } } },
		})
		const lyrics = await find(spicyLyrics)

		expect(lyrics?.attribution).toBeUndefined()
		expect(lyrics?.source?.name).toBe('Spicy Lyrics (Apple Music)')
	})

	it('makes up neither contributors nor links', async () => {
		const attribution = {
			Uploader: { id: '1', username: 'ada', avatar: 'http://x.test/a', url: 'javascript:1' },
			Maker: { id: '2' },
		}
		serve({
			'/v1/tracks/search': search([track]),
			'/v1/lyrics/spotify1': { body: { Body: { ...body, UploadAttribution: attribution } } },
		})

		expect((await find(spicyLyrics))?.attribution).toEqual({
			uploader: { id: '1', name: 'ada', avatarUrl: undefined, profileUrl: undefined },
			maker: undefined,
		})
	})

	it('reads lyrics by line and without times', async () => {
		const line = {
			Type: 'Line',
			Content: [{ Type: 'Vocal', Text: 'Glow', StartTime: 1, EndTime: 2 }],
		}
		const answers = { '/v1/tracks/search': search([track]) }
		serve({ ...answers, '/v1/lyrics/spotify1': { body: { Body: line } } })
		expect(await find(spicyLyrics)).toMatchObject({ sync: 'line', timing: 'provider' })

		const untimed = { Type: 'Static', Lines: [{ Text: 'Glow' }] }
		serve({ ...answers, '/v1/lyrics/spotify1': { body: { Body: untimed } } })
		expect(await find(spicyLyrics)).toMatchObject({ sync: 'plain', timing: 'estimated' })
	})

	it('needs no search for a known recording', async () => {
		serve({ '/v1/lyrics/USABC1234567': { body: { Body: body } } })

		expect(await find(spicyLyrics, { isrc: 'USABC1234567' })).toMatchObject({
			isMatchedById: true,
		})
		expect(requestLyricsService).toHaveBeenCalledTimes(1)
	})

	describe('in the apps without a key that works', () => {
		const answerPage = () =>
			vi
				.mocked(requestSpicyLyricsPage)
				.mockImplementation((method) =>
					Promise.resolve((method === 'search' ? { results: [track] } : body) as never),
				)

		beforeEach(() => {
			vi.spyOn(console, 'warn').mockImplementation(() => {})
		})

		it.each(['missing', 'invalid'] as const)('uses the SDK when it is %s', async (state) => {
			vi.mocked(getSpicyLyricsKeyStatus).mockResolvedValue({ state, isPersistent: true })
			answerPage()

			expect(await find(spicyLyrics)).toMatchObject({ source: { name: 'Spicy Lyrics' } })
			expect(vi.mocked(requestSpicyLyricsPage).mock.calls.map((call) => call[1])).toEqual([
				{ title: 'Lantern', artist: 'The Harbors', album: 'Tides', duration: 60, limit: 5 },
				'spotify1',
			])
			expect(requestLyricsService).not.toHaveBeenCalled()
			expect(sdk.search).not.toHaveBeenCalled()
		})

		it('uses the SDK when the credential store is locked', async () => {
			vi.mocked(getSpicyLyricsKeyStatus).mockRejectedValue('locked')
			answerPage()

			expect(await find(spicyLyrics)).toMatchObject({ sync: 'word' })
		})

		it('goes on with the SDK once the key was refused', async () => {
			serve({ '/v1/tracks/search': { status: 401, body: {} } })
			answerPage()

			expect(await find(spicyLyrics)).toMatchObject({ sync: 'word' })
			expect(invalidateSpicyLyricsKeyStatus).toHaveBeenCalledTimes(1)
			expect(requestLyricsService).toHaveBeenCalledTimes(1)
		})

		it('keeps to the key during an outage', async () => {
			serve({ '/v1/tracks/search': { status: 429, body: {} } })

			await expect(find(spicyLyrics)).rejects.toMatchObject({ kind: 'rate-limited' })
			expect(requestSpicyLyricsPage).not.toHaveBeenCalled()
		})

		it.each([
			['frame_blocked', 'network'],
			['origin_not_allowed', 'unauthorized'],
			[new Error('broken'), 'server'],
		])('reports %s of the page as %s', async (error, kind) => {
			vi.mocked(getSpicyLyricsKeyStatus).mockResolvedValue({
				state: 'missing',
				isPersistent: true,
			})
			vi.mocked(requestSpicyLyricsPage).mockRejectedValue(error)

			await expect(find(spicyLyrics)).rejects.toMatchObject({ kind })
		})
	})

	describe('on the website', () => {
		const sdkError = (code: string) =>
			Object.assign(new Error(code), { name: 'SpicyLyricsError', code })

		beforeEach(() => {
			vi.mocked(hasOnlineCatalog).mockReturnValue(false)
			vi.spyOn(console, 'warn').mockImplementation(() => {})
			sdk.search.mockResolvedValue({ results: [track] })
			sdk.getLyrics.mockResolvedValue(body)
		})

		it('loads community lyrics with their credits through the SDK', async () => {
			expect(await find(spicyLyrics)).toMatchObject({
				sync: 'word',
				maxStorageDays: 30,
				source: { name: 'Spicy Lyrics' },
				attribution: { uploader: { name: 'ada' }, maker: { name: 'ben' } },
			})
			expect(sdk.search).toHaveBeenCalledWith({
				title: 'Lantern',
				artist: 'The Harbors',
				album: 'Tides',
				duration: 60,
				limit: 5,
			})
			expect(sdk.getLyrics).toHaveBeenCalledWith('spotify1')
			expect(requestLyricsService).not.toHaveBeenCalled()
		})

		it('names Apple Music and credits nobody for its lyrics', async () => {
			const { UploadAttribution: _, ...rest } = body
			sdk.getLyrics.mockResolvedValue({ ...rest, source: 'apple_music' })
			const lyrics = await find(spicyLyrics)

			expect(lyrics?.source?.name).toBe('Spicy Lyrics (Apple Music)')
			expect(lyrics?.attribution).toBeUndefined()
		})

		it('searches the song when its ISRC is unknown', async () => {
			sdk.getLyrics.mockRejectedValueOnce(sdkError('track_not_found'))

			expect(await find(spicyLyrics, { isrc: 'us-abc-12-34567' })).toMatchObject({
				sync: 'word',
			})
			expect(sdk.getLyrics.mock.calls).toEqual([['USABC1234567'], ['spotify1']])
		})

		it('has nothing when there are no lyrics', async () => {
			sdk.getLyrics.mockRejectedValue(sdkError('lyrics_not_found'))

			expect(await find(spicyLyrics)).toBeUndefined()
		})

		it.each([
			['origin_not_allowed', 'unauthorized'],
			['rate_limited', 'rate-limited'],
			['frame_blocked', 'network'],
			['internal_error', 'server'],
		])('reports %s as %s', async (code, kind) => {
			sdk.search.mockRejectedValue(sdkError(code))

			await expect(find(spicyLyrics)).rejects.toMatchObject({ kind })
			expect(invalidateSpicyLyricsKeyStatus).not.toHaveBeenCalled()
		})

		it('reports that the SDK could not be loaded', async () => {
			sdk.search.mockRejectedValue(new TypeError('Failed to fetch module'))

			await expect(find(spicyLyrics)).rejects.toMatchObject({ kind: 'network' })
		})

		it('stops waiting once the lyrics are not needed anymore', async () => {
			sdk.search.mockReturnValue(new Promise(() => {}))
			const controller = new AbortController()
			const result = spicyLyrics.find(query, controller.signal)
			controller.abort(new Error('skipped'))

			await expect(result).rejects.toThrow('skipped')
		})
	})
})

describe('Unison', () => {
	const data = {
		videoId: 'video1',
		song: 'Lantern',
		artist: 'The Harbors',
		album: 'Tides',
		lyrics: TTML,
		format: 'ttml',
		syncType: 'richsync',
		matchedBy: 'song_artist',
		submitter: {
			keyId: 'abc',
			displayName: 'ada',
			avatarUrl: 'https://cdn.discordapp.com/avatars/1/a.png',
		},
	}
	const answer = (changes = {}) => ({
		'/lyrics': { body: { success: true, data: { ...data, ...changes } } },
	})

	it('credits the service and the submitter, both with a link', async () => {
		serve(answer())

		expect(await find(unison)).toMatchObject({
			ttml: TTML,
			sync: 'word',
			source: { name: 'Unison', url: 'https://unison.betterlyrics.org/song/video1' },
			attribution: {
				uploader: {
					name: 'ada',
					avatarUrl: 'https://cdn.discordapp.com/avatars/1/a.png',
					profileUrl: 'https://unison.betterlyrics.org/curator/abc',
				},
			},
			metadata: { title: 'Lantern', artists: ['The Harbors'] },
			isMatchedById: false,
		})
	})

	it('reads LRC, and lyrics without a submitter', async () => {
		serve(answer({ format: 'lrc', lyrics: '[00:01.00]Glow', submitter: undefined }))
		const lyrics = await find(unison)

		expect(lyrics?.sync).toBe('line')
		expect(lyrics?.attribution).toBeUndefined()
	})

	it('trusts the same video, but not one that is only linked to it', async () => {
		serve(answer({ matchedBy: undefined }))
		expect(await find(unison, { youtubeVideoId: 'video1' })).toMatchObject({
			isMatchedById: true,
		})
		serve(answer({ matchedBy: 'linked_video' }))
		expect(await find(unison, { youtubeVideoId: 'video1' })).toMatchObject({
			isMatchedById: false,
		})
	})
})

describe('Adi Lyrics', () => {
	const answer = (lyrics: object, rest = {}) => ({
		'/api/lyrics': { body: { found: true, lyrics, ...rest } },
	})
	const getSource = async (body: object) => {
		const { lyrics = {}, ...rest } = body as { lyrics?: object }
		serve(answer({ plainLyrics: 'Glow', ...lyrics }, rest))

		return (await find(adiLyrics))?.source?.name
	}

	it('sends the length in seconds and the complete credit', async () => {
		serve(answer({ ttml: TTML, provider: 'adi-lyrics' }))

		expect(await find(adiLyrics)).toMatchObject({
			sync: 'word',
			source: { name: 'Adi Lyrics' },
		})
		const [url] = getRequests()
		expect(url?.searchParams.get('duration')).toBe('60')
		expect(url?.searchParams.get('artist')).toBe('The Harbors, Mira')
		await find(adiLyrics, { album: undefined })
		expect(getRequests()[1]?.searchParams.has('album')).toBe(false)
	})

	it.each([
		['musixmatch', 'Musixmatch'],
		['LRC_Red', 'LRC.red'],
		['qqmusic', 'QQ Music'],
		['netease', 'NetEase Cloud Music'],
		['Some New Provider', 'Some New Provider'],
	])('names the provider %s', async (provider, name) => {
		expect(await getSource({ lyrics: { provider } })).toBe(name)
	})

	it('skips labels that only describe storage', async () => {
		expect(await getSource({ lyrics: { provider: 'cache' }, sources: ['lrclib'] })).toBe(
			'LRCLIB',
		)
		expect(await getSource({ lyrics: { provider: 'local' } })).toBeUndefined()
	})

	it('claims no source when it is not known which provider was chosen', async () => {
		const lyrics = { provider: 'cache' }
		const genius = { provider: 'genius', ok: true }

		expect(await getSource({ lyrics, providerStatuses: [genius] })).toBe('Genius')
		expect(
			await getSource({
				lyrics,
				providerStatuses: [genius, { provider: 'lrclib', ok: true }],
			}),
		).toBeUndefined()
	})

	it('does not take the repeated search for a verified song', async () => {
		const repeated = {
			track: 'Lantern',
			artist: 'The Harbors',
			duration: 60,
			plainLyrics: 'Glow',
		}
		serve(answer({ ...repeated, provider: 'youtube-music' }))
		expect(await find(adiLyrics)).toBeUndefined()

		const metadata = { track: 'Lantern', artist: 'The Harbors', duration: 60.2 }
		serve(answer({ ...repeated, provider: 'youtube-music', metadata }))
		expect((await find(adiLyrics))?.metadata?.durationSeconds).toBe(60.2)
		serve(answer({ ...repeated, provider: 'musixmatch' }))
		expect((await find(adiLyrics))?.metadata).toBeUndefined()
	})

	it('passes on who made community lyrics', async () => {
		const Uploader = { id: '1', username: 'ada' }
		serve(answer({ ttml: TTML, UploadAttribution: { Uploader } }))

		expect((await find(adiLyrics))?.attribution?.uploader?.name).toBe('ada')
	})
})

describe('LRC.red', () => {
	const hit = { isrc: 'USABC1234567', title: 'Lantern', artist: 'The Harbors', duration: 60.1 }
	const line = {
		text: 'Lantern glow',
		begin: 1,
		end: 3,
		voice: 'b',
		words: [
			[
				{ text: 'Lan', begin: 1, end: 1.5 },
				{ text: 'tern', begin: 1.5, end: 2 },
			],
			[{ text: 'glow', begin: 2, end: 3 }],
		],
	}

	it('skips remixes that are listed first', async () => {
		serve({
			'/match.json': {
				body: { hits: [{ ...hit, isrc: 'X', title: 'Lantern (Remix)' }, hit] },
			},
			'/s/USABC1234567.song.json': { body: { lyrics: { sync: 'word', lines: [line] } } },
		})
		const lyrics = await find(lrcRed)

		expect(lyrics).toMatchObject({
			sync: 'word',
			timing: 'provider',
			source: { name: 'LRC.red' },
		})
		expect(lyrics?.ttml).toContain('Lan</span><span')
		expect(getTtmlText(lyrics?.ttml ?? '')).toBe('Lantern glow')
	})

	it('marks times that a model made up', async () => {
		serve({ '/s/USABC1234567.song.json': { body: { source: TTML, byModel: true } } })

		expect(await find(lrcRed, { isrc: 'USABC1234567' })).toMatchObject({ timing: 'estimated' })
	})
})

describe('LRCLIB', () => {
	const record = {
		id: 7,
		trackName: 'Lantern',
		artistName: 'The Harbors',
		duration: 60,
		syncedLyrics: '[00:01.00]Glow',
		plainLyrics: 'Glow',
	}

	it('uses word times when there are some', async () => {
		const lyricsfile =
			'lines:\n- text: Glow on\n  start_ms: 1\n  end_ms: 9\n  words:\n  - text: "Glow "\n    start_ms: 1\n  - text: on\n    start_ms: 5'
		serve({ '/api/get': { body: { ...record, hasWordSync: true, lyricsfile } } })

		expect(await find(lrclib)).toMatchObject({ sync: 'word' })
		expect(requestLyricsService).toHaveBeenCalledTimes(1)
	})

	it('searches when there is no exact match, and skips other lengths', async () => {
		const listed = { ...record, hasSyncedLyrics: true }
		serve({
			'/api/v2/search': { body: [{ ...listed, id: 1, duration: 95 }, listed] },
			'/api/get/7': { body: record },
		})

		expect(await find(lrclib)).toMatchObject({ sync: 'line', source: { name: 'LRCLIB' } })
	})
})

describe('lrcmux', () => {
	const answer = (meta: object, lines: unknown[]) => ({
		'/get': {
			body: { track: { title: 'Lantern', artist: 'The Harbors', duration: 60 }, meta, lines },
		},
	})

	it('names the service behind it and reads words', async () => {
		const words = [
			{ text: 'Lan', start: 1000, end: 1500 },
			{ text: 'tern ', start: 1500, end: 2000 },
			{ text: 'glow', start: 2000, end: 3000 },
		]
		serve(
			answer({ level: 'word', source: { id: 'deezer', name: 'Deezer' } }, [
				{ text: 'Lantern glow', start: 1000, end: 3000, words },
				{ text: '' },
			]),
		)
		const lyrics = await find(lrcmux)

		expect(lyrics).toMatchObject({ sync: 'word', source: { name: 'Deezer' } })
		expect(getTtmlText(lyrics?.ttml ?? '')).toBe('Lantern glow')
	})

	it('reads untimed lyrics, and has none for instrumental songs', async () => {
		serve(answer({ level: 'none' }, [{ text: 'Glow' }]))
		expect(await find(lrcmux)).toMatchObject({ sync: 'plain', timing: 'estimated' })
		serve(answer({ level: 'none', instrumental: true }, []))
		expect(await find(lrcmux)).toBeUndefined()
	})
})

describe('Better Lyrics', () => {
	it('reads TTML and treats songs it has not stored as unknown', async () => {
		serve({ '/getLyrics': { body: { ttml: TTML } } })
		expect(await find(betterLyrics)).toMatchObject({
			sync: 'word',
			source: { name: 'Better Lyrics' },
		})
		serve({ '/getLyrics': { status: 401, body: { error: 'API key required' } } })
		expect(await find(betterLyrics)).toBeUndefined()
	})

	it('is only asked by the apps', () => {
		vi.mocked(hasOnlineCatalog).mockReturnValue(false)
		expect(betterLyrics.isAvailable(query)).toBe(false)
	})
})

describe('YouTube Music', () => {
	it('reads the transcript of the video', async () => {
		vi.mocked(getInnerTubeLyrics).mockResolvedValue({
			videoId: 'video1',
			cues: [
				{ startOffsetMs: 500, text: 'Glow' },
				{ startOffsetMs: 2000, text: ' ' },
				{ startOffsetMs: 3000, text: 'On' },
			],
		})
		const lyrics = await find(youtubeMusic, { youtubeVideoId: 'video1' })

		expect(lyrics).toMatchObject({ sync: 'line', isMatchedById: true })
		expect(describeTtml(lyrics?.ttml ?? '')?.lastStartMs).toBe(3000)
	})

	it('is only asked for songs with a video', () => {
		expect(youtubeMusic.isAvailable(query)).toBe(false)
		expect(youtubeMusic.isAvailable({ ...query, youtubeVideoId: 'video1' })).toBe(true)
	})
})
