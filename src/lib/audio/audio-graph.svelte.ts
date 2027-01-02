import { EqualizerChain, type EqualizerSettings } from './equalizer-chain.ts'

/** Long enough for the next song to load, which should not have to wake up the device again. */
const IDLE_SUSPEND_DELAY_MS = 10_000

/**
 * Owns the AudioContext, the equalizer and the volume.
 * Multiple engines connect their GainNodes to `inputNode`.
 *
 *   engineA.gainNode ─┐
 *                      ├─→ equalizer → volume → destination
 *   engineB.gainNode ─┘
 */
export class AudioGraph {
	#context: AudioContext | null = $state(null)
	#equalizer: EqualizerChain | null = null
	#equalizerSettings: EqualizerSettings | null = null
	#volumeNode: GainNode | null = null
	/** What was asked for last. The state of a context follows only after a moment. */
	#requestedState: 'running' | 'suspended' = 'running'
	#idleTimer: ReturnType<typeof setTimeout> | undefined

	/**
	 * Lazily creates the AudioContext on first access.
	 * Must be called from a user-gesture handler on first use.
	 */
	get context(): AudioContext {
		return this.#ensureGraph()
	}

	get initialized(): boolean {
		return this.#context !== null
	}

	get inputNode(): GainNode {
		this.#ensureGraph()
		invariant(this.#equalizer, 'AudioGraph equalizer should be initialized')

		return this.#equalizer.input
	}

	#ensureGraph(): AudioContext {
		if (this.#context) {
			return this.#context
		}

		const ctx = new AudioContext()

		const equalizer = new EqualizerChain(ctx)
		equalizer.setSettings(this.#equalizerSettings)
		const volumeNode = ctx.createGain()
		equalizer.output.connect(volumeNode)
		volumeNode.connect(ctx.destination)

		this.#context = ctx
		this.#equalizer = equalizer
		this.#volumeNode = volumeNode

		return ctx
	}

	/** Applies right away, or as soon as the graph exists. Nothing bypasses the filters. */
	setEqualizer(settings: EqualizerSettings | null): void {
		this.#equalizerSettings = settings
		this.#equalizer?.setSettings(settings)
	}

	setVolume(normalized: number): void {
		if (this.#volumeNode && this.#context) {
			this.#volumeNode.gain.setTargetAtTime(normalized, this.#context.currentTime, 0.015)
		}
	}

	resume(): Promise<void> {
		clearTimeout(this.#idleTimer)
		// iOS has one more state, "interrupted", which it does not always leave on its own.
		if (
			!this.#context ||
			(this.#context.state === 'running' && this.#requestedState === 'running')
		) {
			return Promise.resolve()
		}

		this.#requestedState = 'running'

		return this.#context.resume()
	}

	/**
	 * A running context renders silence, which keeps the processor and the audio device awake.
	 * Engines call this once they no longer play, `resume` takes it back.
	 */
	suspendWhenIdle(): void {
		clearTimeout(this.#idleTimer)
		this.#idleTimer = setTimeout(() => {
			this.suspend().catch((error: unknown) => {
				console.warn('Could not suspend the audio context', error)
			})
		}, IDLE_SUSPEND_DELAY_MS)
	}

	suspend(): Promise<void> {
		if (
			!this.#context ||
			(this.#context.state !== 'running' && this.#requestedState === 'suspended')
		) {
			return Promise.resolve()
		}

		this.#requestedState = 'suspended'

		return this.#context.suspend()
	}

	dispose(): void {
		clearTimeout(this.#idleTimer)
		if (this.#context) {
			this.#context.close()
		}
		this.#context = null
		this.#equalizer = null
		this.#volumeNode = null
	}
}
