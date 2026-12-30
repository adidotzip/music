import { expect, it } from 'vitest'
import { BACKDROP_SETTINGS } from '../backdrop-settings.ts'

it('uses the specified look', () => {
	expect(BACKDROP_SETTINGS).toEqual({
		warpIntensity: 1,
		blurPasses: 8,
		animationSpeed: 1,
		transitionDuration: 1000,
		saturation: 1.5,
		tintIntensity: 0.15,
		dithering: 0.008,
		scale: 1,
	})
})
