import type { FileLoadFailReason } from '#lib/library/file-resolver.ts'
import {
	type NativePlayer,
	type NativePlayerConnection,
	type NativePlayerMessage,
	type NativePlayerState,
	type NativeQueueItem,
	nativePlayer,
} from '#lib/platform/native-player.ts'
import { CURRENT_TIME_UPDATE_TIMEOUT_MS } from './engine.ts'
import type { EqualizerSettings } from './equalizer-chain.ts'
import type {
	PlaybackBackend,
	PlaybackOutput,
	SwitchAndPlayOptions,
} from './playback-controller.svelte.ts'

export type NativeItemResult =
	| { status: 'loaded'; item: NativeQueueItem }
	| { status: FileLoadFailReason }

/** What surrounds the current row, from which the native player continues on its own. */
export interface NativeQueueWindow {
	rows: readonly { entryId: number; trackId: number }[]
	/** Position of the current row. */
	index: number
	/** Whether the rows are the whole queue and start over after the last one. */
	isLoop: boolean
}

export interface NativeRowChange {
	entryId: number
	/** How much was heard of the row before, in seconds. */
	previousPosition: number
	isPreviousFinished: boolean
}

interface NativePlaybackOptions {
	/** Row that tracks are played from, the same track can be on several ones. */
	getCurrentEntryId: () => number | undefined
	getItem: (row: { entryId: number; trackId: number }) => Promise<NativeItemResult>
	/** The player went on to another row by itself, or was asked to outside of the page. */
	onRowChange: (change: NativeRowChange) => void
	/** The current song started over because it repeats. */
	onRepeat: () => void
	/** The last song has ended, or playback pauses after each one. */
	onTrackEnded: () => void
	/** The name is known when the song that failed need not be the current one anymore. */
	onError: (reason: FileLoadFailReason, name?: string) => void
}

type RepeatMode = 'none' | 'one' | 'all'

const logFailure = (error: unknown): void => console.error('[native player]', error)

/**
 * Plays through the native player of the Android app. That one owns the playback: it advances
 * the queue without the page, and is controlled by the lock screen, headphones and Bluetooth
 * devices as well. This class sends it what the listener does here and mirrors its state.
 */
export class NativePlaybackController implements PlaybackBackend {
	readonly #options: NativePlaybackOptions
	readonly #player: NativePlayer

	/** Numbers the commands, states from before the last one are outdated. */
	#revision = 0
	#entryId: number | undefined
	/** Whether the native player has the current row, as opposed to one remembered or on its way. */
	#isLoaded = false
	#loadRequest = 0
	#syncRequest = 0

	playing = $state(false)
	duration = $state(0)
	loading = $state(false)
	currentTime = $state(0)
	readonly output: PlaybackOutput = 'native'

	/** Where the position was last known, it is calculated from there. */
	#anchor = { position: 0, at: 0, speed: 1, isAdvancing: false }
	#timer: ReturnType<typeof setInterval> | undefined

	#volume = 1
	#speed = 1
	#preservePitch = true
	#repeat: RepeatMode = 'none'
	#isLoop = false
	#pauseAtEnd = false

