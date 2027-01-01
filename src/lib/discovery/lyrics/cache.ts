import { getDatabase } from '#lib/db/database.ts'
import { keyRangeUpTo } from '#lib/db/key-range.ts'
import { DAY_MS } from '../remote-cache.ts'
import { normalizeIsrc } from './match.ts'
import type { Lyrics, LyricsQuery, LyricsSync } from './types.ts'

/** Changes when lyrics are stored differently, older ones are not read then. */
const FORMAT = 1
const MAX_ENTRIES = 500
/** Removed at once, so that not every write of a full cache has to clean up. */
const PRUNED_ENTRIES = 50
/** Writing when they were used last is not worth a write each time. */
const USED_AT_PRECISION_MS = DAY_MS

/** The better the lyrics, the less likely a new lookup finds better ones. */
const MAX_AGE_MS: Record<LyricsSync, number> = {
	word: 14 * DAY_MS,
	line: 3 * DAY_MS,
	plain: DAY_MS,
}

export interface CachedLyrics {
	lyrics: Lyrics
	isStale: boolean
	providers: readonly string[]
}

const normalize = (value: string): string => value.normalize('NFKC').trim().toLowerCase()

/**
 * Copies of a song share their lyrics, no matter where it is played from. Recordings that are
 * known to differ do not, such as the clean and the explicit version.
 */
export const getLyricsKey = (query: LyricsQuery): string =>
	JSON.stringify([
		FORMAT,
		normalize(query.title),
		normalize(query.artist),
		Math.round(query.durationSeconds),
		...(query.isrc ? [normalizeIsrc(query.isrc)] : []),
	])

// Nothing queries this store reactively, so its writes need no change event.

export const readCachedLyrics = async (key: string): Promise<CachedLyrics | undefined> => {
	const db = await getDatabase()
	const entry = await db.get('lyrics', key)
	if (!entry || (entry.discardAt ?? Number.POSITIVE_INFINITY) <= Date.now()) {
		return undefined
	}

	const now = Date.now()
	if (now - entry.usedAt > USED_AT_PRECISION_MS) {
		await db.put('lyrics', { ...entry, usedAt: now })
	}
	const lyrics = entry.lyrics as Lyrics

	return {
		lyrics,
		isStale: now - entry.fetchedAt > MAX_AGE_MS[lyrics.sync],
		providers: entry.providers,
	}
}

export const writeCachedLyrics = async (
	key: string,
	lyrics: Lyrics,
	providers: readonly string[],
): Promise<void> => {
	const db = await getDatabase()
	const tx = db.transaction('lyrics', 'readwrite')
	const now = Date.now()
	await tx.store.put({
		key,
		lyrics,
		providers: [...providers],
		fetchedAt: now,
		usedAt: now,
		...(lyrics.maxStorageDays ? { discardAt: now + lyrics.maxStorageDays * DAY_MS } : {}),
	})
	if ((await tx.store.count()) > MAX_ENTRIES) {
		let cursor = await tx.store.index('usedAt').openCursor()
		for (let i = 0; cursor && i < PRUNED_ENTRIES; i += 1) {
			await cursor.delete()
			cursor = await cursor.continue()
		}
	}
	await tx.done
}

/** Deletes lyrics that may not be kept any longer, also those of songs nobody opens again. */
export const discardExpiredLyrics = async (): Promise<void> => {
	const db = await getDatabase()
	const tx = db.transaction('lyrics', 'readwrite')
	const expired = await tx.store.index('discardAt').getAllKeys(keyRangeUpTo(Date.now()))
	await Promise.all([...expired.map((key) => tx.store.delete(key)), tx.done])
}
