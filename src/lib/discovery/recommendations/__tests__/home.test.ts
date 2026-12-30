import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDatabase } from '#lib/db/database.ts'
import type { PlayHistorySnapshot } from '#lib/db/entities.ts'
import { clearDatabaseStores } from '#lib/db/test-helpers.ts'
import type { InnerTubeArtist, InnerTubeSong } from '#lib/discovery/innertube.ts'
import { createDiscoveryHome } from '#lib/discovery/recommendations/home.ts'
import {
	getSongSignals,
	recordListening,
	setSongDismissed,
} from '#lib/discovery/recommendations/signals.ts'
import { saveSongsAsPlaylist } from '#lib/discovery/save-playlist.ts'
import { type DiscoverySong, songFromInnerTube } from '#lib/discovery/song.ts'
import { dbClearPlayHistory } from '#lib/library/play-history-actions.ts'
import { invokeNative } from '#lib/platform/desktop.ts'

vi.mock('#lib/platform/desktop.ts', () => ({
	invokeNative: vi.fn(),
	hasOnlineCatalog: () => true,
	isDesktopApp: () => true,
}))

const LISTENING_DATA = /plays|completions|skips/

const createSong = (videoId: string, artist: string): InnerTubeSong => ({
	videoId,
	title: `Song ${videoId}`,
	artist,
	artists: [artist],
	album: '',
	duration: '3:00',
	thumbnail: '',
	isExplicit: false,
})

const createArtist = (name: string): InnerTubeArtist => ({
	id: `UC-${name}`,
	name,
	description: '',
	banner: '',
	thumbnail: '',
	isVerified: false,
	songs: Array.from({ length: 5 }, (_, i) => createSong(`${name}-${i}`, name)),
	albums: {
		items: [
			{ id: `${name}-new`, title: `${name} New`, kind: 'album', year: '2026', thumbnail: '' },
			{ id: `${name}-old`, title: `${name} Old`, kind: 'album', year: '2010', thumbnail: '' },
		],
	},
	singles: { items: [] },
	related: ['One', 'Two'].map((suffix) => ({
		id: `UC-${name}-${suffix}`,
		title: `${name} Friend ${suffix}`,
		subtitle: '',
		thumbnail: '',
	})),
})

/** A small world in which every artist has songs, releases and relatives. */
const mockCatalog = (): void => {
	vi.mocked(invokeNative).mockImplementation((command, args = {}) => {
		const { artistName, artistId, videoId, query } = args as Record<string, string>
		switch (command) {
			case 'innertube_find_artist':
				return Promise.resolve({
					id: `UC-${artistName}`,
					title: artistName,
					subtitle: '',
					thumbnail: '',
				})
			case 'innertube_artist':
				return Promise.resolve(createArtist((artistId ?? '').replace('UC-', '')))
			case 'innertube_related_songs':
				return Promise.resolve(
					Array.from({ length: 12 }, (_, i) =>
						createSong(`${videoId}-related-${i}`, `Relative ${i} of ${videoId}`),
					),
				)
			case 'innertube_search':
				return Promise.resolve(
					Array.from({ length: 10 }, (_, i) => createSong(`top-${i}`, `Star ${i}`)),
				)
			case 'innertube_search_entities':
				return Promise.resolve(
					['a', 'b'].map((id) => ({
						id: `${query}-${id}`,
						title: `${query} ${id}`,
						subtitle: '',
						thumbnail: '',
					})),
				)
			default:
				return Promise.reject(new Error(`Unexpected command ${command}`))
		}
	})
}

const createSnapshot = (videoId: string, artist: string): PlayHistorySnapshot => ({
	name: `Song ${videoId}`,
	artist,
	album: '',
	artworkUrl: '',
	duration: 180_000,
	source: 'youtube',
	youtubeVideoId: videoId,
})

const listenTo = async (artist: string): Promise<void> => {
	for (let i = 0; i < 4; i += 1) {
		await recordListening(createSnapshot(`${artist}-0`, artist), 'completed')
	}
}

const NOW = new Date(2026, 5, 1)
const buildHome = (seed = 'day') => createDiscoveryHome({ now: NOW, seed })

