import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ExternalTrackRegistry } from '../external-tracks.ts'
import { QueueStore, type QueueWindow } from '../queue.svelte.ts'
import { persistQueue } from '../queue-persistence.svelte.ts'

const range = (from: number, to: number): number[] =>
	Array.from({ length: to - from + 1 }, (_, index) => from + index)
const getTrackIds = (window: QueueWindow | null) => window?.rows.map(({ trackId }) => trackId)

describe('queue of the native player', () => {
	let cleanups: (() => void)[] = []
	const createQueue = (isPersisted = false): QueueStore => {
		const queue = new QueueStore()
		if (isPersisted) {
			const tracks = new ExternalTrackRegistry(queue.getReachableTrackIds)
			cleanups.push($effect.root(() => persistQueue(queue, tracks)))
		}

		return queue
	}

	beforeEach(() => localStorage.clear())

	afterEach(() => {
		for (const cleanup of cleanups) {
			cleanup()
		}
		cleanups = []
	})

	it('has nothing without a current row', () => {
		expect(createQueue().getWindow(2, 2, true)).toBeNull()
	})

	it('surrounds the current row', () => {
		const queue = createQueue()
		queue.setSource(range(1, 10), 4)
		queue.enqueue([99], 'last')

		const window = queue.getWindow(2, 3, false)

		expect(getTrackIds(window)).toEqual([3, 4, 5, 99, 6, 7])
		expect(window).toMatchObject({ index: 2, isLoop: false })
	})

	it('places a queued row after the source row it interrupted', () => {
		const queue = createQueue()
		queue.setSource([1, 2, 3], 1)
		queue.enqueue([99], 'next')
		queue.advance()

		const window = queue.getWindow(5, 5, false)

		expect(getTrackIds(window)).toEqual([1, 2, 99, 3])
		expect(window?.index).toBe(2)
	})

	it('loops when it holds the whole queue and continues with the beginning otherwise', () => {
		const queue = createQueue()
		queue.setSource(range(1, 6), 4)

		expect(queue.getWindow(10, 10, true)).toMatchObject({ isLoop: true })
		expect(getTrackIds(queue.getWindow(10, 10, true))).toEqual(range(1, 6))

		const partial = queue.getWindow(1, 4, true)
		expect(partial?.isLoop).toBe(false)
		expect(getTrackIds(partial)).toEqual([4, 5, 6, 1, 2, 3])
	})

	it('comes back in the next session with the same rows', () => {
		const queue = createQueue(true)
		queue.setSource(range(1, 5), 2, { type: 'album', name: 'Album' })
		queue.shuffle = true
		queue.enqueue([99], 'last')
		flushSync()

		const restored = createQueue(true)

		expect(restored.current).toEqual(queue.current)
		expect(restored.getRows()).toEqual(queue.getRows())
		expect(restored.getPosition()).toEqual(queue.getPosition())

		restored.enqueue([100], 'last')
		const entryIds = restored.getWindow(10, 10, false)?.rows.map(({ entryId }) => entryId)
		expect(new Set(entryIds).size).toBe(entryIds?.length)
	})

	it('ignores a queue that was only stored in part', () => {
		const queue = createQueue(true)
		queue.setSource([1, 2], 1)
		flushSync()
		localStorage.setItem(
			'snaeplayer-player.queueRows',
			JSON.stringify({ source: [], orderBeforeShuffle: null, origin: null, manual: [] }),
		)

		expect(createQueue(true).current).toBeNull()
	})
})
