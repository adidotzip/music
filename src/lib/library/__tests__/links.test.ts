import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { getDatabase } from '#lib/db/database.ts'
import { LEGACY_NO_NATIVE_DIRECTORY, type Track, type UnknownTrack } from '#lib/db/entities.ts'
import { clearDatabaseStores } from '#lib/db/test-helpers.ts'
import { saveSongsAsPlaylist } from '#lib/discovery/save-playlist.ts'
import { saveDiscoverySong } from '#lib/discovery/save-track.ts'
import type { DiscoverySong } from '#lib/discovery/song.ts'
import {
	dbFindAlbumUuid,
	dbFindArtistUuid,
	dbGetAlbumTrackIds,
	dbGetArtistAlbumIds,
	dbGetArtistTrackIds,
	getLibraryItemIds,
} from '#lib/library/get/ids.ts'
import { clearLibraryIndexMemory } from '#lib/library/get/library-index.ts'
import { ensureLibraryLinks, resetLibraryLinksState } from '#lib/library/links.ts'
import {
	dbBatchModifyPlaylistsSelection,
	dbCreatePlaylist,
	dbRemovePlaylist,
	toggleFavoriteTrack,
} from '#lib/library/playlists-actions.ts'
import { dbRemoveArtist } from '#lib/library/remove.ts'
import { dbImportTrack } from '#lib/library/scan-actions/scanner/steps/import-track.ts'

let songNumber = 0

const createSong = (overrides: Partial<DiscoverySong> = {}): DiscoverySong => {
	songNumber += 1
	const videoId = `video-${songNumber}`

	return {
		trackId: videoId,
		videoId,
		title: `Song ${songNumber}`,
		artist: 'Artist',
		album: 'Album',
		artwork: '',
		duration: 180_000,
		isExplicit: false,
		...overrides,
	}
}

const createFileTrack = (overrides: Partial<UnknownTrack> = {}): UnknownTrack => ({
	uuid: crypto.randomUUID(),
	name: 'File',
	album: 'Album',
	artists: ['Artist'],
	year: '2001',
	duration: 100,
	genre: [],
	trackNo: 1,
	trackOf: 1,
	discNo: 1,
	discOf: 1,
	fileName: 'song.mp3',
	directory: LEGACY_NO_NATIVE_DIRECTORY,
	scannedAt: 0,
	file: new File(['audio'], 'song.mp3'),
	...overrides,
})

const importPlaylist = (...songs: DiscoverySong[]) =>
	saveSongsAsPlaylist({ name: 'Playlist', description: '', songs })

const getNames = async (store: 'albums' | 'artists'): Promise<string[]> => {
	const db = await getDatabase()
	const ids = await getLibraryItemIds(store, { sort: 'name' })

	return Promise.all(ids.map(async (id) => (await db.get(store, id))?.name ?? ''))
}

const getAlbums = async () => (await getDatabase()).getAll('albums')

const getArtistId = async (name: string): Promise<number> => {
	const artist = await (await getDatabase()).getFromIndex('artists', 'name', name)
	if (!artist) {
		throw new Error(`There is no artist called ${name}`)
	}

	return artist.id
}

beforeEach(async () => {
	await clearDatabaseStores()
	clearLibraryIndexMemory()
	resetLibraryLinksState()
})

describe('songs of playlists', () => {
	it('list their artists and albums without being downloaded', async () => {
		await importPlaylist(
			createSong({ artist: 'Ana, Ben', artists: ['Ana', 'Ben'], album: 'First' }),
			createSong({ artist: 'Ana', album: 'Second' }),
		)

		expect(await getNames('artists')).toEqual(['Ana', 'Ben'])
		expect(await getNames('albums')).toEqual(['First', 'Second'])
		expect(await getLibraryItemIds('tracks', { sort: 'name' })).toEqual([])

		const ana = await getArtistId('Ana')
		expect(await dbGetArtistTrackIds(ana)).toHaveLength(2)
		expect(await dbGetArtistAlbumIds(ana)).toHaveLength(2)
		const [first] = await dbGetArtistAlbumIds(await getArtistId('Ben'))
		expect(await dbGetAlbumTrackIds(first as number)).toHaveLength(1)
	})

	it('follow playlists that change', async () => {
		const trackId = await saveDiscoverySong(createSong())
		expect(await getNames('artists')).toEqual([])

		const playlistId = await dbCreatePlaylist('Mine', '')
		const change = { trackIds: [trackId], playlistsIdsAddTo: [], playlistsIdsRemoveFrom: [] }
		await dbBatchModifyPlaylistsSelection({ ...change, playlistsIdsAddTo: [playlistId] })
		await toggleFavoriteTrack(false, trackId)
		expect(await getNames('artists')).toEqual(['Artist'])

		await dbBatchModifyPlaylistsSelection({ ...change, playlistsIdsRemoveFrom: [playlistId] })
		expect(await getNames('albums')).toEqual(['Album'])

		await toggleFavoriteTrack(true, trackId)
		expect(await getNames('artists')).toEqual([])
		expect(await getNames('albums')).toEqual([])
	})

	it('leave with their playlist, unless another one contains them', async () => {
		const shared = createSong({ artist: 'Shared' })
		const { playlistId } = await importPlaylist(shared, createSong({ artist: 'Gone' }))
		await importPlaylist(shared)
		await dbRemovePlaylist(playlistId)

		expect(await getNames('artists')).toEqual(['Shared'])
		// The album stays, but no longer names an artist who is not on it.
		expect((await getAlbums()).map(({ artists }) => artists)).toEqual([['Shared']])
	})

	it('are not listed under unknown or placeholder names', async () => {
		await importPlaylist(createSong({ artist: 'Unknown artist', album: 'Single' }))

		expect(await getNames('artists')).toEqual([])
		expect(await getNames('albums')).toEqual([])
	})

	it('are removed together with their artist', async () => {
		await importPlaylist(createSong({ artist: 'Ana' }), createSong({ artist: 'Ben' }))
		await dbRemoveArtist(await getArtistId('Ana'))

		expect(await getNames('artists')).toEqual(['Ben'])
		expect(await (await getDatabase()).count('playlistEntries')).toBe(1)
	})
})

