import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDatabase } from '#lib/db/database.ts'
import { clearDatabaseStores } from '#lib/db/test-helpers.ts'
import { discardExpiredLyrics, getLyricsKey } from '../cache.ts'
import { clearLyricsLookups, findLyrics, LyricsUnavailableError } from '../find-lyrics.ts'
import { resetProviderHealth } from '../health.ts'
import type { LyricsProvider } from '../providers/provider.ts'
import { LyricsRequestError } from '../request.ts'
import { linesToTtml } from '../ttml.ts'
import type { LyricsQuery, LyricsSync, ProviderLyrics } from '../types.ts'

const registry = vi.hoisted(() => ({ providers: [] as LyricsProvider[] }))
vi.mock('../providers/index.ts', () => ({
	get LYRICS_PROVIDERS() {
		return registry.providers
	},
}))

const DAY_MS = 24 * 60 * 60_000
const query: LyricsQuery = { title: 'Lantern', artist: 'The Harbors', durationSeconds: 60 }
const metadata = { title: 'Lantern', artists: ['The Harbors'], durationSeconds: 60 }

const createLyrics = (sync: LyricsSync, changes: Partial<ProviderLyrics> = {}): ProviderLyrics => ({
	ttml: linesToTtml([{ text: 'Glow', startMs: 1000, endMs: 2000 }]) ?? '',
	sync,
	timing: sync === 'plain' ? 'estimated' : 'provider',
	source: { name: 'Source' },
	metadata,
	...changes,
})

/** Answers after `delay`, and remembers whether it was cancelled meanwhile. */
const createProvider = (
	id: string,
	answer: ProviderLyrics | Error | undefined,
	{ delay = 0, isPreferred = false } = {},
) => {
	const signals: AbortSignal[] = []
	const find = vi.fn(async (_query: LyricsQuery, signal: AbortSignal) => {
		signals.push(signal)
		await new Promise((resolve, reject) => {
			setTimeout(resolve, delay)
			signal.addEventListener('abort', () => reject(signal.reason))
		})
		if (answer instanceof Error) {
			throw answer
		}

		return answer
	})

	return { id, isPreferred, isAvailable: () => true, find, signals }
}

const use = (...providers: LyricsProvider[]) => {
	registry.providers = providers
}

