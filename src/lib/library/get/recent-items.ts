import { getDatabase } from '#lib/db/database.ts'
import { FAVORITE_PLAYLIST_ID } from '#lib/db/entities.ts'
import { knownOrUndefined } from '#lib/library/format.ts'
import { ensureLibraryLinks } from '#lib/library/links.ts'
import { getLibraryIndex } from './library-index.ts'

/** Usually enough to fill the list, large albums need more than one. */
const LINKS_BATCH_SIZE = 50

export interface RecentlyAddedItem {
	type: 'albums' | 'tracks'
	id: number
}

/**
 * The newest songs of the library. Those of one album are usually added together, so the
 * album stands for all of them. Ids only ever grow, unlike `scannedAt`, which a rescan renews.
 */
export const getRecentlyAdded = async (limit: number): Promise<RecentlyAddedItem[]> => {
	await ensureLibraryLinks()
	const tracks = await getLibraryIndex('tracks')
	const newestFirst = [...tracks.values()]
		.filter(({ isMetadataOnly }) => !isMetadataOnly)
		.sort((a, b) => b.id - a.id)

	const db = await getDatabase()
	const items = new Map<string, RecentlyAddedItem>()
	for (let start = 0; start < newestFirst.length; start += LINKS_BATCH_SIZE) {
		const batch = newestFirst.slice(start, start + LINKS_BATCH_SIZE)
		const tx = db.transaction('trackLinks')
		const links = await Promise.all(batch.map(({ id }) => tx.store.get(id)))
		for (const [index, track] of batch.entries()) {
			const albumId =
				knownOrUndefined(track.album) === undefined ? undefined : links[index]?.albumId
			const item: RecentlyAddedItem =
				albumId === undefined
					? { type: 'tracks', id: track.id }
					: { type: 'albums', id: albumId }
			items.set(`${item.type}:${item.id}`, item)
			if (items.size >= limit) {
				return [...items.values()]
			}
		}
	}

	return [...items.values()]
}

/** Ids of the songs that were liked last, newest first. */
export const getLatestFavoriteIds = async (limit: number): Promise<number[]> => {
	const db = await getDatabase()
	const entries = await db.getAllFromIndex('playlistEntries', 'playlistId', FAVORITE_PLAYLIST_ID)

	return entries
		.sort((a, b) => b.addedAt - a.addedAt || b.id - a.id)
		.slice(0, limit)
		.map(({ trackId }) => trackId)
}

export interface RecentPlaylist {
	id: number
	trackCount: number
	/** Its cover stands for playlists that have none of their own. */
	firstTrackId: number | undefined
}

/** The playlists that were created or added to last, newest first. */
export const getRecentPlaylists = async (limit: number): Promise<RecentPlaylist[]> => {
	const db = await getDatabase()
	const tx = db.transaction(['playlists', 'playlistEntries'])
	const entries = tx.objectStore('playlistEntries').index('playlistId')
	const playlists = await Promise.all(
		(await tx.objectStore('playlists').getAll()).map(async ({ id, createdAt }) => {
			const last = await entries.openCursor(id, 'prev')

			return { id, changedAt: Math.max(createdAt, last?.value.addedAt ?? 0) }
		}),
	)

	return Promise.all(
		playlists
			.sort((a, b) => b.changedAt - a.changedAt || b.id - a.id)
			.slice(0, limit)
			.map(async ({ id }) => {
				const [trackCount, first] = await Promise.all([entries.count(id), entries.get(id)])

				return { id, trackCount, firstTrackId: first?.trackId }
			}),
	)
}
