import { describe, expect, it } from 'vitest'
import { adjustScrimOpacity, getBackdropBrightness, getScrimOpacity } from '../backdrop-contrast.ts'

type Rgb = [r: number, g: number, b: number]

const fill = (count: number, [r, g, b]: Rgb): number[] =>
	Array.from({ length: count }, () => [r, g, b, 255]).flat()

const getLuminance = (color: Rgb): number => {
	const [r, g, b] = color.map((channel) => {
		const value = channel / 255

		return value <= 0.040_45 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
	}) as Rgb

	return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

describe('getScrimOpacity', () => {
	it('leaves dark covers untouched', () => {
		expect(getScrimOpacity(getBackdropBrightness(fill(64, [20, 24, 40])))).toBe(0)
	})

	it('darkens brighter covers more', () => {
		const opacities = [80, 128, 192, 255].map((value) =>
			getScrimOpacity(getBackdropBrightness(fill(64, [value, value, value]))),
		)

		expect(opacities).toEqual([...opacities].sort((a, b) => a - b))
		expect(opacities.at(-1)).toBeLessThan(0.75)
	})

	it.each<[string, Rgb]>([
		['white', [255, 255, 255]],
		['yellow', [255, 230, 0]],
		['light blue', [150, 210, 255]],
		['gray', [128, 128, 128]],
	])('keeps light text readable on %s', (_name, color) => {
		const opacity = getScrimOpacity(getBackdropBrightness(fill(64, color)))
		const darkened = color.map((channel) => channel * (1 - opacity)) as Rgb
		const contrast = (getLuminance([230, 225, 229]) + 0.05) / (getLuminance(darkened) + 0.05)

		expect(contrast).toBeGreaterThan(4.5)
	})

	it('is not decided by a single highlight', () => {
		const pixels = [...fill(62, [10, 10, 10]), ...fill(2, [255, 255, 255])]

		expect(getScrimOpacity(getBackdropBrightness(pixels))).toBe(0)
	})

	it('accepts missing pixels', () => {
		expect(getScrimOpacity(getBackdropBrightness([]))).toBe(0)
	})
})

describe('adjustScrimOpacity', () => {
	it('is always dark enough and ignores small changes', () => {
		let current = 0
		let changes = 0
		for (let index = 0; index < 200; index += 1) {
			const needed = 0.4 + Math.sin(index / 10) * 0.03
			const next = adjustScrimOpacity(current, needed)
			changes += next === current ? 0 : 1
			current = next
			expect(current).toBeGreaterThanOrEqual(needed)
		}

		expect(changes).toBeLessThanOrEqual(2)
	})

	it('follows a different cover', () => {
		expect(adjustScrimOpacity(0.5, 0)).toBe(0)
		expect(adjustScrimOpacity(0, 0.41)).toBeCloseTo(0.45)
	})
})
