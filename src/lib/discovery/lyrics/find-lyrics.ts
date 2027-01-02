import { type CachedLyrics, getLyricsKey, readCachedLyrics, writeCachedLyrics } from './cache.ts'
import { isProviderPaused, recordProviderFailure, recordProviderSuccess } from './health.ts'
import { EXACT_CONFIDENCE, getConfidence, MIN_CONFIDENCE } from './match.ts'
import { LYRICS_PROVIDERS } from './providers/index.ts'
import type { LyricsProvider } from './providers/provider.ts'
import { describeTtml } from './ttml.ts'
import type { Lyrics, LyricsQuery, ProviderLyrics } from './types.ts'

const MAX_IN_MEMORY = 10
/** Opening the lyrics of a song again should not ask every provider again right away. */
const NOT_FOUND_MAX_AGE_MS = 5 * 60_000
/** From here on the other providers are asked as well, without waiting for the preferred ones. */
const FALLBACK_DELAY_MS = 1500
/** How long a more trusted provider may still answer after another one had perfect lyrics. */
const GRACE_MS = 600
const DEADLINE_MS = 12_000
/** Lyrics that go on after the song has ended belong to another version of it. */
const MAX_OVERRUN_MS = 10_000
/** A difference this large says more than which provider is usually better. */
const DECISIVE_CONFIDENCE = 0.1
const PERFECT_RANK = 4

/** No provider could be asked, which is something else than lyrics that do not exist. */
export class LyricsUnavailableError extends Error {
	override name = 'LyricsUnavailableError'
}

/**
 * Synchronization only helps if the lyrics belong to this recording, so lines of an exact match
 * are better than words of a doubtful one.
 */
const getRank = ({ sync, timing, confidence }: Lyrics): number => {
	if (sync === 'plain') {
		return 0
	}

	return (
		(confidence >= EXACT_CONFIDENCE ? 2 : 0) +
		(sync === 'word' && timing === 'provider' ? 2 : 1)
	)
}

const getOrder = (lyrics: Lyrics): number =>
	LYRICS_PROVIDERS.findIndex((provider) => provider.id === lyrics.providerId)

/** Whether `a` is the better choice. */
const isBetter = (a: Lyrics, b: Lyrics): boolean => {
	const rank = getRank(a) - getRank(b)
	if (rank !== 0) {
		return rank > 0
	}

	const confidence = a.confidence - b.confidence

	return Math.abs(confidence) >= DECISIVE_CONFIDENCE ? confidence > 0 : getOrder(a) < getOrder(b)
}

const verify = (
	query: LyricsQuery,
	providerId: string,
	found: ProviderLyrics,
): Lyrics | undefined => {
	const confidence = found.isMatchedById ? 1 : getConfidence(query, found.metadata ?? {})
	if (confidence < MIN_CONFIDENCE) {
		return undefined
	}

	if (found.timing === 'provider' && query.durationSeconds > 0) {
		const lastStartMs = describeTtml(found.ttml)?.lastStartMs ?? 0
		if (lastStartMs > query.durationSeconds * 1000 + MAX_OVERRUN_MS) {
			return undefined
		}
	}

	return { ...found, providerId, confidence }
}

