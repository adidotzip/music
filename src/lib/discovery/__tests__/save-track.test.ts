import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getDatabase } from '#lib/db/database.ts'
import { clearDatabaseStores } from '#lib/helpers/test-helpers.ts'
import { saveDiscoveryTrack, type DiscoveryDownload } from '#lib/discovery/save-track.ts'

const createDownload = (overrides: Partial<DiscoveryDownload> = {}): DiscoveryDownload => ({
	id: 'youtube-video-123',
	source: 'youtube',
	name: 'Original title',
	artist: 'Original artist',
	album: 'Original album',
	duration: 180,
	audioData: 'dGVzdA==',
	mimeType: 'audio/mp4',
	extension: 'm4a',
	...overrides,
})

describe('saveDiscoveryTrack', () => {
	beforeEach(async () => {
		await clearDatabaseStores()
	})

	afterEach(() => {
		// IndexedDB is reset by the shared test helper before the next test.
	})

	it('refreshes metadata and album membership for an already-saved Discovery track', async () => {
		const trackId = await saveDiscoveryTrack(createDownload())
		const sameTrackId = await saveDiscoveryTrack(
			createDownload({
				name: 'Updated title',
				artist: 'Updated artist',
				album: 'Updated album',
				year: '2026',
				duration: 205,
				audioData: '',
			}),
		)

		expect(sameTrackId).toBe(trackId)

		const db = await getDatabase()
		const track = await db.get('tracks', trackId)
		const album = await db.getFromIndex('albums', 'name', 'Updated album')

		expect(track?.name).toBe('Updated title')
		expect(track?.album).toBe('Updated album')
		expect(track?.artists).toEqual(['Updated artist'])
		expect(track?.year).toBe('2026')
		expect(album).toBeDefined()
		expect(album?.name).toBe('Updated album')
	})
})