describe('matching', () => {
	it('recognizes the same artist and album across sources', async () => {
		await dbImportTrack(createFileTrack({ album: 'Lemonade', artists: ['Beyonce'] }), undefined)
		await importPlaylist(
			createSong({ artist: 'Beyoncé', album: 'LEMONADE' }),
			createSong({ artist: 'Beyoncé - Topic', album: 'Lemonade' }),
		)

		expect(await getNames('artists')).toEqual(['Beyonce'])
		const [albumId, ...others] = await getLibraryItemIds('albums', { sort: 'name' })
		expect(others).toEqual([])
		expect(await dbGetAlbumTrackIds(albumId as number)).toHaveLength(3)
	})

	it('tells albums of different artists apart that share a name', async () => {
		await importPlaylist(
			createSong({ artist: 'Rihanna', album: 'Stay' }),
			createSong({ artist: 'Kid', album: 'Stay' }),
		)

		expect((await getAlbums()).map(({ artists }) => artists)).toEqual([['Rihanna'], ['Kid']])
	})

	it('keeps a soundtrack together by its cover', async () => {
		const cover = 'https://lh3.googleusercontent.com/cover'
		await importPlaylist(
			createSong({ artist: 'Ana', album: 'The Movie', artwork: `${cover}=w60-h60` }),
			createSong({ artist: 'Ben', album: 'The Movie', artwork: `${cover}=w544-h544` }),
		)

		const albums = await getAlbums()
		expect(albums).toHaveLength(1)
		expect(albums[0]).toMatchObject({ artists: ['Ana', 'Ben'], artworkUrl: `${cover}=w60-h60` })
	})

	it('keeps a compilation of files together by its name', async () => {
		await dbImportTrack(createFileTrack({ artists: ['Ana'] }), undefined)
		await dbImportTrack(createFileTrack({ artists: ['Ben'] }), undefined)

		expect(await getAlbums()).toHaveLength(1)
	})

	it('finds the album and artist of a song that is not in the library', async () => {
		await importPlaylist(createSong({ artist: 'Ana', album: 'Stay' }))
		const [album] = await getAlbums()

		expect(await dbFindAlbumUuid(-1, 'Stay - Single', ['Ana'])).toBe(album?.uuid)
		expect(await dbFindAlbumUuid(-1, 'Stay', ['Somebody else'])).toBeUndefined()
		expect(await dbFindArtistUuid('ANA feat. Ben')).toBeDefined()
		expect(await dbFindArtistUuid('Ben')).toBeUndefined()
	})

	it('lists songs of an album that do not know their position last', async () => {
		await dbImportTrack(createFileTrack({ name: 'B', trackNo: 1 }), undefined)
		await importPlaylist(createSong({ title: 'A' }))
		await dbImportTrack(createFileTrack({ name: 'C', trackNo: 2 }), undefined)
		const db = await getDatabase()
		const [albumId] = await getLibraryItemIds('albums', { sort: 'name' })
		const ids = await dbGetAlbumTrackIds(albumId as number)

		// The disc of the online song is unknown as well.
		const names = await Promise.all(ids.map(async (id) => (await db.get('tracks', id))?.name))
		expect(names).toEqual(['B', 'C', 'A'])
	})
})

describe('libraries of earlier versions', () => {
	it('are linked once, without duplicates and leftovers', async () => {
		const db = await getDatabase()
		const { playlistId } = await importPlaylist(
			createSong({ artist: 'Online', album: 'Cloud' }),
		)
		expect(playlistId).toBeGreaterThan(0)
		for (const artist of ['Beyoncé', 'Beyonce']) {
			await db.add('tracks', createFileTrack({ artists: [artist] }) as Track)
			await db.add('artists', { uuid: artist, name: artist } as never)
		}
		await db.add('albums', { uuid: 'album', name: 'Album', artists: ['Beyoncé'] } as never)
		await db.add('albums', { uuid: 'unused', name: 'Unused', artists: [] } as never)
		for (const store of ['trackLinks', 'libraryIndex'] as const) {
			await db.clear(store)
		}
		clearLibraryIndexMemory()
		resetLibraryLinksState()

		await ensureLibraryLinks()

		expect(await getNames('artists')).toEqual(['Beyoncé', 'Online'])
		expect(await getNames('albums')).toEqual(['Album', 'Cloud'])
		expect(await dbFindArtistUuid('beyonce')).toBe('Beyoncé')
		expect((await getAlbums()).find(({ name }) => name === 'Album')?.uuid).toBe('album')
		expect(await db.count('trackLinks')).toBe(3)
	})
})