const askProviders = (
	query: LyricsQuery,
	providers: readonly LyricsProvider[],
	signal: AbortSignal,
): Promise<Lyrics | undefined> =>
	new Promise((resolve, reject) => {
		const controller = new AbortController()
		const pending = new Set<LyricsProvider>()
		const waiting = new Set(providers)
		const timers: ReturnType<typeof setTimeout>[] = []
		let best: Lyrics | undefined
		let hasAnswer = false
		let isFinished = false

		const finish = (settle: () => void): void => {
			if (isFinished) {
				return
			}
			isFinished = true
			for (const timer of timers) {
				clearTimeout(timer)
			}
			signal.removeEventListener('abort', abort)
			// What is still loading is not needed anymore.
			controller.abort()
			settle()
		}
		const abort = (): void => finish(() => reject(signal.reason))

		const conclude = (): void =>
			finish(() => {
				if (best || hasAnswer) {
					resolve(best)
				} else {
					reject(new LyricsUnavailableError('No lyrics provider could be reached'))
				}
			})

		const start = (selected: readonly LyricsProvider[]): void => {
			for (const provider of selected) {
				waiting.delete(provider)
				pending.add(provider)
				void ask(provider)
			}
		}

		/** Whether lyrics that are still loading could be the better choice. */
		const isWorthWaiting = (lyrics: Lyrics): boolean => {
			const isBeatable = lyrics.confidence <= 1 - DECISIVE_CONFIDENCE

			return [...pending].some(
				(provider) => isBeatable || LYRICS_PROVIDERS.indexOf(provider) < getOrder(lyrics),
			)
		}

		const evaluate = (): void => {
			if (best && getRank(best) === PERFECT_RANK) {
				if (isWorthWaiting(best)) {
					timers.push(setTimeout(conclude, GRACE_MS))
				} else {
					conclude()
				}
			} else if (pending.size === 0) {
				if (waiting.size > 0) {
					start([...waiting])
				} else {
					conclude()
				}
			}
		}

		const ask = async (provider: LyricsProvider): Promise<void> => {
			try {
				const found = await provider.find(query, controller.signal)
				if (isFinished) {
					return
				}
				recordProviderSuccess(provider.id)
				hasAnswer = true
				const lyrics = found && verify(query, provider.id, found)
				if (lyrics && (!best || isBetter(lyrics, best))) {
					best = lyrics
				}
			} catch (error) {
				if (isFinished) {
					return
				}
				recordProviderFailure(provider.id, error)
				console.warn(`Lyrics provider "${provider.id}" failed`, error)
			}
			pending.delete(provider)
			evaluate()
		}

		signal.addEventListener('abort', abort, { once: true })
		if (signal.aborted) {
			abort()

			return
		}

		timers.push(
			setTimeout(() => start([...waiting]), FALLBACK_DELAY_MS),
			setTimeout(conclude, DEADLINE_MS),
		)
		start(providers.filter((provider) => provider.isPreferred))
		evaluate()
	})

const getAvailableProviders = async (query: LyricsQuery): Promise<LyricsProvider[]> => {
	const availability = await Promise.all(
		LYRICS_PROVIDERS.map(async (provider) => {
			try {
				return !isProviderPaused(provider.id) && (await provider.isAvailable(query))
			} catch (error) {
				console.warn(`Lyrics provider "${provider.id}" is not available`, error)

				return false
			}
		}),
	)

	return LYRICS_PROVIDERS.filter((_, index) => availability[index])
}

const readCache = async (key: string): Promise<CachedLyrics | undefined> => {
	try {
		return await readCachedLyrics(key)
	} catch (error) {
		console.warn('Failed to read cached lyrics', error)

		return undefined
	}
}

const lookUp = async (
	query: LyricsQuery,
	key: string,
	providers: readonly LyricsProvider[],
	signal: AbortSignal,
): Promise<Lyrics | undefined> => {
	if (providers.length === 0) {
		throw new LyricsUnavailableError('No lyrics provider is available')
	}

	const lyrics = await askProviders(query, providers, signal)
	if (lyrics) {
		try {
			await writeCachedLyrics(
				key,
				lyrics,
				providers.map(({ id }) => id),
			)
		} catch (error) {
			console.warn('Failed to cache lyrics', error)
		}
	}

	return lyrics
}

/** Keeps the lyrics on screen as they are, newer ones are shown the next time. */
const revalidate = async (
	query: LyricsQuery,
	key: string,
	providers: readonly LyricsProvider[],
	signal: AbortSignal,
): Promise<void> => {
	try {
		const lyrics = await lookUp(query, key, providers, signal)
		if (lyrics && lookups.has(key)) {
			lookups.set(key, createSettledLookup(lyrics))
		}
	} catch (error) {
		if (!signal.aborted) {
			console.warn('Failed to renew cached lyrics', error)
		}
	}
}

