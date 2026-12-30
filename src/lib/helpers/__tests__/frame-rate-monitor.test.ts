import { describe, expect, it } from 'vitest'
import { createSlowRenderingDetector } from '../frame-rate-monitor.ts'

const run = (frames: number, getGap: (index: number) => number): boolean => {
	const isSlow = createSlowRenderingDetector()
	let timestamp = 0
	let result = false
	for (let index = 0; index < frames; index += 1) {
		timestamp += getGap(index)
		result ||= isSlow(timestamp)
	}

	return result
}

describe('createSlowRenderingDetector', () => {
	it('accepts displays with a normal refresh rate', () => {
		expect(run(1000, () => 1000 / 60)).toBe(false)
		expect(run(1000, () => 1000 / 30)).toBe(false)
	})

	it('reports a rate that stays low', () => {
		expect(run(90, () => 100)).toBe(false)
		expect(run(200, () => 100)).toBe(true)
	})

	it('ignores a short slowdown', () => {
		expect(run(1000, (index) => (index > 100 && index < 180 ? 60 : 16))).toBe(false)
	})

	it('ignores the time a page was hidden', () => {
		expect(run(1000, (index) => (index % 50 === 0 ? 60_000 : 16))).toBe(false)
	})
})
