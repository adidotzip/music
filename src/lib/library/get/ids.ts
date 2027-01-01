import { type AppDB, type AppIndexNames, getDatabase } from '#lib/db/database.ts'
import { type LibraryStoreName, UNKNOWN_ITEM } from '#lib/db/entities.ts'
import { keyRangeOnly, keyRangePrefix } from '#lib/db/key-range.ts'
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

const filterVisibleTrackIds = async (trackIds: number[]): Promise<number[]> => {
	const tracks = await getLibraryIndex('tracks')

	return trackIds.filter((id) => tracks.get(id)?.isMetadataOnly === false)
}

/** Discovery tracks without audio stay out of the Library, and with them their album and artists. */
const getVisibleEntries = async (
	store: IndexedStoreName,
	sort: string,
): Promise<readonly LibraryIndexEntries[IndexedStoreName][]> => {
	if (store === 'tracks') {
		const tracks = await getSortedLibraryIndex('tracks', sort)

		return tracks.filter((track) => !track.isMetadataOnly)
	}

	const [entries, tracks] = await Promise.all([
		getSortedLibraryIndex(store, sort),
		getLibraryIndex('tracks'),
	])
	const visibleNames = new Set<string>()
	for (const track of tracks.values()) {
		if (track.isMetadataOnly) {
			continue
		}
		if (store === 'albums') {
			visibleNames.add(track.album)
		} else {
			for (const artist of track.artists) {
				visibleNames.add(artist)
			}
		}
	}

	return entries.filter(({ name }) => visibleNames.has(name))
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

export const dbGetAlbumTracksIdsByName = async (albumName: string): Promise<number[]> => {
	const db = await getDatabase()
	const tracksIds = await db.getAllKeysFromIndex(
		'tracks',
		'byAlbumSorted',
		keyRangePrefix<'tracks', 'byAlbumSorted'>([albumName]),
	)

	return filterVisibleTrackIds(tracksIds)
}

export const dbGetArtistTracksIdsByName = async (artistName: string): Promise<number[]> => {
	const db = await getDatabase()
	const tracksIds = await db.getAllKeysFromIndex(
		'tracks',
		'artists',
		keyRangeOnly<'tracks', 'artists'>(artistName),
	)

	return filterVisibleTrackIds(tracksIds)
}

export const dbGetArtistAlbumIds = async (artistName: string): Promise<number[]> => {
	const db = await getDatabase()
	const albums = await db.getAllFromIndex(
		'albums',
		'artists',
		keyRangeOnly<'albums', 'artists'>(artistName),
	)

	return albums
		.filter((album) => album.name !== UNKNOWN_ITEM)
		.sort((a, b) => (b.year ?? '').localeCompare(a.year ?? ''))
		.map((album) => album.id)
}