const findOrLoad = async (
	query: LyricsQuery,
	key: string,
	signal: AbortSignal,
): Promise<Lyrics | undefined> => {
	const cached = await readCache(key)
	signal.throwIfAborted()
	if (cached && (!navigator.onLine || (cached.lyrics.sync === 'word' && !cached.isStale))) {
		return cached.lyrics
	}

	if (!navigator.onLine) {
		throw new LyricsUnavailableError('There is no connection')
	}

	const providers = await getAvailableProviders(query)
	signal.throwIfAborted()
	// For example after the listener added a key for another service.
	const hasNewProvider = providers.some(
		({ id, isPreferred }) => isPreferred && !cached?.providers.includes(id),
	)
	if (cached && (cached.lyrics.sync === 'word' || !hasNewProvider)) {
		if (cached.isStale) {
			void revalidate(query, key, providers, signal)
		}

		return cached.lyrics
	}

	try {
		const lyrics = await lookUp(query, key, providers, signal)

		return lyrics ?? cached?.lyrics
	} catch (error) {
		if (cached && !signal.aborted) {
			return cached.lyrics
		}
		throw error
	}
}

interface Lookup {
	lyrics: Promise<Lyrics | undefined>
	controller: AbortController
	listeners: number
	isSettled: boolean
	/** Only set when nothing was found, which may be different later. */
	expiresAt?: number
}

const lookups = new Map<string, Lookup>()

const createSettledLookup = (lyrics: Lyrics): Lookup => ({
	lyrics: Promise.resolve(lyrics),
	controller: new AbortController(),
	listeners: 0,
	isSettled: true,
})

const createLookup = (query: LyricsQuery, key: string): Lookup => {
	const controller = new AbortController()
	const lookup: Lookup = {
		lyrics: findOrLoad(query, key, controller.signal),
		controller,
		listeners: 0,
		isSettled: false,
	}
	const forget = (): void => {
		if (lookups.get(key) === lookup) {
			lookups.delete(key)
		}
	}
	lookup.lyrics.then(
		(lyrics) => {
			lookup.isSettled = true
			if (!lyrics) {
				lookup.expiresAt = Date.now() + NOT_FOUND_MAX_AGE_MS
			}
		},
		() => {
			lookup.isSettled = true
			forget()
		},
	)

	return lookup
}

/**
 * Looks up lyrics. Equal requests share one lookup, which ends early once the signals of all of
 * them are aborted. Rejects with `LyricsUnavailableError` when no provider could answer.
 */
export const findLyrics = async (
	query: LyricsQuery,
	signal?: AbortSignal,
): Promise<Lyrics | undefined> => {
	signal?.throwIfAborted()
	const key = getLyricsKey(query)
	const previous = lookups.get(key)
	const isOutdated = Date.now() > (previous?.expiresAt ?? Number.POSITIVE_INFINITY)
	const lookup = previous && !isOutdated ? previous : createLookup(query, key)
	// Inserted again, so that the first entry is the one that was not used for the longest time.
	lookups.delete(key)
	lookups.set(key, lookup)
	const [oldest] = lookups.keys()
	if (lookups.size > MAX_IN_MEMORY && oldest !== undefined) {
		lookups.delete(oldest)
	}

	lookup.listeners += 1
	const leave = (): void => {
		lookup.listeners -= 1
		if (lookup.listeners === 0 && !lookup.isSettled) {
			if (lookups.get(key) === lookup) {
				lookups.delete(key)
			}
			lookup.controller.abort(signal?.reason)
		}
	}
	signal?.addEventListener('abort', leave, { once: true })
	try {
		return await lookup.lyrics
	} finally {
		signal?.removeEventListener('abort', leave)
	}
}

/** @public Used by tests. */
export const clearLyricsLookups = (): void => lookups.clear()
