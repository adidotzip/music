import { isAbortError } from '#lib/helpers/utils/errors.ts'
import type { FileLoadFailReason } from '#lib/library/file-resolver.ts'
import type { AudioGraph } from './audio-graph.svelte.ts'
import type { AudioEngineOptions } from './engine.ts'
import type { AudioBufferEngine } from './engine-buffer.svelte.ts'
import { createHTMLAudioEngine, type HTMLAudioEngine } from './engine-html.svelte.ts'
import { createYouTubeAudioEngine, YouTubeAudioEngine } from './engine-youtube.svelte.ts'
import type { EqualizerSettings } from './equalizer-chain.ts'

type AudioEngine = AudioBufferEngine | HTMLAudioEngine | YouTubeAudioEngine

/** Its decoder is large and only needed for gapless playback of lossless files. */
const importBufferEngine = () => import('./engine-buffer.svelte.ts')

const isBufferEngine = (engine: AudioEngine | null): engine is AudioBufferEngine =>
	engine !== null && 'endTime' in engine

type TrackLoaderResult =
	| { status: 'loaded'; file: File; codec: string; duration: number }
	| {
			status: 'youtube'
			videoId: string
			duration: number
			/** Fetches the audio itself, for when the equalizer cannot be applied to the stream. */
			loadAudio: () => Promise<Blob>
	  }
	| { status: FileLoadFailReason }

type TrackLoadReason = 'load' | 'preload'

export type TrackLoader = (trackId: number, reason: TrackLoadReason) => Promise<TrackLoaderResult>

type EngineLoadResult =
	| { status: 'loaded'; engine: AudioEngine; loadAudio?: () => Promise<Blob> }
	| { status: 'aborted' }
	| { status: 'failed'; reason: FileLoadFailReason }

interface EngineStateIdle {
	status: 'idle'
}
interface EngineStateLoading {
	status: 'loading'
	trackId: number
	controller: AbortController
}
interface EngineStateReady {
	status: 'ready'
	trackId: number
	engine: AudioEngine
	controller: AbortController
	loadAudio?: () => Promise<Blob>
}
interface EngineStateFailed {
	status: 'failed'
	trackId: number
	reason: FileLoadFailReason | 'gapless-unavailable'
}

type EngineState = EngineStateIdle | EngineStateLoading | EngineStateReady | EngineStateFailed

const idle = (): EngineStateIdle => ({ status: 'idle' })

const failed = (trackId: number, reason: EngineStateFailed['reason']): EngineStateFailed => ({
	status: 'failed',
	trackId,
	reason,
})

const createStateTransition = (trackId: number) => {
	const controller = new AbortController()

	return {
		loading: (): EngineStateLoading => ({ status: 'loading', trackId, controller }),
		ready: (engine: AudioEngine, loadAudio?: () => Promise<Blob>): EngineStateReady => ({
			status: 'ready',
			trackId,
			engine,
			controller,
			loadAudio,
		}),
		failed: (reason: EngineStateFailed['reason']): EngineStateFailed => failed(trackId, reason),
	}
}

interface AudioPlayerOptions {
	trackLoader: TrackLoader
	onTrackEnded: () => void
	onError: (reason: FileLoadFailReason) => void
	/** The current song goes on without the equalizer. */
	onEqualizerUnavailable: () => void
	isGaplessEnabled: () => boolean
}

interface TryLoadEngineOptions {
	signal: AbortSignal
	// Using getter so that we can get latest value, only when we actually start loading the audio
	scheduleAt?: () => number
	mustBeGapless?: boolean
	reason: TrackLoadReason
}

export interface SwitchAndPlayOptions {
	gapless?: boolean
	fromBeginning?: boolean
}

/**
 * What produces the sound, and with it a system media card. All but `native`, the player of
 * the Android app, are parts of the web view.
 */
export type PlaybackOutput = 'element' | 'graph' | 'stream' | 'native'