/** Everything but the timers of IndexedDB is under control of the test. */
const settle = async <T>(promise: Promise<T>, milliseconds = 20_000): Promise<T> => {
	promise.catch(() => {})
	for (let step = 0; step < 20; step += 1) {
		for (let i = 0; i < 10; i += 1) {
			await new Promise((resolve) => {
				setImmediate(resolve)
			})
		}
		await vi.advanceTimersByTimeAsync(milliseconds / 20)
	}

	return promise
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
	vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(async () => {
	vi.useRealTimers()
	vi.restoreAllMocks()
	clearLyricsLookups()
	resetProviderHealth()
	await clearDatabaseStores()
})

describe('choosing lyrics', () => {
	it('prefers words to lines, and lines to text', async () => {
		use(
			createProvider('plain', createLyrics('plain')),
			createProvider('line', createLyrics('line')),
			createProvider('word', createLyrics('word')),
		)

		expect((await settle(findLyrics(query)))?.providerId).toBe('word')
	})

	it('prefers lines of the right song to words of a doubtful one', async () => {
		const doubtful = { ...metadata, durationSeconds: 73 }
		use(
			createProvider('word', createLyrics('word', { metadata: doubtful })),
			createProvider('line', createLyrics('line')),
		)

		expect((await settle(findLyrics(query)))?.providerId).toBe('line')
	})

	it('prefers the more trusted provider only between equally good lyrics', async () => {
		use(
			createProvider('first', createLyrics('word')),
			createProvider('second', createLyrics('word')),
		)
		expect((await settle(findLyrics(query)))?.providerId).toBe('first')

		clearLyricsLookups()
		await clearDatabaseStores()
		use(
			createProvider('first', createLyrics('word', { metadata: undefined })),
			createProvider('second', createLyrics('word')),
		)
		expect((await settle(findLyrics(query)))?.providerId).toBe('second')
	})

	it('does not take estimated words for synchronized ones', async () => {
		use(
			createProvider('model', createLyrics('word', { timing: 'estimated' })),
			createProvider('word', createLyrics('word')),
		)

		expect((await settle(findLyrics(query)))?.providerId).toBe('word')
	})

	it('refuses other songs, and lyrics that go on after the end', async () => {
		const long = linesToTtml([{ text: 'Late', startMs: 90_000, endMs: 91_000 }]) ?? ''
		use(
			createProvider(
				'other',
				createLyrics('word', { metadata: { ...metadata, artists: ['Else'] } }),
			),
			createProvider('long', createLyrics('word', { ttml: long })),
		)

		expect(await settle(findLyrics(query))).toBeUndefined()
	})
})

describe('asking providers', () => {
	it('leaves the others alone when a preferred one has words', async () => {
		const other = createProvider('other', createLyrics('word'))
		use(createProvider('preferred', createLyrics('word'), { isPreferred: true }), other)

		expect((await settle(findLyrics(query)))?.providerId).toBe('preferred')
		expect(other.find).not.toHaveBeenCalled()
	})

	it('does not wait for a slow preferred one, and cancels it', async () => {
		const slow = createProvider('slow', createLyrics('word'), {
			delay: 9000,
			isPreferred: true,
		})
		use(slow, createProvider('fast', createLyrics('word')))
		const lyrics = findLyrics(query)
		await settle(Promise.resolve(), 2500)

		expect((await lyrics)?.providerId).toBe('fast')
		expect(slow.signals[0]?.aborted).toBe(true)
	})

	it('goes on without providers that fail', async () => {
		use(
			createProvider('broken', new LyricsRequestError('server', 'x.test'), {
				isPreferred: true,
			}),
			createProvider('works', createLyrics('line')),
		)

		expect((await settle(findLyrics(query)))?.providerId).toBe('works')
	})

	it('tells missing lyrics from providers that cannot be reached', async () => {
		use(createProvider('empty', undefined))
		expect(await settle(findLyrics(query))).toBeUndefined()

		use(createProvider('broken', new LyricsRequestError('network', 'x.test')))
		await expect(settle(findLyrics({ ...query, title: 'Other' }))).rejects.toBeInstanceOf(
			LyricsUnavailableError,
		)
	})

	it('pauses a provider that keeps failing, or asks for a break', async () => {
		const broken = createProvider('broken', new LyricsRequestError('server', 'x.test'))
		const limited = createProvider(
			'limited',
			new LyricsRequestError('rate-limited', 'x.test', 120),
		)
		const refused = createProvider('refused', new LyricsRequestError('unauthorized', 'x.test'))
		use(broken, limited, refused, createProvider('empty', undefined))
		for (let i = 0; i < 5; i += 1) {
			await settle(findLyrics({ ...query, title: `Song ${i}` }), 15_000)
		}

		expect(broken.find).toHaveBeenCalledTimes(3)
		expect(limited.find).toHaveBeenCalledTimes(1)
		expect(refused.find).toHaveBeenCalledTimes(1)

		vi.setSystemTime(Date.now() + 2 * 60 * 60_000)
		await settle(findLyrics({ ...query, title: 'Later' }))
		expect(limited.find).toHaveBeenCalledTimes(2)
	})

	it('shares one lookup, which ends when nobody waits for it anymore', async () => {
		const provider = createProvider('slow', createLyrics('word'), { delay: 5000 })
		use(provider)
		const first = new AbortController()
		const second = new AbortController()
		const lookups = [findLyrics(query, first.signal), findLyrics({ ...query }, second.signal)]
		for (const lookup of lookups) {
			lookup.catch(() => {})
		}
		await settle(Promise.resolve(), 100)
		first.abort()
		expect(provider.signals[0]?.aborted).toBe(false)
		second.abort()
		await settle(Promise.resolve(), 100)

		expect(provider.signals[0]?.aborted).toBe(true)
		expect(provider.find).toHaveBeenCalledTimes(1)
	})
})

describe('cached lyrics', () => {
	/** As if the app was started again. */
	const restart = () => clearLyricsLookups()

	it('need no request, and keep their attribution', async () => {
		const attribution = { uploader: { name: 'ada', avatarUrl: 'https://x.test/a' } }
		const provider = createProvider('word', createLyrics('word', { attribution }))
		use(provider)
		const found = await settle(findLyrics(query))
		restart()

		expect(await settle(findLyrics({ ...query, title: ' LANTERN ' }))).toEqual(found)
		expect(found?.attribution).toEqual(attribution)
		expect(provider.find).toHaveBeenCalledTimes(1)
	})

	it('are not shared by recordings that are known to differ', async () => {
		const provider = createProvider('word', createLyrics('word'))
		use(provider)
		await settle(findLyrics({ ...query, isrc: 'USABC1234567' }))
		await settle(findLyrics({ ...query, isrc: 'us-abc-12-34567' }))
		expect(provider.find).toHaveBeenCalledTimes(1)

		await settle(findLyrics({ ...query, isrc: 'USABC7654321' }))
		expect(provider.find).toHaveBeenCalledTimes(2)
	})

	it('are shown at once when outdated, and renewed for the next time', async () => {
		use(createProvider('old', createLyrics('word')))
		await settle(findLyrics(query))
		restart()
		vi.setSystemTime(Date.now() + 20 * DAY_MS)
		use(createProvider('new', createLyrics('word')))

		expect((await settle(findLyrics(query)))?.providerId).toBe('old')
		await settle(Promise.resolve())
		restart()
		expect((await settle(findLyrics(query)))?.providerId).toBe('new')
	})

	it('are available offline, however old', async () => {
		const provider = createProvider('line', createLyrics('line'))
		use(provider)
		await settle(findLyrics(query))
		restart()
		vi.setSystemTime(Date.now() + 300 * DAY_MS)
		vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)

		expect((await settle(findLyrics(query)))?.providerId).toBe('line')
		expect(provider.find).toHaveBeenCalledTimes(1)
	})

	it('stay when no provider can be reached', async () => {
		use(createProvider('line', createLyrics('line')))
		await settle(findLyrics(query))
		restart()
		use(
			createProvider('broken', new LyricsRequestError('network', 'x.test'), {
				isPreferred: true,
			}),
		)

		expect((await settle(findLyrics(query)))?.providerId).toBe('line')
	})

	it('are replaced right away once a better provider can be asked', async () => {
		use(createProvider('line', createLyrics('line')))
		await settle(findLyrics(query))
		restart()
		use(createProvider('added', createLyrics('word'), { isPreferred: true }))

		expect((await settle(findLyrics(query)))?.providerId).toBe('added')
	})

	it('are gone after the time the provider allows, even offline', async () => {
		use(createProvider('limited', createLyrics('word', { maxStorageDays: 30 })))
		await settle(findLyrics(query))
		restart()
		vi.setSystemTime(Date.now() + 31 * DAY_MS)
		vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
		use(createProvider('empty', undefined))
		await expect(settle(findLyrics(query))).rejects.toThrow(LyricsUnavailableError)

		const db = await getDatabase()
		expect(await db.count('lyrics')).toBe(1)
		await discardExpiredLyrics()
		expect(await db.get('lyrics', getLyricsKey(query))).toBeUndefined()
	})

	it('are not asked for again right after nothing was found', async () => {
		const provider = createProvider('empty', undefined)
		use(provider)
		await settle(findLyrics(query), 1000)
		await settle(findLyrics(query), 1000)
		expect(provider.find).toHaveBeenCalledTimes(1)

		vi.setSystemTime(Date.now() + 10 * 60_000)
		await settle(findLyrics(query), 1000)
		expect(provider.find).toHaveBeenCalledTimes(2)
	})
})
