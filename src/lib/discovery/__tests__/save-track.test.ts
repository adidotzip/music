import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { getDatabase } from '#lib/db/database.ts'
import { clearDatabaseStores } from '#lib/db/test-helpers.ts'
import {
	getDiscoveryTrackStates,
	getSavedDiscoveryTrack,
	type SongAudio,
	saveDiscoverySong,
} from '#lib/discovery/save-track.ts'
import type { DiscoverySong } from '#lib/discovery/song.ts'
import { dbFindAlbumUuid, dbFindArtistUuid, getLibraryItemIds } from '#lib/library/get/ids.ts'
import { clearLibraryIndexMemory } from '#lib/library/get/library-index.ts'
import { resetLibraryLinksState } from '#lib/library/links.ts'
import { toggleFavoriteTrack } from '#lib/library/playlists-actions.ts'
import type { FileEntity } from '#lib/platform/file-system.ts'

const createSong = (overrides: Partial<DiscoverySong> = {}): DiscoverySong => ({
	trackId: 'youtube-video-123',
	videoId: 'youtube-video-123',
	title: 'Original title',
	artist: 'Original artist',
	album: 'Original album',
	artwork: '',
	duration: 180_000,
	isExplicit: false,
	...overrides,
})

const createAudio = (): SongAudio => ({
	audio: new Blob(['test'], { type: 'audio/mp4' }),
	extension: 'm4a',
})

describe('saveDiscoverySong', () => {
	beforeEach(async () => {
		await clearDatabaseStores()
		clearLibraryIndexMemory()
		resetLibraryLinksState()
	})

	it('refreshes metadata and album membership for an already-saved Discovery track', async () => {
		const trackId = await saveDiscoverySong(createSong(), createAudio())
		const db = await getDatabase()
		const originalTrack = await db.get('tracks', trackId)
		if (!originalTrack) {
			throw new Error('Expected the downloaded Discovery track to exist.')
		}
		// fake-indexeddb does not preserve File.size, so restore the audio-size shape
		// used by the application before exercising a metadata-only update.
		await db.put('tracks', {
			...originalTrack,
			file: { name: originalTrack.fileName, size: 4 } as FileEntity,
		})
		const sameTrackId = await saveDiscoverySong(
			createSong({
				title: 'Updated title',
				artist: 'Updated artist',
				album: 'Updated album',
				year: '2026',
				duration: 205_000,
			}),
		)

		expect(sameTrackId).toBe(trackId)

		const track = await db.get('tracks', trackId)
		const album = await db.getFromIndex('albums', 'name', 'Updated album')

		expect(track?.name).toBe('Updated title')
		expect(track?.album).toBe('Updated album')
		expect(track?.artists).toEqual(['Updated artist'])
		expect(track?.year).toBe('2026')
		expect(track?.duration).toBe(205)
		expect(album).toBeDefined()
		expect(album?.name).toBe('Updated album')
	})

	it('does not create Library artist or album entities for metadata-only Discovery tracks', async () => {
		await saveDiscoverySong(createSong())
		const db = await getDatabase()

		expect(await db.getFromIndex('albums', 'name', 'Original album')).toBeUndefined()
		expect(await db.getFromIndex('artists', 'name', 'Original artist')).toBeUndefined()
	})

	it('hides metadata-only Discovery rows that no playlist contains', async () => {
		const trackId = await saveDiscoverySong(createSong())
		const db = await getDatabase()
		const track = await db.get('tracks', trackId)
		if (!track) {
			throw new Error('Expected the metadata-only Discovery track to exist.')
		}
		await db.put('tracks', {
			...track,
			file: { name: track.fileName, size: 0 } as FileEntity,
		})
		await db.add('albums', {
			id: 0,
			name: 'Original album',
			uuid: 'legacy-album',
			artists: ['Original artist'],
		})
		await db.add('artists', {
			id: 0,
			name: 'Original artist',
			uuid: 'legacy-artist',
		})

		expect(await getLibraryItemIds('tracks', { sort: 'name' })).toEqual([])
		expect(await getLibraryItemIds('albums', { sort: 'name' })).toEqual([])
		expect(await getLibraryItemIds('artists', { sort: 'name' })).toEqual([])
		expect(
			await dbFindAlbumUuid(trackId, 'Original album', ['Original artist']),
		).toBeUndefined()
		expect(await dbFindArtistUuid('Original artist')).toBeUndefined()
	})

	it('keeps queued metadata-only Discovery tracks undownloaded', async () => {
		const trackId = await saveDiscoverySong(createSong())
		const db = await getDatabase()
		const track = await db.get('tracks', trackId)
		if (!track) {
			throw new Error('Expected the queued Discovery metadata record to exist.')
		}
		// fake-indexeddb does not preserve File.size in this test environment.
		await db.put('tracks', {
			...track,
			file: { name: track.fileName, size: 0 } as FileEntity,
		})
		const states = await getDiscoveryTrackStates(['youtube-video-123'])

		expect(states.get('youtube-video-123')?.isDownloaded).toBe(false)
	})

	it('reports downloaded and favorite state via getDiscoveryTrackStates', async () => {
		const trackId = await saveDiscoverySong(createSong(), createAudio())
		const db = await getDatabase()
		const track = await db.get('tracks', trackId)
		if (!track) {
			throw new Error('Expected the downloaded Discovery track to exist.')
		}
		// Model the persisted file size independently of fake-indexeddb's File clone.
		await db.put('tracks', {
			...track,
			file: { name: track.fileName, size: 4 } as FileEntity,
		})
		await toggleFavoriteTrack(false, trackId)

		expect(await getLibraryItemIds('tracks', { sort: 'name' })).toContain(trackId)
		expect(await getLibraryItemIds('albums', { sort: 'name' })).toHaveLength(1)
		expect(await getLibraryItemIds('artists', { sort: 'name' })).toHaveLength(1)

		const states = await getDiscoveryTrackStates(['youtube-video-123', 'missing-id'])
		const state = states.get('youtube-video-123')
		expect(state).toBeDefined()
		expect(state?.trackId).toBe(trackId)
		expect(state?.isDownloaded).toBe(true)
		expect(state?.isFavorite).toBe(true)
		expect(states.has('missing-id')).toBe(false)
	})

	it('keeps the address of a song that the Android app downloaded', async () => {
		await saveDiscoverySong(createSong(), {
			audio: {
				kind: 'native-file',
				uri: 'file:///data/songs/a.m4a',
				name: 'a',
				size: 9,
				lastModified: 1,
			},
			extension: 'm4a',
		})

		const track = await getSavedDiscoveryTrack('youtube-video-123')
		expect(track?.file).toMatchObject({ kind: 'native-file', uri: 'file:///data/songs/a.m4a' })
		expect(track?.fileName).toContain('.m4a')
		expect(await getLibraryItemIds('tracks', { sort: 'name' })).toEqual([track?.id])
	})
})