/** What the player needs to play one track after another. */
export interface PlaybackBackend {
	readonly playing: boolean
	readonly duration: number
	readonly loading: boolean
	readonly currentTime: number
	readonly output: PlaybackOutput | undefined
	play: (trackId: number, options?: SwitchAndPlayOptions) => Promise<void>
	preloadNext: (trackId: number) => Promise<void>
	abortNext: () => void
	pause: () => void
	seek: (time: number) => void
	abort: () => void
	setVolume: (volume: number) => void
	setEqualizer: (settings: EqualizerSettings | null) => void
	setPlaybackRate: (rate: number, preservePitch: boolean) => void
}

const getOutput = (engine: AudioEngine): PlaybackOutput => {
	if (engine instanceof YouTubeAudioEngine) {
		return 'stream'
	}

	return isBufferEngine(engine) ? 'graph' : 'element'
}

/** @public */
export class PlaybackController implements PlaybackBackend {
	readonly #graph: AudioGraph
	readonly #options: AudioPlayerOptions

	#current: Readonly<EngineState> = $state.raw(idle())
	#next: Readonly<EngineState> = $state.raw(idle())

	#volume = 100
	#playbackRate = 1
	#preservePitch = true
	#equalizer: EqualizerSettings | null = null
	/** The stream whose audio is being fetched, so that it is not fetched twice. */
	#replacing: EngineStateReady | null = null
	/** Position chosen before there was an engine, playback starts from it. */
	#pendingSeek: number | null = $state(null)

	playing = $state(false)
	duration = $state(0)

	readonly loading = $derived.by(() => {
		const current = this.#current

		if (current.status === 'loading') {
			return true
		}

		if (current.status === 'ready') {
			return current.engine.buffering
		}

		return false
	})
	/** Undefined until something has loaded. */
	readonly output: PlaybackOutput | undefined = $derived(
		this.#current.status === 'ready' ? getOutput(this.#current.engine) : undefined,
	)
	currentTime = $derived(
		this.#current.status === 'ready'
			? this.#current.engine.currentTime
			: (this.#pendingSeek ?? 0),
	)

	constructor(graph: AudioGraph, options: AudioPlayerOptions) {
		this.#graph = graph
		this.#options = options
	}

	/**
	 * Load and play a track into the current slot.
	 * Idempotent: calling with the same trackId while already loading or ready will play same track without reloading.
	 */
	async play(trackId: number, options: SwitchAndPlayOptions = {}): Promise<void> {
		this.playing = true
		if (options.fromBeginning) {
			this.#pendingSeek = null
		}

		const current = this.#current
		if (current.status === 'ready' && current.trackId === trackId) {
			if (options.fromBeginning || current.engine.ended) {
				this.seek(0)
			}

			this.#startEngine(current)

			return
		}

		if (current.status === 'loading' && current.trackId === trackId) {
			return
		}

		this.#teardownCurrent()

		const next = this.#next
		if (options.gapless && next.status === 'ready' && next.trackId === trackId) {
			this.#next = idle()
			this.#promoteToCurrent(next)
			return
		}

		this.#teardownAndIdleNext()

		const transition = createStateTransition(trackId)
		this.#current = transition.loading()
		// The length of the song before would be shown next to the position of this one.
		this.duration = 0

		const result = await this.#tryLoadingEngine(trackId, {
			reason: 'load',
			signal: this.#current.controller.signal,
		})

		if (result.status === 'aborted') {
			return
		}

		if (result.status === 'failed') {
			this.playing = false
			this.#current = transition.failed(result.reason)
			this.#options.onError(result.reason)
			return
		}

