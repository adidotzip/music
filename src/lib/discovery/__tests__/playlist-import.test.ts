import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDatabase } from '#lib/db/database.ts'
import type { Playlist, Track } from '#lib/db/entities.ts'
import { clearDatabaseStores } from '#lib/db/test-helpers.ts'
import { downloadSong } from '#lib/discovery/download.ts'
import {
	getInnerTubePlaylist,
	getInnerTubePlaylistPage,
	type InnerTubeSong,
} from '#lib/discovery/innertube.ts'
import {
	downloadYouTubeMusicPlaylistOffline,
	getPlaylistDownloadState,
	importYouTubeMusicPlaylist,
	isYouTubeMusicPlaylist,
	parseYouTubeMusicPlaylistId,
} from '#lib/discovery/playlist-import.ts'
import { getLibraryItemIds } from '#lib/library/get/ids.ts'
import { clearLibraryIndexMemory } from '#lib/library/get/library-index.ts'

vi.mock('#lib/discovery/innertube.ts', () => ({
	getInnerTubePlaylist: vi.fn(),
	getInnerTubePlaylistPage: vi.fn(),
}))
vi.mock('#lib/discovery/download.ts', () => ({
	downloadSong: vi.fn(),
	getErrorReason: (error: Error) => error.message,
}))

const PLAYLIST_ID = 'PL1234567890'

const createSong = (videoId: string): InnerTubeSong => ({
	videoId,
	title: `Title ${videoId}`,
	artist: 'Artist',
	album: 'Album',
	duration: '3:25',
	thumbnail: '',
	isExplicit: false,
})

const mockSource = (...videoIds: string[]) => {
	vi.mocked(getInnerTubePlaylist).mockResolvedValue({
		playlistId: PLAYLIST_ID,
		title: 'Road Trip',
		description: 'Songs for the drive',
		thumbnail: '',
		tracks: videoIds.map(createSong),
		skipped: 0,
	})
}

const PAGE_SIZE = 100

const createVideoIds = (count: number, start = 0): string[] =>
	Array.from({ length: count }, (_, index) => `video-${start + index}`)

/** Serves the ids in pages, the way YouTube Music does. */
const mockPagedSource = (videoIds: string[], trackCount: number | null = videoIds.length) => {
	const getPage = (index: number) => {
		const start = index * PAGE_SIZE
		const hasMore = start + PAGE_SIZE < videoIds.length

		return {
			tracks: videoIds.slice(start, start + PAGE_SIZE).map(createSong),
			skipped: 0,
			continuation: hasMore ? `page-${index + 1}` : null,
		}
	}
	vi.mocked(getInnerTubePlaylist).mockResolvedValue({
		playlistId: PLAYLIST_ID,
		title: 'Long Playlist',
		description: '',
		thumbnail: '',
		trackCount,
		...getPage(0),
	})
	vi.mocked(getInnerTubePlaylistPage).mockImplementation((continuation) =>
		Promise.resolve(getPage(Number(continuation.replace('page-', '')))),
	)
}

/** Video ids in the order the playlist page shows them. */
const readPlaylistVideoIds = async (playlistId: number): Promise<string[]> => {
	const db = await getDatabase()
	const entries = await db.getAllFromIndex('playlistEntries', 'playlistId', playlistId)
	const tracks = await Promise.all(entries.map((entry) => db.get('tracks', entry.trackId)))

	return tracks.map((track) => track?.uuid.replace('discovery:youtube:', '') ?? '')
}

const getDownloadedTrackIds = () => getLibraryItemIds('tracks', { sort: 'name', order: 'asc' })

const readStores = async () => {
	const db = await getDatabase()

	return {
		tracks: await db.getAll('tracks'),
		playlists: await db.getAll('playlists'),
		entries: await db.getAll('playlistEntries'),
	}
}