describe('Discovery home', () => {
	beforeEach(async () => {
		await clearDatabaseStores()
		mockCatalog()
	})

	afterEach(() => {
		vi.restoreAllMocks()
		vi.resetAllMocks()
	})

	it('shows only impersonal sections to a new listener', async () => {
		const home = await buildHome()

		expect(home.trending).toHaveLength(10)
		expect(home.playlists.length).toBeGreaterThan(0)
		expect(home).toMatchObject({
			madeForYou: [],
			mixes: [],
			basedOnListening: [],
			similarToFavorites: [],
			newReleases: [],
			albums: [],
			artists: [],
			somethingNew: [],
		})
	})

	it('builds personal sections from a small history', async () => {
		await listenTo('Rocker')
		const home = await buildHome()

		expect(home.madeForYou.length).toBeGreaterThan(3)
		expect(home.mixes[0]?.artists[0]).toBe('Rocker')
		expect(home.newReleases.map(({ id }) => id)).toEqual([])
		expect(home.artists.map(({ title }) => title).sort()).toEqual([
			'Rocker Friend One',
			'Rocker Friend Two',
		])
	})

	it('differs between listeners', async () => {
		await listenTo('Rocker')
		const rock = await buildHome()
		await clearDatabaseStores()
		await listenTo('Jazzer')
		const jazz = await buildHome()

		const ids = (songs: DiscoverySong[]) => songs.map(({ videoId }) => videoId)
		expect(ids(rock.madeForYou).filter((id) => ids(jazz.madeForYou).includes(id))).toEqual([])
	})

	it('shows new releases of several liked artists', async () => {
		await listenTo('Rocker')
		await listenTo('Jazzer')

		const home = await buildHome()

		expect(home.newReleases.map(({ id }) => id).sort()).toEqual(['Jazzer-new', 'Rocker-new'])
		expect(home.albums.map(({ id }) => id).sort()).toEqual(['Jazzer-old', 'Rocker-old'])
	})

	it('never repeats a song across its song sections', async () => {
		await listenTo('Rocker')
		await listenTo('Jazzer')
		const home = await buildHome()
		const ids = [
			...home.madeForYou,
			...home.basedOnListening,
			...home.similarToFavorites,
			...home.somethingNew,
		].map(({ videoId }) => videoId)

		expect(new Set(ids).size).toBe(ids.length)
	})

	it('drops a dismissed song everywhere', async () => {
		await listenTo('Rocker')
		const [first] = (await buildHome()).madeForYou
		if (!first) {
			throw new Error('Expected a recommendation.')
		}
		await setSongDismissed(first, true)
		const home = await buildHome()

		const shown = [
			...home.madeForYou,
			...home.basedOnListening,
			...home.somethingNew,
			...home.mixes.flatMap(({ songs }) => songs),
		]
		expect(shown.map(({ videoId }) => videoId)).not.toContain(first.videoId)
	})

	it('never sends titles or play counts, only artists and song ids', async () => {
		await listenTo('Rocker')
		await buildHome()

		const sent = JSON.stringify(vi.mocked(invokeNative).mock.calls)
		expect(sent).toContain('Rocker')
		expect(sent).not.toContain('Song Rocker-0')
		expect(sent).not.toMatch(LISTENING_DATA)
	})

	it('survives a failing source and answers from the cache on the next build', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {})
		await listenTo('Rocker')
		const working = vi.mocked(invokeNative).getMockImplementation()
		vi.mocked(invokeNative).mockImplementation((command, args) =>
			command === 'innertube_search'
				? Promise.reject(new Error('HTTP 500'))
				: (working?.(command, args) ?? Promise.reject(new Error('No answer'))),
		)

		const home = await buildHome()
		expect(home.trending).toEqual([])
		expect(home.madeForYou.length).toBeGreaterThan(0)

		mockCatalog()
		vi.mocked(invokeNative).mockClear()
		await buildHome()
		expect(vi.mocked(invokeNative).mock.calls.map(([command]) => command)).toEqual([
			'innertube_search',
		])
	})

	it('reports an error when nothing could be loaded', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {})
		vi.mocked(invokeNative).mockRejectedValue(new Error('Offline'))

		await expect(buildHome()).rejects.toThrow('Offline')
	})

	it('does not suggest playlists that were imported already', async () => {
		await saveSongsAsPlaylist({
			name: 'Imported',
			description: '',
			source: { type: 'youtube', id: 'top hits-a' },
			songs: [songFromInnerTube(createSong('x', 'Someone'))],
		})
		const home = await buildHome()

		expect(home.playlists.map(({ id }) => id)).not.toContain('top hits-a')
	})

	it('forgets everything along with the play history', async () => {
		await listenTo('Rocker')
		await buildHome()
		await dbClearPlayHistory()
		const db = await getDatabase()

		expect(await getSongSignals()).toEqual([])
		expect(await db.count('discoveryCache')).toBe(0)
	})
})
