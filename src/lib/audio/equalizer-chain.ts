import { EQ_BANDS, EQ_FILTER_Q } from './eq-bands.ts'

export interface EqualizerBand {
	frequency: number
	q: number
	/** In decibels. */
	gain: number
}

/**
 * Everything a playback backend needs to know to sound the same as the others. It is sent to
 * the YouTube frame as well, whose copy of the chain is `src-tauri/src/youtube-equalizer.js`.
 */
export interface EqualizerSettings {
	/** Linear gain in front of the filters that makes room for what they amplify. */
	preamp: number
	bands: EqualizerBand[]
}

const RESPONSE_SAMPLE_RATE = 48_000
const RESPONSE_POINTS = 200
const RESPONSE_MIN_FREQUENCY = 20
const RESPONSE_MAX_FREQUENCY = 20_000

/** Gain of a peaking `BiquadFilterNode` at a frequency, with the formulas of the Web Audio API. */
const getPeakingGainDb = ({ frequency, q, gain }: EqualizerBand, at: number): number => {
	const amplitude = 10 ** (gain / 40)
	const center = (2 * Math.PI * frequency) / RESPONSE_SAMPLE_RATE
	const alpha = Math.sin(center) / (2 * q)
	const w = (2 * Math.PI * at) / RESPONSE_SAMPLE_RATE

	const getMagnitudeSquared = (b0: number, b1: number, b2: number): number => {
		const real = b0 + b1 * Math.cos(w) + b2 * Math.cos(2 * w)
		const imaginary = b1 * Math.sin(w) + b2 * Math.sin(2 * w)

		return real ** 2 + imaginary ** 2
	}
	const middle = -2 * Math.cos(center)
	const numerator = getMagnitudeSquared(1 + alpha * amplitude, middle, 1 - alpha * amplitude)
	const denominator = getMagnitudeSquared(1 + alpha / amplitude, middle, 1 - alpha / amplitude)

	return 10 * Math.log10(numerator / denominator)
}

/** Neighboring bands overlap, so together they can boost more than any one of them. */
const getPeakBoostDb = (bands: readonly EqualizerBand[]): number => {
	const ratio = RESPONSE_MAX_FREQUENCY / RESPONSE_MIN_FREQUENCY
	let peak = 0
	for (let index = 0; index < RESPONSE_POINTS; index += 1) {
		const frequency = RESPONSE_MIN_FREQUENCY * ratio ** (index / (RESPONSE_POINTS - 1))
		const total = bands.reduce((sum, band) => sum + getPeakingGainDb(band, frequency), 0)
		peak = Math.max(peak, total)
	}

	return peak
}

/** Returns nothing when the gains change nothing, so that no processing is needed. */
export const createEqualizerSettings = (gains: readonly number[]): EqualizerSettings | null => {
	if (gains.every((gain) => gain === 0)) {
		return null
	}

	const bands = EQ_BANDS.map(({ frequency }, index) => ({
		frequency,
		q: EQ_FILTER_Q,
		gain: gains[index] ?? 0,
	}))

	return { preamp: 10 ** (-getPeakBoostDb(bands) / 20), bands }
}

const SMOOTHING_SECONDS = 0.015
/** Several times the smoothing, after which nothing of the old path can be heard. */
const BYPASS_DELAY_MS = 150

/**
 *   input ─┬─→ dry ───────────────────────────────────┬─→ output
 *          └─→ preamp → filter[0] → … → filter[9] → wet ┘
 *
 * Only one of the paths is audible. The filters are created when they are first needed, and
 * are cut off from the input while they are not.
 */
export class EqualizerChain {
	readonly input: GainNode
	readonly output: GainNode

	readonly #context: AudioContext
	readonly #dry: GainNode
	#wet: { preamp: GainNode; filters: BiquadFilterNode[]; gain: GainNode } | undefined
	#isActive = false
	#bypassTimer: ReturnType<typeof setTimeout> | undefined

	constructor(context: AudioContext) {
		this.#context = context
		this.input = context.createGain()
		this.output = context.createGain()
		this.#dry = context.createGain()
		this.input.connect(this.#dry)
		this.#dry.connect(this.output)
	}

	setSettings(settings: EqualizerSettings | null): void {
		if (!settings) {
			this.#bypass()

			return
		}

		this.#wet ??= this.#createWetPath(settings.bands)
		const { preamp, filters, gain } = this.#wet
		this.#ramp(preamp.gain, settings.preamp)
		for (const [index, filter] of filters.entries()) {
			this.#ramp(filter.gain, settings.bands[index]?.gain ?? 0)
		}

		if (!this.#isActive) {
			this.#isActive = true
			clearTimeout(this.#bypassTimer)
			this.input.connect(preamp)
			this.#ramp(gain.gain, 1)
			this.#ramp(this.#dry.gain, 0)
		}
	}

	#bypass(): void {
		const wet = this.#wet
		if (!(this.#isActive && wet)) {
			return
		}

		this.#isActive = false
		this.#ramp(this.#dry.gain, 1)
		this.#ramp(wet.gain.gain, 0)
		this.#bypassTimer = setTimeout(() => this.input.disconnect(wet.preamp), BYPASS_DELAY_MS)
	}

	#createWetPath(bands: readonly EqualizerBand[]) {
		const preamp = this.#context.createGain()
		const filters = bands.map(({ frequency, q }) => {
			const filter = this.#context.createBiquadFilter()
			filter.type = 'peaking'
			filter.frequency.value = frequency
			filter.Q.value = q
			filter.gain.value = 0

			return filter
		})
		const gain = this.#context.createGain()
		gain.gain.value = 0

		let node: AudioNode = preamp
		for (const filter of filters) {
			node.connect(filter)
			node = filter
		}
		node.connect(gain)
		gain.connect(this.output)

		return { preamp, filters, gain }
	}

	#ramp(param: AudioParam, value: number): void {
		param.setTargetAtTime(value, this.#context.currentTime, SMOOTHING_SECONDS)
	}
}