	constructor(options: NativePlaybackOptions, player: NativePlayer = nativePlayer) {
		this.#options = options
		this.#player = player
		document.addEventListener('visibilitychange', this.#updateTimer)
	}

	/** Returns what plays already, or what did when the app was last used. */
	async connect(): Promise<NativePlayerConnection> {
		const connection = await this.#player.connect(this.#handleMessage)
		// The player counts on from the last page, which can have been closed since.
		this.#revision = Math.max(this.#revision, connection.revision)

		return connection
	}

	/** Shows the row of an earlier session. It is loaded once it should play. */
	restore(entryId: number, connection: NativePlayerConnection): void {
		this.#entryId = entryId
		this.#isLoaded = connection.isLoaded
		this.#applyState(connection)
		if (connection.durationMs === 0) {
			// Nothing is loaded, but it is known from the last time.
			this.duration = (connection.items[connection.index]?.durationMs ?? 0) / 1000
		}
	}

	async play(trackId: number, options: SwitchAndPlayOptions = {}): Promise<void> {
		const entryId = this.#options.getCurrentEntryId()
		console.warn('TRACE play', entryId, new Error('x').stack)
		invariant(entryId !== undefined, 'Only rows of the queue can be played')
		this.playing = true

		const isCurrent = this.#entryId === entryId
		if (isCurrent && this.#isLoaded && !options.fromBeginning) {
			this.#run((revision) => this.#player.play(revision))

			return
		}

		const position = isCurrent && !options.fromBeginning ? this.currentTime : 0
		this.#entryId = entryId
		this.#isLoaded = false
		this.#loadRequest += 1
		const request = this.#loadRequest
		this.loading = true
		this.#setAnchor(position, false)

		const result = await this.#options.getItem({ entryId, trackId })
		if (request !== this.#loadRequest) {
			return
		}

		if (result.status !== 'loaded') {
			this.playing = false
			this.loading = false
			this.#run((next) => this.#player.pause(next))
			this.#options.onError(result.status)

			return
		}

		this.duration = result.item.durationMs / 1000
		this.#isLoaded = true
		this.#run((next) =>
			this.#player.playItem({
				revision: next,
				item: result.item,
				// It could have been changed in the meantime.
				positionMs: Math.round(this.currentTime * 1000),
				play: this.playing,
			}),
		)
	}

	/** Hands over the rows around the current one. Rows that cannot be played are left out. */
	async syncQueue(window: NativeQueueWindow): Promise<void> {
		this.#syncRequest += 1
		const request = this.#syncRequest
		const current = window.rows[window.index]
		const results = await Promise.all(window.rows.map((row) => this.#options.getItem(row)))
		if (request !== this.#syncRequest || !current) {
			return
		}

		const items = results.flatMap((result) => (result.status === 'loaded' ? [result.item] : []))
		const index = items.findIndex(({ entryId }) => entryId === current.entryId)
		if (index === -1) {
			return
		}

		this.#isLoop = window.isLoop
		this.#sendOptions()
		await this.#player.syncQueue(items, index).catch(logFailure)
	}

	/** The native player loads the next song by itself. */
	preloadNext(): Promise<void> {
		return Promise.resolve()
	}

	abortNext(): void {
		// Nothing was preloaded.
	}

	pause(): void {
		console.warn('TRACE pause', new Error('x').stack)
		this.playing = false
		this.#setAnchor(this.#getPosition(), false)
		if (this.#isLoaded) {
			this.#run((revision) => this.#player.pause(revision))
		}
	}

	seek(time: number): void {
		this.#setAnchor(time, this.#anchor.isAdvancing)
		if (this.#isLoaded) {
			this.#run((revision) => this.#player.seek(revision, Math.round(time * 1000)))
		}
	}

	abort(): void {
		this.playing = false
		this.loading = false
		this.duration = 0
		this.#entryId = undefined
		this.#isLoaded = false
		this.#loadRequest += 1
		this.#syncRequest += 1
		this.#setAnchor(0, false)
		this.#run((revision) => this.#player.stop(revision))
	}

	/** @param volume From 0 to 100. */
	setVolume(volume: number): void {
		this.#volume = volume / 100
		this.#sendOptions()
	}

	setEqualizer(settings: EqualizerSettings | null): void {
		this.#player.setEqualizer(settings).catch(logFailure)
	}

	setPlaybackRate(rate: number, preservePitch: boolean): void {
		this.#speed = rate
		this.#preservePitch = preservePitch
		this.#sendOptions()
	}

	setQueueBehavior(repeat: RepeatMode, pauseAtEnd: boolean): void {
		this.#repeat = repeat
		this.#pauseAtEnd = pauseAtEnd
		this.#sendOptions()
	}

	/** The page is about to go away, the native player goes on. */
	dispose(): void {
		clearInterval(this.#timer)
		document.removeEventListener('visibilitychange', this.#updateTimer)
	}

	#sendOptions(): void {
		// The rows after the last one come from the page when the player does not have all of them.
		const repeat = this.#repeat === 'all' && !this.#isLoop ? 'none' : this.#repeat
		this.#player
			.setOptions({
				repeat,
				pauseAtEnd: this.#pauseAtEnd,
				speed: this.#speed,
				pitch: this.#preservePitch ? 1 : this.#speed,
				volume: this.#volume,
			})
			.catch(logFailure)
	}

	#run(command: (revision: number) => Promise<void>): void {
		this.#revision += 1
		command(this.#revision).catch((error: unknown) => {
			logFailure(error)
			this.playing = false
			this.loading = false
			this.#isLoaded = false
			this.#setAnchor(this.#getPosition(), false)
			this.#options.onError('error')
		})
	}

	#handleMessage = (message: NativePlayerMessage): void => {
		console.warn('TRACE msg', this.#revision, this.#entryId, this.#isLoaded, JSON.stringify(message))
		if (message.type === 'error') {
			this.#options.onError(message.reason, message.title)

			return
		}

		// The listener did something since, about which the player reports next.
		if (message.revision < this.#revision || !this.#isLoaded) {
			return
		}

		const { entryId, transition, isFinished } = message
		if (typeof entryId !== 'number') {
			return
		}

		if (entryId !== this.#entryId) {
			const previousPosition = this.#getPosition()
			this.#entryId = entryId
			this.#setAnchor(0, false)
			this.#applyState(message)
			this.#options.onRowChange({
				entryId,
				previousPosition,
				isPreviousFinished: transition === 'auto',
			})

			return
		}

		this.#applyState(message)
		if (transition) {
			this.#options.onRepeat()
		} else if (isFinished) {
			this.#options.onTrackEnded()
		}
	}

	#applyState(state: NativePlayerState): void {
		this.playing = state.isPlaying
		this.loading = state.isPlaying && state.isBuffering
		if (state.durationMs > 0) {
			this.duration = state.durationMs / 1000
		}
		this.#anchor.speed = state.speed
		// Until a song is loaded, the position can still be the one of the song before.
		const position = state.isBuffering ? this.#getPosition() : state.positionMs / 1000
		this.#setAnchor(position, state.isAdvancing)
	}

	#getPosition(): number {
		const { position, at, speed, isAdvancing } = this.#anchor
		const elapsed = isAdvancing ? ((performance.now() - at) / 1000) * speed : 0
		const time = position + elapsed

		return this.duration > 0 ? Math.min(time, this.duration) : time
	}

	#setAnchor(position: number, isAdvancing: boolean): void {
		this.#anchor = { position, at: performance.now(), speed: this.#anchor.speed, isAdvancing }
		this.currentTime = position
		this.#updateTimer()
	}

	/** Nobody sees the position in the background, where every wake-up costs battery. */
	#updateTimer = (): void => {
		clearInterval(this.#timer)
		this.#timer = undefined
		this.#updateTime()
		if (this.#anchor.isAdvancing && document.visibilityState === 'visible') {
			this.#timer = setInterval(this.#updateTime, CURRENT_TIME_UPDATE_TIMEOUT_MS)
		}
	}

	#updateTime = (): void => {
		this.currentTime = this.#getPosition()
	}
}
