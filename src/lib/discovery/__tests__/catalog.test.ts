import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDatabase } from '#lib/db/database.ts'
import { clearDatabaseStores } from '#lib/db/test-helpers.ts'
import {
	dedupeArtists,
	findArtist,
	findQueriedArtist,
	getArtistProfile,
	getPlaylistPreview,
	pickQueriedArtist,
	searchArtists,
} from '#lib/discovery/catalog.ts'
import type { InnerTubeArtist, InnerTubeSearchEntity } from '#lib/discovery/innertube.ts'
import { invokeNative } from '#lib/platform/desktop.ts'

vi.mock('#lib/platform/desktop.ts', () => ({
	invokeNative: vi.fn(),
	hasOnlineCatalog: () => true,
	isDesktopApp: () => true,
}))

const THUMBNAIL = 'https://yt3.ggpht.com/artist=s512'

const createEntity = (id: string, title: string): InnerTubeSearchEntity => ({
	id,
	title,
	subtitle: 'Artist',
	thumbnail: THUMBNAIL,
})

const createArtist = (overrides: Partial<InnerTubeArtist> = {}): InnerTubeArtist => ({
	id: 'UC1',
	name: 'Post Malone',
	description: '',
	banner: '',
	thumbnail: THUMBNAIL,
	isVerified: false,
	songs: [],
	albums: { items: [] },
	singles: { items: [] },
	related: [],
	...overrides,
})

describe('online catalog', () => {
	beforeEach(async () => {
		await clearDatabaseStores()
	})

	afterEach(() => {
		vi.restoreAllMocks()
		vi.resetAllMocks()
		vi.useRealTimers()
	})

	it('requests an artist once and answers from the cache afterwards', async () => {
		vi.mocked(invokeNative).mockResolvedValue(createArtist())

		const [first, second] = await Promise.all([
			getArtistProfile('UC1'),
			getArtistProfile('UC1'),
		])
		const third = await getArtistProfile('UC1')

		expect(first).toBe(second)
		expect(third).toEqual(first)
		expect(invokeNative).toHaveBeenCalledExactlyOnceWith('innertube_artist', {
			artistId: 'UC1',
		})
	})

	it('keeps missing fields empty and drops images of unknown hosts', async () => {
		vi.mocked(invokeNative).mockResolvedValue(
			createArtist({ thumbnail: 'https://example.com/a.jpg', banner: 'http://x/y.jpg' }),
		)

		expect(await getArtistProfile('UC1')).toMatchObject({
			description: '',
			thumbnail: '',
			banner: '',
			songs: [],
		})
	})

	it('falls back to an outdated profile when it cannot be renewed', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {})
		vi.mocked(invokeNative).mockResolvedValueOnce(createArtist())
		await getArtistProfile('UC1')
		const db = await getDatabase()
		const entry = await db.get('discoveryCache', 'artist:UC1')
		if (!entry) {
			throw new Error('Expected the profile to be cached.')
		}
		await db.put('discoveryCache', { ...entry, fetchedAt: 0 })
		vi.mocked(invokeNative).mockRejectedValue('Offline')

		expect((await getArtistProfile('UC1')).name).toBe('Post Malone')
		expect(invokeNative).toHaveBeenCalledTimes(2)
	})

	it('does not cache failures', async () => {
		vi.mocked(invokeNative).mockRejectedValueOnce('Offline')
		await expect(getArtistProfile('UC1')).rejects.toBe('Offline')
		vi.mocked(invokeNative).mockResolvedValue(createArtist())

		expect((await getArtistProfile('UC1')).name).toBe('Post Malone')
	})

	it('remembers that an artist does not exist', async () => {
		vi.mocked(invokeNative).mockResolvedValue(null)

		expect(await findArtist('Nobody')).toBeNull()
		expect(await findArtist(' nobody ')).toBeNull()
		expect(invokeNative).toHaveBeenCalledOnce()
	})

	it('lists every song of a preview once', async () => {
		const track = {
			videoId: 'a',
			title: 'A',
			artist: 'B',
			album: '',
			duration: '1:00',
			thumbnail: '',
			isExplicit: false,
		}
		vi.mocked(invokeNative).mockResolvedValue({
			playlistId: 'PL1234567890',
			title: 'List',
			description: '',
			thumbnail: '',
			tracks: [track, track],
			skipped: 0,
		})

		expect((await getPlaylistPreview('PL1234567890')).songs).toHaveLength(1)
	})
})

describe('artist search', () => {
	beforeEach(async () => {
		await clearDatabaseStores()
	})

	afterEach(() => {
		vi.resetAllMocks()
	})

	it('keeps one profile per artist but not one per name', () => {
		const artists = [
			createEntity('UC1', 'Nirvana'),
			createEntity('UC1', 'Nirvana'),
			createEntity('UC2', 'Nirvana - Topic'),
			createEntity('UC3', 'Nirvana'),
			createEntity('UC4', 'Unknown Band - Topic'),
		]

		expect(dedupeArtists(artists).map(({ id }) => id)).toEqual(['UC1', 'UC3', 'UC4'])
	})

	it('picks the artist the query names, not one that merely contains it', () => {
		const artists = [
			createEntity('UC1', 'Queen Naija'),
			createEntity('UC2', 'Queen'),
			createEntity('UC3', 'Beyoncé'),
		]

		expect(pickQueriedArtist('queen', artists)?.id).toBe('UC2')
		expect(pickQueriedArtist('beyonce', artists)?.id).toBe('UC3')
		expect(pickQueriedArtist('bohemian rhapsody', artists)).toBeUndefined()
		expect(pickQueriedArtist('  ', artists)).toBeUndefined()
	})

	it('tells apart artists in other scripts', () => {
		const artists = [createEntity('UC1', '宇多田ヒカル'), createEntity('UC2', '米津玄師')]

		expect(pickQueriedArtist('米津玄師', artists)?.id).toBe('UC2')
	})

	it('deduplicates the results of a search', async () => {
		vi.mocked(invokeNative).mockResolvedValue([
			createEntity('UC1', 'Nirvana'),
			createEntity('UC2', 'Nirvana - Topic'),
		])

		expect(await searchArtists('nirvana')).toHaveLength(1)
		expect(invokeNative).toHaveBeenCalledWith('innertube_search_entities', {
			query: 'nirvana',
			kind: 'artists',
		})
	})

	it('looks up native names that the results only contain romanized', async () => {
		vi.mocked(invokeNative).mockImplementation((command) =>
			Promise.resolve(
				command === 'innertube_find_artist'
					? createEntity('UC1', '米津玄師')
					: [createEntity('UC1', 'Kenshi Yonezu')],
			),
		)

		expect((await findQueriedArtist('米津玄師'))?.id).toBe('UC1')
	})

	it('does not look up the artist of every song title', async () => {
		vi.mocked(invokeNative).mockResolvedValue([createEntity('UC1', 'Queen')])

		expect(await findQueriedArtist('bohemian rhapsody')).toBeUndefined()
		expect(invokeNative).toHaveBeenCalledOnce()
	})
})
