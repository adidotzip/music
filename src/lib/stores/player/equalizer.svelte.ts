import { EQ_BANDS, EQ_MAX_GAIN, EQ_MIN_GAIN } from '#lib/audio/eq-bands.ts'
import { createEqualizerSettings, type EqualizerSettings } from '#lib/audio/equalizer-chain.ts'
import { persist } from '#lib/helpers/persist.svelte.ts'
import { clamp } from '#lib/helpers/utils/clamp.ts'

export type BuiltinEqPresetKey =
	| 'flat'
	| 'bassBoost'
	| 'trebleBoost'
	| 'rock'
	| 'pop'
	| 'jazz'
	| 'classical'
	| 'electronic'
	| 'acoustic'

const EQ_PRESET_GAINS: Record<BuiltinEqPresetKey, readonly number[]> = {
	flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
	bassBoost: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
	trebleBoost: [0, 0, 0, 0, 0, 0, 2, 4, 5, 6],
	rock: [4, 3, 1, 0, -1, 0, 1, 3, 4, 4],
	pop: [-2, -1, 0, 2, 4, 4, 2, 0, -1, -2],
	jazz: [3, 2, 0, 0, 1, 2, 2, 1, 2, 3],
	classical: [0, 0, 0, 1, 2, 2, 1, 2, 3, 4],
	electronic: [5, 4, 2, 0, 1, 2, 1, 3, 4, 4],
	acoustic: [2, 1, 0, 1, 2, 2, 1, 2, 2, 1],
}

const isValidGain = (gain: unknown): boolean =>
	typeof gain === 'number' && gain >= EQ_MIN_GAIN && gain <= EQ_MAX_GAIN

/** Holds what the listener chose. The player hands `settings` to whatever makes the sound. */
export class EqualizerStore {
	enabled: boolean = $state(false)
	/** Replaced as a whole, because changes within it would not be persisted. */
	bands: readonly number[] = $state.raw(EQ_PRESET_GAINS.flat)
	selectedPreset: BuiltinEqPresetKey | null = $state('flat')

	/** Nothing while the equalizer is off or flat, playback skips it entirely then. */
	readonly settings: EqualizerSettings | null = $derived(
		this.enabled ? createEqualizerSettings(this.bands) : null,
	)

	constructor() {
		persist('equalizer', this, ['enabled', 'bands', 'selectedPreset'])

		if (this.bands.length !== EQ_BANDS.length || !this.bands.every(isValidGain)) {
			this.reset()
		}

		// Custom bands have no preset, which reads the same as one that was never stored.
		const preset = this.selectedPreset && EQ_PRESET_GAINS[this.selectedPreset]
		if (!preset?.every((gain, index) => gain === this.bands[index])) {
			this.selectedPreset = null
		}
	}

	setBand(index: number, gain: number): void {
		this.bands = this.bands.with(index, clamp(gain, EQ_MIN_GAIN, EQ_MAX_GAIN))
		this.selectedPreset = null
	}

	applyPreset(name: BuiltinEqPresetKey): void {
		this.bands = EQ_PRESET_GAINS[name]
		this.selectedPreset = name
	}

	reset(): void {
		this.applyPreset('flat')
	}
}
