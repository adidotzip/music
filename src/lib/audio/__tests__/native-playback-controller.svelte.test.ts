import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
	NativePlayer,
	NativePlayerMessage,
	NativePlayerState,
	NativeQueueItem,
} from '#lib/platform/native-player.ts'
import {
	type NativeItemResult,
	NativePlaybackController,
} from '../native-playback-controller.svelte.ts'

const createItem = (entryId: number): NativeQueueItem => ({
	entryId,
	trackId: entryId * 10,
	uri: `content://music/${entryId}`,
	title: `Song ${entryId}`,
	durationMs: 100_000,
})

const createState = (state: Partial<NativePlayerState>): NativePlayerState => ({
	type: 'state',
	revision: 0,
	isPlaying: true,
	isAdvancing: true,
	isBuffering: false,
	positionMs: 0,
	durationMs: 100_000,
	speed: 1,
	...state,
})

const setup = () => {
	let send: (message: NativePlayerMessage) => void = () => {}
	const done = () => Promise.resolve()
	const player = {
		connect: vi.fn((onMessage: typeof send) => {
			send = onMessage

			return Promise.resolve({
				...createState({ isPlaying: false, isAdvancing: false }),
				isLoaded: false,
				items: [],
				index: 0,
			})
		}),
		playItem: vi.fn(done),
		syncQueue: vi.fn(done),
		play: vi.fn(done),
		pause: vi.fn(done),
		seek: vi.fn(done),
		stop: vi.fn(done),
		setOptions: vi.fn(done),
		setEqualizer: vi.fn(done),
	}
	let current: number | undefined
	const options = {
		getCurrentEntryId: () => current,
		getItem: vi.fn(
			({ entryId }: { entryId: number }): Promise<NativeItemResult> =>
				Promise.resolve({ status: 'loaded', item: createItem(entryId) }),
		),
		onRowChange: vi.fn(),
		onRepeat: vi.fn(),
		onTrackEnded: vi.fn(),
		onError: vi.fn(),
	}
	const controller = new NativePlaybackController(options, player as NativePlayer)
	const play = (entryId: number, playOptions?: { fromBeginning: boolean }) => {
		current = entryId

		return controller.play(entryId * 10, playOptions)
	}
	const getRevision = (): number =>
		Math.max(
			0,
			...player.playItem.mock.calls.map(
				([args]: unknown[]) => (args as { revision: number }).revision,
			),
			...[player.play, player.pause, player.seek, player.stop].flatMap(({ mock }) =>
				mock.calls.map(([revision]: unknown[]) => revision as number),
			),
		)

	return {
		play,
		controller,
		player,
		options,
		getRevision,
		send: (m: NativePlayerMessage) => send(m),
	}
}