		this.#promoteToCurrent(transition.ready(result.engine, result.loadAudio))
	}

	/**
	 * Preload track for gapless pre-buffering. Idempotent: same track already
	 * in a non-idle state → no-op. Marks unavailable immediately if gapless is not
	 * possible, avoiding an unnecessary file load.
	 */
	async preloadNext(trackId: number): Promise<void> {
		const next = this.#next
		if (next.status !== 'idle' && next.trackId === trackId) {
			return
		}

		this.#teardownAndIdleNext()
		const current = this.#current

		// Never pre-schedule the currently-playing track as the gapless "next".
		// play() will reuse existing engine if same track is requested
		if (current.status === 'ready' && current.trackId === trackId) {
			return
		}

		const currentEngine = current.status === 'ready' ? current.engine : null

		if (!(isBufferEngine(currentEngine) && this.#options.isGaplessEnabled())) {
			this.#next = failed(trackId, 'gapless-unavailable')
			return
		}

		const transition = createStateTransition(trackId)
		this.#next = transition.loading()

		const result = await this.#tryLoadingEngine(trackId, {
			reason: 'preload',
			signal: this.#next.controller.signal,
			mustBeGapless: true,
			scheduleAt: () => currentEngine.endTime,
		})

		if (result.status === 'aborted') {
			return
		}

		if (result.status === 'failed') {
			this.#next = transition.failed('gapless-unavailable')
			return
		}

		this.#next = transition.ready(result.engine)
	}

	abortNext(): void {
		this.#teardownAndIdleNext()
	}

	pause(): void {
		this.playing = false
		if (this.#current.status === 'ready') {
			this.#current.engine.pause()
		}
	}

	seek(time: number): void {
		// Optimistically update currentTime so UI has no tear
		this.currentTime = time
		this.#teardownAndIdleNext()
		if (this.#current.status === 'ready') {
			this.#current.engine.seek(time)
		} else {
			this.#pendingSeek = time
		}
	}

	abort(): void {
		this.playing = false
		this.duration = 0
		this.#pendingSeek = null

		this.#teardownCurrent()
		this.#current = idle()

		this.#teardownAndIdleNext()
	}

	async #canUseBufferEngine(codec: string): Promise<boolean> {
		if (this.#options.isGaplessEnabled()) {
			const { supportsBufferEngine } = await importBufferEngine()

			return await supportsBufferEngine(codec)
		}

		return false
	}

	async #tryLoadingEngine(
		trackId: number,
		options: TryLoadEngineOptions,
	): Promise<EngineLoadResult> {
		const { scheduleAt, mustBeGapless, signal } = options

		try {
			const result = await this.#options.trackLoader(trackId, options.reason)
			signal.throwIfAborted()

			if (result.status !== 'loaded' && result.status !== 'youtube') {
				return { status: 'failed', reason: result.status }
			}

			if (result.status === 'youtube') {
				const engine = await createYouTubeAudioEngine(
					result.videoId,
					signal,
					result.duration,
				)
				signal.throwIfAborted()
				return { status: 'loaded', engine, loadAudio: result.loadAudio }
			}

			const engineOptions: AudioEngineOptions = {
				audioGraph: this.#graph,
				blob: result.file,
				signal,
				playbackRate: this.#playbackRate,
				preservePitch: this.#preservePitch,
				duration: result.duration,
				scheduleAt: scheduleAt?.(),
			}

			let engine: AudioEngine
			if (await this.#canUseBufferEngine(result.codec)) {
				const { createAudioBufferEngine } = await importBufferEngine()
				engine = await createAudioBufferEngine(engineOptions)
			} else if (mustBeGapless) {
				return { status: 'failed', reason: 'error' }
			} else {
				engine = await createHTMLAudioEngine(engineOptions)
			}

			signal.throwIfAborted()

			return { status: 'loaded', engine }
		} catch (error) {
			if (isAbortError(error)) {
				return { status: 'aborted' }
			}

			console.error('[engine error]:', error)

			return { status: 'failed', reason: 'error' }
		}
	}

	/** @param volume From 0 to 100. */
	setVolume(volume: number): void {
		this.#volume = volume
		this.#applyVolume(this.#current)
	}

	#applyVolume(state: Readonly<EngineState>): void {
		if (state.status === 'ready' && 'setVolume' in state.engine) {
			state.engine.setVolume(this.#volume)
		}
	}

	/** The audio graph has its own equalizer, this one is for engines that play outside of it. */
	setEqualizer(settings: EqualizerSettings | null): void {
		this.#equalizer = settings
		if (this.#current.status === 'ready') {
			this.#applyEqualizer(this.#current.engine)
		}
	}

	#applyEqualizer(engine: AudioEngine): void {
		if ('setEqualizer' in engine) {
			engine.setEqualizer(this.#equalizer)
		}
	}

	/** Goes on with the same song in the audio graph, where the equalizer always works. */
	async #replaceStream(stream: EngineStateReady): Promise<void> {
		const { engine: streamEngine, loadAudio, trackId } = stream
		if (this.#replacing === stream || !(streamEngine instanceof YouTubeAudioEngine)) {
			return
		}

		this.#replacing = stream
		const transition = createStateTransition(trackId)
		const { controller } = transition.loading()
		const cancel = () => controller.abort()
		stream.controller.signal.addEventListener('abort', cancel, { signal: controller.signal })
		try {
			invariant(loadAudio, 'A stream should know how to fetch its audio')
			const blob = await loadAudio()
			controller.signal.throwIfAborted()
			const engine = await createHTMLAudioEngine({
				audioGraph: this.#graph,
				blob,
				signal: controller.signal,
				playbackRate: this.#playbackRate,
				preservePitch: this.#preservePitch,
				duration: streamEngine.duration,
			})
			controller.signal.throwIfAborted()
			// It was turned off in the meantime, then the stream is as good.
			if (!this.#equalizer) {
				cancel()

				return
			}

			stream.controller.signal.removeEventListener('abort', cancel)
			engine.seek(streamEngine.position)
			this.#promoteToCurrent(transition.ready(engine))
			stream.controller.abort()
		} catch (error) {
			if (!stream.controller.signal.aborted) {
				cancel()
				console.warn('The equalizer cannot be applied to this stream', error)
				this.#options.onEqualizerUnavailable()
			}
		} finally {
			if (this.#replacing === stream) {
				this.#replacing = null
			}
		}
	}

	setPlaybackRate(rate: number, preservePitch: boolean): void {
		this.#playbackRate = rate
		this.#preservePitch = preservePitch
		this.#teardownAndIdleNext()
		if (this.#current.status === 'ready') {
			this.#current.engine.setPlaybackRate(rate, preservePitch)
		}
	}

	#promoteToCurrent(readyState: EngineStateReady): void {
		const { engine } = readyState
		engine.onEnded = () => this.#options.onTrackEnded()
		engine.onError = () => this.#handleEngineFailure(readyState)
		const startAt = this.#pendingSeek
		this.#pendingSeek = null
		this.#current = readyState
		this.duration = engine.duration
		if (startAt !== null) {
			engine.seek(startAt)
		}
		this.#applyVolume(readyState)
		if (engine instanceof YouTubeAudioEngine) {
			// Other engines are created with the rate, a frame always starts at the normal one.
			engine.setPlaybackRate(this.#playbackRate)
			engine.onEqualizerUnavailable = () => {
				if (this.#current === readyState) {
					void this.#replaceStream(readyState)
				}
			}
		}
		this.#applyEqualizer(engine)

		if (this.playing) {
			this.#startEngine(readyState)
		}
	}

	#startEngine(state: EngineStateReady): void {
		state.engine.play().catch((error: unknown) => {
			// Another song can have been started in the meantime, which goes on.
			if (this.#current === state) {
				console.error('[engine error]:', error)
				this.playing = false
				this.#options.onError('error')
			}
		})
	}

	/**
	 * An engine can report the same failure twice, or fail after it was replaced. It is of no
	 * use anymore, so playing the song again loads it anew and goes on where it broke off.
	 */
	#handleEngineFailure(state: EngineStateReady): void {
		if (this.#current !== state) {
			return
		}

		const position = state.engine.currentTime
		this.#teardown(state)
		this.playing = false
		this.#pendingSeek = position > 0 ? position : null
		this.#current = failed(state.trackId, 'error')
		this.#options.onError('error')
	}

	#teardown(transition: Readonly<EngineState>) {
		if (transition.status === 'loading' || transition.status === 'ready') {
			transition.controller.abort()
		}
	}

	#teardownCurrent() {
		this.#teardown(this.#current)
	}

	#teardownAndIdleNext() {
		if (this.#next.status === 'idle') {
			return
		}

		this.#teardown(this.#next)
		this.#next = idle()
	}
}
