import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearDatabaseStores } from '#lib/db/test-helpers.ts'
import { dbImportTrack } from '#lib/library/scan-actions/scanner/steps/import-track.ts'
import { isDesktopApp } from '#lib/platform/desktop.ts'
import type { NativeFile } from '#lib/platform/native-file.ts'
import { getPlayableTrackIds } from '../owned-songs.ts'
import type { DiscoverySong } from '../song.ts'

vi.mock('#lib/platform/desktop.ts', () => ({ isDesktopApp: vi.fn() }))

const createSong = (videoId: string, title: string, artist: string): DiscoverySong => ({
	trackId: videoId,
	isExplicit: false,
	videoId,
	title,
	artist,
	artists: [artist],
	album: '',
	artwork: '',
	duration: 1000,
})

const addTrack = (name: string, artist: string, size: number) =>
	dbImportTrack(
		{
			name,
			album: 'Album',
			artists: [artist],
			year: '2000',
			duration: 1,
			genre: [],
			trackNo: 0,
			trackOf: 0,
			discNo: 0,
			discOf: 0,
			uuid: crypto.randomUUID(),
			file: {
				kind: 'native-file',
				uri: name,
				name,
				size,
				lastModified: 0,
			} satisfies NativeFile,
			fileName: name,
			directory: 1,
			scannedAt: 0,
		},
		undefined,
	)

describe('getPlayableTrackIds', () => {
	beforeEach(clearDatabaseStores)

	afterEach(() => {
		vi.resetAllMocks()
	})

	it('finds songs among the files of the listener where nothing can be streamed', async () => {
		vi.mocked(isDesktopApp).mockReturnValue(false)
		await addTrack('Halo', 'Someone else', 1)
		const owned = await addTrack('Halo', 'Beyoncé', 1)
		await addTrack('Empty', 'Artist', 0)

		const ids = await getPlayableTrackIds([
			createSong('a', 'Halo', 'BEYONCE'),
			createSong('b', 'Unknown', 'Artist'),
			createSong('c', 'Empty', 'Artist'),
		])

		expect([...ids]).toEqual([['a', owned]])
	})

	it('leaves other versions of a song to streaming', async () => {
		vi.mocked(isDesktopApp).mockReturnValue(true)
		await addTrack('Halo', 'Beyoncé', 1)

		expect(await getPlayableTrackIds([createSong('a', 'Halo', 'Beyoncé')])).toEqual(new Map())
	})
})