describe('NativePlaybackController', () => {
	let context: ReturnType<typeof setup>
	const start = async (entryId: number) => {
		await context.controller.connect()
		await context.play(entryId, { fromBeginning: true })
	}
	const report = (state: Partial<NativePlayerState>) =>
		context.send(createState({ revision: context.getRevision(), ...state }))

	beforeEach(() => {
		vi.useFakeTimers()
		context = setup()
	})

	afterEach(() => {
		context.controller.dispose()
		vi.useRealTimers()
	})

	it('plays a row and calculates the position between the states', async () => {
		await start(1)
		expect(context.player.playItem).toHaveBeenCalledWith(
			expect.objectContaining({ item: createItem(1), positionMs: 0, play: true }),
		)

		report({ entryId: 1, positionMs: 5000, speed: 2 })
		vi.advanceTimersByTime(3000)

		expect(context.controller.currentTime).toBeCloseTo(11, 1)
		expect(context.controller.duration).toBe(100)
	})

	it('ignores states from before the last command', async () => {
		await start(1)
		report({ entryId: 1 })
		const outdated = context.getRevision()
		context.controller.pause()

		context.send(createState({ revision: outdated, entryId: 1 }))

		expect(context.controller.playing).toBe(false)
	})

	it('follows the player to the next row without starting anything', async () => {
		await start(1)
		report({ entryId: 1, positionMs: 99_000 })
		report({ entryId: 2, transition: 'auto' })

		expect(context.options.onRowChange).toHaveBeenCalledExactlyOnceWith({
			entryId: 2,
			previousPosition: 99,
			isPreviousFinished: true,
		})
		expect(context.player.playItem).toHaveBeenCalledTimes(1)

		// The row is known now, so playing it again only resumes.
		await context.play(2)
		expect(context.player.play).toHaveBeenCalledTimes(1)
	})

	it('does not mistake the position of the previous song for the one of the next', async () => {
		await start(1)
		report({ entryId: 1, isAdvancing: false, isBuffering: true, positionMs: 42_000 })
		expect(context.controller.currentTime).toBe(0)

		report({ entryId: 1, positionMs: 1000 })
		report({ entryId: 2, isAdvancing: false, isBuffering: true, positionMs: 42_000 })
		expect(context.controller.currentTime).toBe(0)

		report({ entryId: 2, positionMs: 500 })
		expect(context.controller.currentTime).toBeCloseTo(0.5, 1)
	})

	it('tells apart repetitions, skips and the end of the queue', async () => {
		await start(1)
		report({ entryId: 1, transition: 'repeat' })
		expect(context.options.onRepeat).toHaveBeenCalledTimes(1)

		report({ entryId: 1, isPlaying: false, isFinished: true })
		expect(context.options.onTrackEnded).toHaveBeenCalledTimes(1)

		report({ entryId: 3 })
		expect(context.options.onRowChange).toHaveBeenCalledWith(
			expect.objectContaining({ entryId: 3, isPreviousFinished: false }),
		)
	})

	it('plays only the last of several rows chosen in a row', async () => {
		await context.controller.connect()
		const first = context.play(1, { fromBeginning: true })
		const second = context.play(2, { fromBeginning: true })
		await Promise.all([first, second])

		expect(context.player.playItem).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ item: createItem(2) }),
		)
	})

	it('stays silent when it is paused before the song was found', async () => {
		await context.controller.connect()
		const playing = context.play(1, { fromBeginning: true })
		context.controller.pause()
		await playing

		expect(context.player.playItem).toHaveBeenCalledWith(
			expect.objectContaining({ play: false }),
		)
	})

	it('reports songs without a file', async () => {
		context.options.getItem.mockResolvedValue({ status: 'not-found' })
		await start(1)

		expect(context.controller.playing).toBe(false)
		expect(context.options.onError).toHaveBeenCalledWith('not-found')
		expect(context.player.playItem).not.toHaveBeenCalled()
	})

	it('continues a remembered song where it was', async () => {
		const connection = await context.controller.connect()
		context.controller.restore(1, {
			...connection,
			positionMs: 42_000,
			durationMs: 0,
			items: [createItem(1)],
		})
		expect(context.controller.duration).toBe(100)

		await context.play(1)

		expect(context.player.playItem).toHaveBeenCalledWith(
			expect.objectContaining({ positionMs: 42_000 }),
		)
	})

	it('leaves rows out of the queue that cannot be played', async () => {
		context.options.getItem.mockImplementation(({ entryId }) =>
			Promise.resolve(
				entryId === 2
					? { status: 'not-found' }
					: { status: 'loaded', item: createItem(entryId) },
			),
		)
		const rows = [1, 2, 3, 4].map((entryId) => ({ entryId, trackId: entryId * 10 }))

		await context.controller.syncQueue({ rows, index: 2, isLoop: false })

		expect(context.player.syncQueue).toHaveBeenCalledWith([1, 3, 4].map(createItem), 1)
	})

	it('lets the player repeat the queue only when it has all of it', async () => {
		const rows = [{ entryId: 1, trackId: 10 }]
		context.controller.setQueueBehavior('all', false)
		await context.controller.syncQueue({ rows, index: 0, isLoop: false })
		expect(context.player.setOptions).toHaveBeenLastCalledWith(
			expect.objectContaining({ repeat: 'none' }),
		)

		await context.controller.syncQueue({ rows, index: 0, isLoop: true })
		expect(context.player.setOptions).toHaveBeenLastCalledWith(
			expect.objectContaining({ repeat: 'all' }),
		)
	})
})
