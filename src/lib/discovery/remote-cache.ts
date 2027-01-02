import { getDatabase } from '#lib/db/database.ts'

export const HOUR_MS = 60 * 60 * 1000
export const DAY_MS = 24 * HOUR_MS

const MAX_ENTRIES = 600
/** Removed at once, so that not every write of a full cache has to clean up. */
const PRUNED_ENTRIES = 100

/** Nothing was asked for, because there is no connection and nothing was saved earlier. */
export class OfflineError extends Error {
	override name = 'OfflineError'
}

const inFlight = new Map<string, Promise<unknown>>()

// Nothing queries this store reactively, so its writes need no change event.
const writeEntry = async (key: string, value: unknown): Promise<void> => {
	const db = await getDatabase()
	const tx = db.transaction('discoveryCache', 'readwrite')
	await tx.store.put({ key, value, fetchedAt: Date.now() })
	if ((await tx.store.count()) > MAX_ENTRIES) {
		let cursor = await tx.store.index('fetchedAt').openCursor()
		for (let i = 0; cursor && i < PRUNED_ENTRIES; i += 1) {
			await cursor.delete()
			cursor = await cursor.continue()
		}
	}
	await tx.done
}

const load = async <T>(key: string, maxAge: number, fetcher: () => Promise<T>): Promise<T> => {
	const db = await getDatabase()
	const cached = await db.get('discoveryCache', key)
	if (cached && (Date.now() - cached.fetchedAt < maxAge || !navigator.onLine)) {
		return cached.value as T
	}

	if (!navigator.onLine) {
		throw new OfflineError(`"${key}" is not available offline`)
	}

	let value: T
	try {
		value = await fetcher()
	} catch (error) {
		if (cached) {
			console.warn(`Using an outdated response for "${key}"`, error)

			return cached.value as T
		}

		throw error
	}

	try {
		await writeEntry(key, value)
	} catch (error) {
		console.warn('Failed to cache a response', error)
	}

	return value
}

/**
 * Returns the cached response while it is fresh, or an outdated one when it cannot be
 * renewed. Without a connection nothing is requested. Concurrent calls with the same key share one request.
 */
export const fetchCached = <T>(
	key: string,
	maxAge: number,
	fetcher: () => Promise<T>,
): Promise<T> => {
	const pending = inFlight.get(key) as Promise<T> | undefined
	if (pending !== undefined) {
		return pending
	}

	const request = load(key, maxAge, fetcher).finally(() => {
		inFlight.delete(key)
	})
	inFlight.set(key, request)

	return request
}
