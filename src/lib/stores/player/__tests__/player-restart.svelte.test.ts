import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { getDatabase } from '#lib/db/database.ts'
import { dispatchDatabaseChangedEvent } from '#lib/db/events.ts'
import { clearDatabaseStores } from '#lib/db/test-helpers.ts'
import { dbImportTrack } from '#lib/library/scan-actions/scanner/steps/import-track.ts'
import { PlayerStore } from '../player.svelte.ts'

const settle = () => new Promise((resolve) => setTimeout(resolve, 30))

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
			file: new File([], `${name}.mp3`),
			fileName: `${name}.mp3`,
			directory: -1,
			scannedAt: 0,
		},
		undefined,
	)

describe('PlayerStore after a restart', () => {
	let cleanup = () => {}
	let trackIds: number[] = []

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
	})

	afterEach(() => {
		cleanup()
		cleanup = () => {}
	})

	const fillQueue = async () => {
		const player = await openPage()
		player.queue.enqueue([trackIds[0] as number], 'next')
		player.playFrom(1, trackIds, { type: 'playlist', name: 'Mix' })
		player.pause()
		await settle()
	}

	it('goes on with the same queue, without playing anything', async () => {
		await fillQueue()
		const player = await openPage()

		expect(player.queue.current?.trackId).toBe(trackIds[1])
		expect(player.queue.origin?.name).toBe('Mix')
		expect(player.queue.count('manual')).toBe(1)
		expect(player.queue.count('source')).toBe(2)
		expect(player.playing).toBe(false)
		expect(player.canPlayPrev).toBe(true)
	})

	it('knows the length of the song before it is loaded', async () => {
		await fillQueue()

		expect((await openPage()).duration).toBe(60)
	})

	it('drops a song that is no longer in the library', async () => {
		await fillQueue()
		cleanup()
		cleanup = () => {}
		const db = await getDatabase()
		const key = trackIds[1] as number
		await db.delete('tracks', key)
		dispatchDatabaseChangedEvent({ storeName: 'tracks', key, operation: 'delete' })

		const player = await openPage()

		expect(player.queue.current).toBeNull()
		expect(player.queue.count('source')).toBe(3)
	})
})
