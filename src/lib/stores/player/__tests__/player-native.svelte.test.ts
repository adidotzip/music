import 'fake-indexeddb/auto'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearDatabaseStores } from '#lib/db/test-helpers.ts'
import type { DiscoverySong } from '#lib/discovery/song.ts'
import { dbImportTrack } from '#lib/library/scan-actions/scanner/steps/import-track.ts'
import type { NativeFile } from '#lib/platform/native-file.ts'
import type {
	NativePlayerConnection,
	NativePlayerMessage,
	NativePlayerState,
	NativeQueueItem,
} from '#lib/platform/native-player.ts'
import { PlayerStore } from '../player.svelte.ts'

/** Stands in for the service, which plays on while pages come and go. */
const { service } = vi.hoisted(() => {
	const service = {
		items: [] as { entryId: number; trackId: number }[],
		current: undefined as number | undefined,
		revision: 0,
		isPlaying: false,
		send: (_message: unknown): void => {},
		playItem: vi.fn(),
	}

	return { service }
})

const getIndex = () => service.items.findIndex(({ entryId }) => entryId === service.current)
const getState = (): NativePlayerState => ({
	type: 'state',
	revision: service.revision,
	entryId: service.current,
	trackId: service.items[getIndex()]?.trackId,
	isPlaying: service.isPlaying,
	isAdvancing: false,
	isBuffering: false,
	positionMs: 0,
	durationMs: 60_000,
	speed: 1,
})

vi.mock('#lib/platform/desktop.ts', () => ({
	isAndroidApp: () => true,
	isDesktopApp: () => false,
	hasOnlineCatalog: () => true,
	listenNative: () => Promise.resolve(() => {}),
}))
vi.mock('#lib/platform/native-player.ts', () => ({
	nativePlayer: {
		connect: (
			send: (message: NativePlayerMessage) => void,
		): Promise<NativePlayerConnection> => {
			service.send = send as (message: unknown) => void

			return Promise.resolve({
				...getState(),
				isLoaded: service.items.length > 0,
				items: service.items as NativeQueueItem[],
				index: getIndex(),
			})
		},
		playItem: service.playItem,
		syncQueue: (items: NativeQueueItem[], index: number) => {
			if (items[index]?.entryId === service.current) {
				service.items = items
			}

			return Promise.resolve()
		},
		play: () => Promise.resolve(),
		pause: () => Promise.resolve(),
		seek: () => Promise.resolve(),
		stop: () => Promise.resolve(),
		setOptions: () => Promise.resolve(),
		setEqualizer: () => Promise.resolve(),
	},
}))

const settle = () => new Promise((resolve) => setTimeout(resolve, 30))
const getQueuedTracks = () => service.items.map(({ trackId }) => trackId)

const addTrack = (name: string) =>
	dbImportTrack(
		{
			name,
			album: 'Album',
			artists: ['Artist'],
			year: '2000',
			duration: 60,
			genre: [],
			trackNo: 0,
			trackOf: 0,
			discNo: 0,
			discOf: 0,
			uuid: crypto.randomUUID(),
			file: {
				kind: 'native-file',
				uri: `content://${name}`,
				name,
				size: 1,
				lastModified: 0,
			} satisfies NativeFile,
			fileName: name,
			directory: 1,
			scannedAt: 0,
		},
		undefined,
	)

describe('PlayerStore in the Android app', () => {
	let cleanup = () => {}
	let trackIds: number[] = []

	/** Closing the page leaves the service running. */
	const openPage = async (): Promise<PlayerStore> => {
		cleanup()
		let player!: PlayerStore
		cleanup = $effect.root(() => {
			player = new PlayerStore()
		})
		await settle()

		return player
	}

	beforeEach(async () => {
		localStorage.clear()
		await clearDatabaseStores()
		trackIds = []
		for (const name of ['a', 'b', 'c', 'd']) {
			trackIds.push(await addTrack(name))
		}
		Object.assign(service, { items: [], current: undefined, revision: 0, isPlaying: false })
		service.playItem.mockImplementation(
			({
				item,
				revision,
				play,
			}: {
				item: NativeQueueItem
				revision: number
				play: boolean
			}) => {
				if (!service.items.some(({ entryId }) => entryId === item.entryId)) {
					service.items = [item]
				}
				Object.assign(service, { current: item.entryId, revision, isPlaying: play })
				service.send(getState())

				return Promise.resolve()
			},
		)
	})

	afterEach(() => {
		cleanup()
		cleanup = () => {}
		vi.clearAllMocks()
	})

	it('hands over the queue and keeps it up to date', async () => {
		const player = await openPage()
		player.playFrom(1, trackIds)
		await settle()

		expect(player.playing).toBe(true)
		expect(getQueuedTracks()).toEqual(trackIds)

		player.queue.enqueue([trackIds[0] ?? 0], 'next')
		await settle()

		expect(getQueuedTracks()).toEqual([0, 1, 0, 2, 3].map((index) => trackIds[index]))
	})

	it('follows the service without starting the song again', async () => {
		const player = await openPage()
		player.playFrom(0, trackIds)
		await settle()

		service.current = service.items[1]?.entryId
		service.send({ ...getState(), transition: 'auto' })
		await settle()
		flushSync()

		expect(player.queue.current?.trackId).toBe(trackIds[1])
		expect(player.nowPlaying?.title).toBe('b')
		expect(service.playItem).toHaveBeenCalledTimes(1)
	})

	it('shows what plays after the page was closed in the meantime', async () => {
		const first = await openPage()
		first.playFrom(0, trackIds)
		await settle()
		service.current = service.items[2]?.entryId

		const player = await openPage()

		expect(player.playing).toBe(true)
		expect(player.queue.current?.trackId).toBe(trackIds[2])
		expect(player.queue.count('source')).toBe(1)
		expect(service.playItem).toHaveBeenCalledTimes(1)
	})

	it('streams songs and still knows them when the page is opened again', async () => {
		const song: DiscoverySong = {
			trackId: 'video',
			videoId: 'video',
			title: 'Streamed',
			artist: 'Artist',
			artists: ['Artist'],
			album: 'Album',
			artwork: 'https://example.com/cover.jpg',
			duration: 60_000,
			isExplicit: false,
		}
		const first = await openPage()
		await first.playDiscoverySongs([song, { ...song, videoId: 'other' }], 0)
		await settle()

		expect(service.items).toMatchObject([
			{ uri: 'adi-stream://youtube/video', artworkUrl: song.artwork, durationMs: 60_000 },
			{ uri: 'adi-stream://youtube/other' },
		])

		const player = await openPage()

		expect(player.nowPlaying?.title).toBe('Streamed')
		expect(player.playing).toBe(true)
	})

	it('takes the queue of the service when the page has lost its own', async () => {
		const first = await openPage()
		first.playFrom(1, trackIds)
		await settle()
		cleanup()
		localStorage.clear()

		const player = await openPage()

		expect(player.queue.current?.trackId).toBe(trackIds[1])
		expect(player.queue.count('source')).toBe(2)
	})
})
