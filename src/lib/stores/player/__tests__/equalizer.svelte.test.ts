import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EqualizerStore } from '#lib/stores/player/equalizer.svelte.ts'

const cleanups: (() => void)[] = []

const createStore = (): EqualizerStore => {
	let store!: EqualizerStore
	cleanups.push(
		$effect.root(() => {
			store = new EqualizerStore()
		}),
	)
	flushSync()

	return store
}

beforeEach(() => {
	localStorage.clear()
})

afterEach(() => {
	for (const cleanup of cleanups.splice(0)) {
		cleanup()
	}
	localStorage.clear()
})

describe('EqualizerStore', () => {
	it('changes a single band and leaves the preset', () => {
		const store = createStore()
		store.applyPreset('rock')
		store.setBand(3, 6)

		expect(store.bands[3]).toBe(6)
		expect(store.bands[0]).toBe(4)
		expect(store.selectedPreset).toBeNull()
	})

	it('does not change the preset itself', () => {
		const store = createStore()
		store.applyPreset('rock')
		store.setBand(0, 12)
		store.applyPreset('rock')

		expect(store.bands[0]).toBe(4)
	})

	it('limits the gain', () => {
		const store = createStore()
		store.setBand(0, 100)

		expect(store.bands[0]).toBe(12)
	})

	it('applies presets and resets them', () => {
		const store = createStore()
		store.applyPreset('trebleBoost')
		expect(store.bands).toEqual([0, 0, 0, 0, 0, 0, 2, 4, 5, 6])
		expect(store.selectedPreset).toBe('trebleBoost')

		store.reset()
		expect(store.bands).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
		expect(store.selectedPreset).toBe('flat')
	})

	it('has settings only while there is something to process', () => {
		const store = createStore()
		store.applyPreset('bassBoost')
		expect(store.settings).toBeNull()

		store.enabled = true
		expect(store.settings?.bands[0]).toMatchObject({ frequency: 32, gain: 6 })

		store.reset()
		expect(store.settings).toBeNull()
	})

	it('remembers custom bands after a restart', () => {
		const store = createStore()
		store.enabled = true
		store.setBand(2, 7)
		flushSync()
		store.setBand(5, -4)
		flushSync()

		const restarted = createStore()
		expect(restarted.enabled).toBe(true)
		expect(restarted.bands).toEqual([0, 0, 7, 0, 0, -4, 0, 0, 0, 0])
		expect(restarted.selectedPreset).toBeNull()
	})

	it.each([[[1, 2, 3]], [Array.from({ length: 10 }, () => 99)]])(
		'starts over when the stored bands are not usable',
		(bands) => {
			localStorage.setItem('snaeplayer-equalizer.bands', JSON.stringify(bands))

			expect(createStore().bands).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
		},
	)
})
