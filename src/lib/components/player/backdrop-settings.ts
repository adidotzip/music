import type { KawarpOptions } from '@kawarp/core'

/** Look of the moving backdrop of the player, in the units of the renderer. */
export const BACKDROP_SETTINGS = {
	warpIntensity: 1,
	blurPasses: 8,
	animationSpeed: 1,
	transitionDuration: 1000,
	saturation: 1.5,
	tintIntensity: 0.15,
	/** Kawarp's own controls show this in thousandths, as 8.0. */
	dithering: 0.008,
	scale: 1,
} as const satisfies KawarpOptions
