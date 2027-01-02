import { type AppDB, type AppIndexNames, getDatabase } from '#lib/db/database.ts'
import { type LibraryStoreName, UNKNOWN_ITEM } from '#lib/db/entities.ts'
import { getAlbumKey, getArtistCredits, getArtistKey } from '#lib/db/identity.ts'
import { keyRangeOnly } from '#lib/db/key-range.ts'
import { ensureLibraryLinks } from '#lib/library/links.ts'
import {
	getLibraryIndex,
	getSortedLibraryIndex,
	type IndexedStoreName,
	type LibraryIndexEntries,
} from './library-index.ts'

export type SortOrder = 'asc' | 'desc'
export type LibraryItemSortKey<Store extends LibraryStoreName> = Exclude<
	AppIndexNames<Store>,
	symbol
>

/** What a search can look at. Reading complete records would be far slower. */
export type LibrarySearchValue<Store extends LibraryStoreName> = Store extends IndexedStoreName
	? LibraryIndexEntries[Store]
	: AppDB[Store]['value']

export interface GetLibraryItemIdsOptions<Store extends LibraryStoreName> {
	sort: LibraryItemSortKey<Store>
	order?: SortOrder
	searchTerm?: string
	searchFn?: (value: LibrarySearchValue<Store>, term: string) => boolean
}

/**
 * Songs without stored audio are not listed among the songs on the device. Albums and artists
 * only exist while something in the library belongs to them, so all of them are listed.
 */
const getVisibleEntries = async (
	store: IndexedStoreName,
	sort: string,
): Promise<readonly LibraryIndexEntries[IndexedStoreName][]> => {
	if (store === 'tracks') {
		const tracks = await getSortedLibraryIndex('tracks', sort)

		return tracks.filter((track) => !track.isMetadataOnly)
	}

	await ensureLibraryLinks()

	return getSortedLibraryIndex(store, sort)
}

const getStoredEntries = async <Store extends LibraryStoreName>(
	store: Store,
	sort: LibraryItemSortKey<Store>,
): Promise<readonly { id: number }[]> => {
	if (store !== 'playlists') {
		return getVisibleEntries(store, sort as string)
	}

	const db = await getDatabase()

	return db.getAllFromIndex(store, sort)
}

/** @returns a new array on every call. */
export const getLibraryItemIds = async <Store extends LibraryStoreName>(
	store: Store,
	{ sort, order, searchTerm, searchFn }: GetLibraryItemIdsOptions<Store>,
): Promise<number[]> => {
	const entries = await getStoredEntries(store, sort)
	const ids: number[] = []
	for (const entry of entries) {
		if (!(searchTerm && searchFn) || searchFn(entry as LibrarySearchValue<Store>, searchTerm)) {
			ids.push(entry.id)
		}
	}

	return order === 'desc' ? ids.reverse() : ids
}

export const getVisibleTracksCount = async (): Promise<number> => {
	const tracks = await getLibraryIndex('tracks')
	let count = 0
	for (const { isMetadataOnly } of tracks.values()) {
		count += isMetadataOnly ? 0 : 1
	}

	return count
}

/** How long all of them play, in seconds. */
export const getTracksDuration = async (trackIds: readonly number[]): Promise<number> => {
	const tracks = await getLibraryIndex('tracks')

	return trackIds.reduce((total, id) => total + (tracks.get(id)?.duration ?? 0), 0)
}

/** In the order of the album. Online songs do not know their position and come last. */
export const dbGetAlbumTrackIds = async (albumId: number): Promise<number[]> => {
	await ensureLibraryLinks()
	const db = await getDatabase()
	const [trackIds, tracks] = await Promise.all([
		db.getAllKeysFromIndex('trackLinks', 'albumId', albumId),
		getLibraryIndex('tracks'),
	])

	return trackIds
		.map((id) => tracks.get(id))
		.filter((track) => track !== undefined)
		.sort(
			(a, b) =>
				Number(a.trackNo === 0) - Number(b.trackNo === 0) ||
				a.discNo - b.discNo ||
				a.trackNo - b.trackNo ||
				a.name.localeCompare(b.name) ||
				a.id - b.id,
		)
		.map(({ id }) => id)
}

export const dbGetArtistTrackIds = async (artistId: number): Promise<number[]> => {
	await ensureLibraryLinks()
	const db = await getDatabase()

	return db.getAllKeysFromIndex(
		'trackLinks',
		'artistIds',
		keyRangeOnly<'trackLinks', 'artistIds'>(artistId),
	)
}

/** Albums with songs of the artist, newest first. */
export const dbGetArtistAlbumIds = async (artistId: number): Promise<number[]> => {
	await ensureLibraryLinks()
	const db = await getDatabase()
	const tx = db.transaction(['trackLinks', 'albums'])
	const links = await tx
		.objectStore('trackLinks')
		.index('artistIds')
		.getAll(keyRangeOnly<'trackLinks', 'artistIds'>(artistId))
	const albumIds = new Set(links.flatMap(({ albumId }) => (albumId === undefined ? [] : albumId)))
	const albums = await Promise.all([...albumIds].map((id) => tx.objectStore('albums').get(id)))

	return albums
		.filter((album) => album !== undefined)
		.filter((album) => album.name !== UNKNOWN_ITEM)
		.sort((a, b) => (b.year ?? '').localeCompare(a.year ?? ''))
		.map((album) => album.id)
}

/** The album a track belongs to, or for a streamed song the one it would belong to. */
export const dbFindAlbumUuid = async (
	trackId: number,
	albumName: string,
	artists: readonly string[],
): Promise<string | undefined> => {
	await ensureLibraryLinks()
	const db = await getDatabase()
	const albumId = (await db.get('trackLinks', trackId))?.albumId
	if (albumId !== undefined) {
		return (await db.get('albums', albumId))?.uuid
	}

	const artistKeys = new Set(artists.map(getArtistKey))
	const albums = await db.getAllFromIndex('albums', 'key', getAlbumKey(albumName))

	return albums.find((album) => album.artists.some((name) => artistKeys.has(getArtistKey(name))))
		?.uuid
}

export const dbFindArtistUuid = async (credit: string): Promise<string | undefined> => {
	await ensureLibraryLinks()
	const db = await getDatabase()
	const [artist] = getArtistCredits([credit])

	return artist && (await db.getFromIndex('artists', 'key', artist.key))?.uuid
}