describe('playlist links', () => {
	it('accepts a URL and a copied playlist id', () => {
		const url = `https://music.youtube.com/playlist?list=${PLAYLIST_ID}&si=share`

		expect(parseYouTubeMusicPlaylistId(url)).toBe(PLAYLIST_ID)
		expect(parseYouTubeMusicPlaylistId(PLAYLIST_ID)).toBe(PLAYLIST_ID)
	})

	it('rejects links of other sites', () => {
		expect(() =>
			parseYouTubeMusicPlaylistId(`https://example.com/?list=${PLAYLIST_ID}`),
		).toThrow('Paste a YouTube Music playlist link.')
	})
})

describe('playlist import', () => {
	beforeEach(async () => {
		await clearDatabaseStores()
		clearLibraryIndexMemory()
	})

	afterEach(() => {
		vi.restoreAllMocks()
		vi.resetAllMocks()
		localStorage.clear()
	})

	it('saves metadata and adds the tracks to a new playlist', async () => {
		mockSource('video-1', 'video-2')

		const result = await importYouTubeMusicPlaylist(PLAYLIST_ID)
		const { tracks, playlists, entries } = await readStores()

		expect(result).toEqual(expect.objectContaining({ name: 'Road Trip', importedCount: 2 }))
		expect(tracks.map((track) => track.duration)).toEqual([205, 205])
		expect(playlists[0]?.description).toBe('Imported from YouTube Music\n\nSongs for the drive')
		expect(playlists.map(isYouTubeMusicPlaylist)).toEqual([true])
		expect(entries).toHaveLength(2)
		expect(downloadSong).not.toHaveBeenCalled()
	})

	it('extends the existing playlist when it is imported again', async () => {
		mockSource('video-1')
		const first = await importYouTubeMusicPlaylist(PLAYLIST_ID)
		mockSource('video-1', 'video-2')
		const second = await importYouTubeMusicPlaylist(PLAYLIST_ID)
		const { tracks, playlists, entries } = await readStores()

		expect(second.playlistId).toBe(first.playlistId)
		expect(playlists).toHaveLength(1)
		expect(tracks).toHaveLength(2)
		expect(entries).toHaveLength(2)
	})

	it('imports every page of a long playlist in order', async () => {
		const videoIds = createVideoIds(1234)
		mockPagedSource(videoIds)
		const onProgress = vi.fn()

		const result = await importYouTubeMusicPlaylist(PLAYLIST_ID, { onProgress })

		expect(result).toMatchObject({ importedCount: 1234, unavailableCount: 0 })
		expect(result.incompleteReason).toBeUndefined()
		expect(getInnerTubePlaylistPage).toHaveBeenCalledTimes(12)
		expect(await readPlaylistVideoIds(result.playlistId)).toEqual(videoIds)
		expect(onProgress).toHaveBeenNthCalledWith(1, { completed: 100, total: 1234 })
		expect(onProgress).toHaveBeenLastCalledWith({ completed: 1234, total: 1234 })
		expect(downloadSong).not.toHaveBeenCalled()
	})

	it('keeps imported songs out of the downloaded tracks of the library', async () => {
		mockPagedSource(createVideoIds(150))

		const { playlistId } = await importYouTubeMusicPlaylist(PLAYLIST_ID)

		expect(await getDownloadedTrackIds()).toEqual([])
		expect(await getPlaylistDownloadState(playlistId)).toEqual({ total: 150, downloaded: 0 })
	})

	it('imports songs that are repeated on several pages once', async () => {
		const videoIds = [...createVideoIds(100), ...createVideoIds(100, 50)]
		mockPagedSource(videoIds)

		const { playlistId, importedCount } = await importYouTubeMusicPlaylist(PLAYLIST_ID)

		expect(importedCount).toBe(150)
		expect(await readPlaylistVideoIds(playlistId)).toEqual(createVideoIds(150))
	})

	it('continues behind a page without any playable song', async () => {
		mockPagedSource(createVideoIds(300))
		const getPage = vi.mocked(getInnerTubePlaylistPage).getMockImplementation()
		vi.mocked(getInnerTubePlaylistPage).mockImplementation((continuation) =>
			continuation === 'page-1'
				? Promise.resolve({ tracks: [], skipped: 100, continuation: 'page-2' })
				: (getPage?.(continuation) ?? Promise.reject(new Error('No page'))),
		)

		const result = await importYouTubeMusicPlaylist(PLAYLIST_ID)

		expect(result).toMatchObject({ importedCount: 200, unavailableCount: 100 })
		expect(result.incompleteReason).toBeUndefined()
	})

	it('counts unavailable songs and still lists them', async () => {
		vi.mocked(getInnerTubePlaylist).mockResolvedValue({
			playlistId: PLAYLIST_ID,
			title: 'Road Trip',
			description: '',
			thumbnail: '',
			trackCount: 5,
			tracks: [createSong('video-1'), { ...createSong('video-2'), isUnavailable: true }],
			skipped: 2,
		})

		const result = await importYouTubeMusicPlaylist(PLAYLIST_ID)
		const { tracks, playlists } = await readStores()

		// Two rows without a video, one flagged song and one the list never mentions.
		expect(result).toMatchObject({ importedCount: 2, unavailableCount: 4 })
		expect(tracks.map((track) => track.isUnavailable ?? false)).toEqual([false, true])
		expect(playlists[0]?.source?.unavailableCount).toBe(4)
	})

	it('keeps what it got when a later page fails and completes it next time', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {})
		const videoIds = createVideoIds(250)
		mockPagedSource(videoIds)
		vi.mocked(getInnerTubePlaylistPage).mockRejectedValue(new Error('HTTP 429'))

		const partial = await importYouTubeMusicPlaylist(PLAYLIST_ID)

		expect(partial).toMatchObject({ importedCount: 100, incompleteReason: 'HTTP 429' })
		expect((await readStores()).playlists[0]?.source?.isComplete).toBe(false)

		mockPagedSource(videoIds)
		const complete = await importYouTubeMusicPlaylist(PLAYLIST_ID)

		expect(complete.playlistId).toBe(partial.playlistId)
		expect((await readStores()).playlists[0]?.source?.isComplete).toBe(true)
		expect(await readPlaylistVideoIds(complete.playlistId)).toEqual(videoIds)
	})

	it('stops when the source keeps returning the same page', async () => {
		mockSource('video-1')
		const page = { tracks: [createSong('video-1')], skipped: 0, continuation: 'again' }
		vi.mocked(getInnerTubePlaylist).mockResolvedValue({
			playlistId: PLAYLIST_ID,
			title: 'Loop',
			description: '',
			thumbnail: '',
			...page,
		})
		vi.mocked(getInnerTubePlaylistPage).mockResolvedValue(page)

		const result = await importYouTubeMusicPlaylist(PLAYLIST_ID)

		expect(result.importedCount).toBe(1)
		expect(result.incompleteReason).toBeDefined()
		expect(getInnerTubePlaylistPage).toHaveBeenCalledOnce()
	})

	it('leaves the library untouched when it is cancelled', async () => {
		mockPagedSource(createVideoIds(300))
		const controller = new AbortController()

		await expect(
			importYouTubeMusicPlaylist(PLAYLIST_ID, {
				signal: controller.signal,
				onProgress: ({ completed }) => {
					if (completed === 200) {
						controller.abort()
					}
				},
			}),
		).rejects.toMatchObject({ name: 'AbortError' })

		expect(await readStores()).toEqual({ tracks: [], playlists: [], entries: [] })
	})

	it('shares one request between concurrent imports of the same playlist', async () => {
		mockPagedSource(createVideoIds(120))

		await Promise.all([
			importYouTubeMusicPlaylist(PLAYLIST_ID),
			importYouTubeMusicPlaylist(PLAYLIST_ID),
		])

		expect(getInnerTubePlaylist).toHaveBeenCalledOnce()
		expect((await readStores()).playlists).toHaveLength(1)
	})

	it('saves nothing at all when storing fails', async () => {
		mockSource('video-1', 'video-2')
		const { add } = IDBObjectStore.prototype
		vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (
			this: IDBObjectStore,
			...args
		) {
			if (this.name === 'playlistEntries') {
				throw new Error('failed')
			}

			return add.apply(this, args)
		})

		await expect(importYouTubeMusicPlaylist(PLAYLIST_ID)).rejects.toThrow('failed')

		expect(await readStores()).toEqual({ tracks: [], playlists: [], entries: [] })
	})

	it('downloads only the missing tracks', async () => {
		mockSource('video-1', 'video-2', 'video-3')
		const { playlistId } = await importYouTubeMusicPlaylist(PLAYLIST_ID)
		const db = await getDatabase()
		const track = await db.getFromIndex('tracks', 'uuid', 'discovery:youtube:video-2')
		if (!track) {
			throw new Error('Expected the imported track to exist.')
		}
		// fake-indexeddb does not preserve `File.size`.
		await db.put('tracks', {
			...track,
			file: { name: 'video-2.m4a', size: 5 } as Track['file'],
		})
		vi.mocked(downloadSong).mockResolvedValue({ trackId: 1, alreadyDownloaded: false })

		expect(await downloadYouTubeMusicPlaylistOffline(playlistId)).toMatchObject({
			total: 3,
			downloaded: 2,
			alreadyDownloaded: 1,
		})
		expect(vi.mocked(downloadSong).mock.calls.map(([song]) => song.videoId)).toEqual([
			'video-1',
			'video-3',
		])
		expect(await getPlaylistDownloadState(playlistId)).toEqual({ total: 3, downloaded: 1 })
		expect(await getDownloadedTrackIds()).toEqual([track.id])
	})

	it('finishes the running downloads and leaves out the rest when cancelled', async () => {
		mockSource(...createVideoIds(10))
		const { playlistId } = await importYouTubeMusicPlaylist(PLAYLIST_ID)
		const controller = new AbortController()
		vi.mocked(downloadSong).mockImplementation(() => {
			controller.abort()

			return Promise.resolve({ trackId: 1, alreadyDownloaded: false })
		})

		const result = await downloadYouTubeMusicPlaylistOffline(playlistId, {
			signal: controller.signal,
		})

		expect(result.isCancelled).toBe(true)
		expect(result.downloaded + result.skipped).toBe(10)
		expect(result.skipped).toBeGreaterThan(0)
	})

	it('recognises playlists imported by earlier versions', () => {
		const playlist = { description: 'Imported from YouTube Music' } as Playlist

		expect(isYouTubeMusicPlaylist(playlist)).toBe(true)
		expect(isYouTubeMusicPlaylist({ ...playlist, description: 'Mine' })).toBe(false)
	})

	it('downloads every track and counts failures', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {})
		mockSource('video-1', 'video-2', 'video-3')
		const { playlistId } = await importYouTubeMusicPlaylist(PLAYLIST_ID)
		vi.mocked(downloadSong).mockImplementation(({ videoId }) => {
			if (videoId === 'video-2') {
				return Promise.reject(new Error('This video is unavailable.'))
			}

			return Promise.resolve({ trackId: 1, alreadyDownloaded: videoId === 'video-3' })
		})
		const onProgress = vi.fn()

		expect(await downloadYouTubeMusicPlaylistOffline(playlistId, { onProgress })).toEqual({
			total: 3,
			downloaded: 1,
			alreadyDownloaded: 1,
			failed: 1,
			skipped: 0,
			isCancelled: false,
			failures: [{ title: 'Title video-2', reason: 'This video is unavailable.' }],
		})
		expect(onProgress).toHaveBeenLastCalledWith(3, 3)
	})

	it('shows downloads for user-created playlists containing YouTube tracks and skips local files', async () => {
		mockSource('video-1', 'video-2')
		const { playlistId } = await importYouTubeMusicPlaylist(PLAYLIST_ID)
		const db = await getDatabase()
		const playlist = await db.get('playlists', playlistId)
		const entries = await db.getAllFromIndex('playlistEntries', 'playlistId', playlistId)
		const firstEntry = entries[0]
		if (!(playlist && firstEntry)) {
			throw new Error('Expected the imported playlist and track to exist.')
		}
		const sourceTrack = await db.get('tracks', firstEntry.trackId)
		if (!sourceTrack) {
			throw new Error('Expected the imported track to exist.')
		}

		await db.put('playlists', { ...playlist, description: 'Mine', source: undefined })
		const localTrackId = await db.add('tracks', {
			id: 1000,
			uuid: 'local:track',
			name: 'Local song',
			album: sourceTrack.album,
			artists: sourceTrack.artists,
			year: sourceTrack.year,
			duration: sourceTrack.duration,
			genre: sourceTrack.genre,
			trackNo: 0,
			trackOf: 0,
			discNo: 0,
			discOf: 0,
			file: {} as Track['file'],
			scannedAt: 0,
			fileName: 'local.m4a',
			directory: 1,
		})
		await db.add('playlistEntries', {
			id: 1000,
			playlistId,
			trackId: localTrackId,
			addedAt: Date.now(),
		})
		vi.mocked(downloadSong).mockResolvedValue({ trackId: 1, alreadyDownloaded: false })

		const userPlaylist = await db.get('playlists', playlistId)
		if (!userPlaylist) {
			throw new Error('Expected the user-created playlist to exist.')
		}
		expect(isYouTubeMusicPlaylist(userPlaylist)).toBe(false)
		expect(await getPlaylistDownloadState(playlistId)).toEqual({ total: 2, downloaded: 0 })
		expect(await downloadYouTubeMusicPlaylistOffline(playlistId)).toMatchObject({
			total: 2,
			downloaded: 2,
			failed: 0,
		})
		expect(vi.mocked(downloadSong).mock.calls.map(([song]) => song.videoId)).toEqual([
			'video-1',
			'video-2',
		])
	})

	it('continues past three unavailable videos and reports each failure', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {})
		const videoIds = Array.from({ length: 5 }, (_, index) => `video-${index}`)
		mockSource(...videoIds)
		const { playlistId } = await importYouTubeMusicPlaylist(PLAYLIST_ID)
		vi.mocked(downloadSong).mockImplementation(({ videoId }) => {
			if (videoId === 'video-0' || videoId === 'video-1' || videoId === 'video-2') {
				return Promise.reject(
					new Error('This track is no longer available on YouTube Music.'),
				)
			}

			return Promise.resolve({ trackId: 1, alreadyDownloaded: false })
		})

		const result = await downloadYouTubeMusicPlaylistOffline(playlistId)

		expect(result).toMatchObject({
			total: 5,
			downloaded: 2,
			failed: 3,
			skipped: 0,
			failures: [
				{
					title: 'Title video-0',
					reason: 'This track is no longer available on YouTube Music.',
				},
				{
					title: 'Title video-1',
					reason: 'This track is no longer available on YouTube Music.',
				},
				{
					title: 'Title video-2',
					reason: 'This track is no longer available on YouTube Music.',
				},
			],
		})
		expect(vi.mocked(downloadSong).mock.calls).toHaveLength(5)
	})

	it('stops early for network failures and reports the skipped tracks', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {})
		const videoIds = Array.from({ length: 10 }, (_, index) => `video-${index}`)
		mockSource(...videoIds)
		const { playlistId } = await importYouTubeMusicPlaylist(PLAYLIST_ID)
		vi.mocked(downloadSong).mockRejectedValue(
			new Error('Audio download failed: connection refused'),
		)

		const result = await downloadYouTubeMusicPlaylistOffline(playlistId)

		expect(result).toMatchObject({
			total: 10,
			failed: 2,
			skipped: 8,
			stopReason: 'Audio download failed: connection refused',
		})
		expect(vi.mocked(downloadSong).mock.calls).toHaveLength(2)
	})
})
