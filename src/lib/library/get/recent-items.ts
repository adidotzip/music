import { getDatabase } from '#lib/db/database.ts'
import { FAVORITE_PLAYLIST_ID } from '#lib/db/entities.ts'
import { knownOrUndefined } from '#lib/library/format.ts'
import { getLibraryIndex } from './library-index.ts'

export interface RecentlyAddedItem {
	type: 'albums' | 'tracks'
	id: number
}

/**
 * The newest songs of the library. Those of one album are usually added together, so the
 * album stands for all of them. Ids only ever grow, unlike `scannedAt`, which a rescan renews.
 */
export const getRecentlyAdded = async (limit: number): Promise<RecentlyAddedItem[]> => {
	const [tracks, albums] = await Promise.all([
		getLibraryIndex('tracks'),
		getLibraryIndex('albums'),
	])
	const albumIds = new Map([...albums.values()].map(({ id, name }) => [name, id]))
	const newestFirst = [...tracks.values()]
		.filter(({ isMetadataOnly }) => !isMetadataOnly)
		.sort((a, b) => b.id - a.id)

	const items = new Map<string, RecentlyAddedItem>()
	for (const track of newestFirst) {
		if (items.size >= limit) {
			break
		}

		const albumName = knownOrUndefined(track.album)
		const albumId = albumName === undefined ? undefined : albumIds.get(albumName)
		const item: RecentlyAddedItem =
			albumId === undefined
				? { type: 'tracks', id: track.id }
				: { type: 'albums', id: albumId }
		items.set(`${item.type}:${item.id}`, item)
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
