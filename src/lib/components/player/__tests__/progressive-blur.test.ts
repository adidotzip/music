import { describe, expect, it } from 'vitest'
import type { LayoutMode } from '#lib/components/ListDetailsLayout.svelte'
import { BLUR_LAYERS, getMaskOpacity } from '../progressive-blur.ts'

const STEPS = 200
const positions = Array.from({ length: STEPS + 1 }, (_, index) => index / STEPS)

const getOpacities = (layoutMode: LayoutMode, x: number, y: number) =>
	BLUR_LAYERS.map(({ masks }) => {
		const mask = masks[layoutMode]

		return mask ? getMaskOpacity(mask, x, y) : 0
	})

const getLargestStep = (values: number[]) =>
	Math.max(...values.slice(1).map((value, index) => Math.abs(value - (values[index] ?? 0))))

describe('progressive blur', () => {
	it('grows from the controls toward the lyrics', () => {
		const total = positions.map((x) =>
			getOpacities('both', x, 0.5).reduce((sum, value) => sum + value, 0),
		)

		expect(total[0]).toBe(0)
		expect(total.at(-1)).toBeCloseTo(BLUR_LAYERS.length)
		expect(total).toEqual(total.toSorted((a, b) => a - b))
	})

	it.each<LayoutMode>(['both', 'details', 'list'])('has no edge in the layout "%s"', (layout) => {
		for (const [index] of BLUR_LAYERS.entries()) {
			const across = positions.map((x) => getOpacities(layout, x, 0.5)[index] ?? 0)
			const down = positions.map((y) => getOpacities(layout, 1, y)[index] ?? 0)

			expect(getLargestStep(across)).toBeLessThan(0.05)
			expect(getLargestStep(down)).toBeLessThan(0.05)
		}
	})

	it.each<LayoutMode>(['both', 'details'])('lets go before the bottom in "%s"', (layout) => {
		expect(getOpacities(layout, 1, 1).at(-1)).toBe(0)
		expect(getOpacities(layout, 1, 0.6).at(-1)).toBe(1)
	})
})
