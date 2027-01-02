import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { getDatabase } from '#lib/db/database.ts'
import {
	FAVORITE_PLAYLIST_ID,
	LEGACY_NO_NATIVE_DIRECTORY,
	type Track,
	UNKNOWN_ITEM,
} from '#lib/db/entities.ts'
import { clearDatabaseStores } from '#lib/db/test-helpers.ts'
import { resetLibraryLinksState } from '#lib/library/links.ts'
import { clearLibraryIndexMemory } from '../library-index.ts'
import { getLatestFavoriteIds, getRecentlyAdded } from '../recent-items.ts'

const addTrack = async (id: number, album: string, options: Partial<Track> = {}) => {
	const db = await getDatabase()
	await db.add('tracks', {
		id,
		uuid: `track-${id}`,
		name: `Track ${id}`,
		artists: ['Artist'],
		album,
		year: '2026',
		duration: 180,
		genre: [],
		trackNo: 1,
		trackOf: 1,
		discNo: 1,
		discOf: 1,
		fileName: `track-${id}.mp3`,
		directory: LEGACY_NO_NATIVE_DIRECTORY,
		scannedAt: 0,
		file: new File(['x'], `track-${id}.mp3`, { type: 'audio/mpeg' }),
		...options,
	})
}

const addAlbum = async (id: number, name: string) => {
	const db = await getDatabase()
	await db.add('albums', { id, uuid: `album-${id}`, name, artists: ['Artist'] })
}

afterEach(async () => {
	clearLibraryIndexMemory()
	resetLibraryLinksState()
	await clearDatabaseStores()
})

describe('getRecentlyAdded', () => {
	it('lists the newest first and every album once', async () => {
		await addAlbum(1, 'Old')
		await addAlbum(2, 'New')
		await addTrack(1, 'Old')
		await addTrack(2, 'New')
		await addTrack(3, UNKNOWN_ITEM)
		await addTrack(4, 'New')

		expect(await getRecentlyAdded(10)).toEqual([
			{ type: 'albums', id: 2 },
			{ type: 'tracks', id: 3 },
			{ type: 'albums', id: 1 },
		])
		expect(await getRecentlyAdded(1)).toEqual([{ type: 'albums', id: 2 }])
	})

	it('leaves out songs without audio', async () => {
		await addTrack(1, UNKNOWN_ITEM)
		await addTrack(2, UNKNOWN_ITEM, {
			uuid: 'discovery:youtube:abc',
			file: new File([], 'abc.mp3'),
		})

		expect(await getRecentlyAdded(10)).toEqual([{ type: 'tracks', id: 1 }])
	})
})

describe('getLatestFavoriteIds', () => {
	it('lists the songs liked last and ignores other playlists', async () => {
		const db = await getDatabase()
		const entries = [
			[FAVORITE_PLAYLIST_ID, 10, 100],
			[FAVORITE_PLAYLIST_ID, 11, 300],
			[5, 12, 400],
			[FAVORITE_PLAYLIST_ID, 13, 200],
		] as const
		for (const [index, [playlistId, trackId, addedAt]] of entries.entries()) {
			await db.add('playlistEntries', { id: index + 1, playlistId, trackId, addedAt })
		}

		expect(await getLatestFavoriteIds(2)).toEqual([11, 13])
	})
})
