import { createAbortError } from '#lib/helpers/utils/errors.ts'
import { throttle } from '#lib/helpers/utils/throttle.ts'
import type { AudioGraph } from './audio-graph.svelte.ts'
import {
	type AudioEngineImpl,
	type AudioEngineOptions,
	CURRENT_TIME_UPDATE_TIMEOUT_MS,
} from './engine.ts'

interface HTMLAudioEngineOptions {
	audioGraph: AudioGraph
	audio: HTMLAudioElement
	signal: AbortSignal
	preservePitch: boolean
	directSource: boolean
	playbackRate: number
}

export class HTMLAudioEngine implements AudioEngineImpl {
	readonly #audio: HTMLAudioElement
	readonly #graph: AudioGraph
	readonly #directSource: boolean

	readonly #signal: AbortSignal

	readonly duration: number

	readonly buffering = false

	get ended(): boolean {
		return this.#audio.ended
	}

	#gainNode: GainNode | null = null
	#sourceNode: MediaElementAudioSourceNode | null = null

	currentTime = $state(0)

	#playbackRate = 1
	#preservePitch = true

	onEnded: (() => void) | null = null
	onError: (() => void) | null = null

	constructor(options: HTMLAudioEngineOptions) {
		this.#graph = options.audioGraph
		this.#directSource = options.directSource
		this.#signal = options.signal
		this.#audio = options.audio
		this.#playbackRate = options.playbackRate
		this.#preservePitch = options.preservePitch
		this.duration = options.audio.duration
		this.#setupElement()
		if (!this.#directSource) {
			this.#setupGraphConnection()
		}

		this.#signal.addEventListener('abort', () => this.#dispose())
	}

	#setupElement():¶»§q«^