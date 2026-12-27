import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AudioGraph } from '#lib/audio/audio-graph.svelte.ts'
import { EqualizerStore } from '#lib/stores/player/equalizer.svelte.ts'

vi.mock('#lib/helpers/persist.svelte.ts', () => ({
	persist: vi.fn(),
}))

// Graph with an uninitialized AudioContext â€” the filter effect is a no-op.
const makeGraph = () => ({
	initialized: false,
	filters: Array.from({ length: 10 }, () => ({ gain: { value: 0 } })),
	context: { currentTime: 0 },
})

// Graph with an initialized AudioContext â€” the filter effect runs and calls setTargetAtTime.
const makeInitializedGraph = () => ({
	initialized: true,
	filters: Array.from({ length: 10 }, () => ({
		gain: { value: 0, setTargetAtTime: vi.fn() },
	})),
	context: { currentTime: 0 },
})

let store!: EqualizerStore
let cleanup: () => void

beforeEach(() => {
	cleanup = $effect.root(() => {
		store = new EqualizerStore(makeGraph() as unknown as AudioGraph)
	})
})

afterEach(() => {
	cleanup()
	vi.clearAllMocks()
})

describe('EqualizerStore', () => {
	describe('setBand', () => {
		it('updates the target band value', () => {
			store.setBand(3, 6)
			expect(store.bands[3]).toBe(6)
		})

		it('clears selectedPreset', () => {
			store.applyPreset('rock')
			store.setBand(0, 9)
			expect(store.selectedPreset).toBeNull()
		})
	})

	describe('applyPreset', () => {
		it('sets bands to the preset gains', () => {
			store.applyPreset('trebleBoos¶»§q«^