import { EqualizerChain, type EqualizerSettings } from './equalizer-chain.ts'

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
		// iOS has one more state, "interrupted", which it does not always leave on its own.
		if (!this.#context || this.#context.state === 'running') {
			return Promise.resolve()
		}

		return this.#context.resume()
	}

	suspend(): Promise<void> {
		if (this.#context?.state !== 'running') {
			return Promise.resolve()
		}

		return this.#context.suspend()
	}

	dispose(): void {
		if (this.#context) {
			this.#context.close()
		}
		this.#context = null
		this.#equalizer = null
		this.#volumeNode = null
	}
}
