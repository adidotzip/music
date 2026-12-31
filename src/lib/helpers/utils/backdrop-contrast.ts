/** Relative luminance needs weights, a plain average underrates green and yellow covers. */
const RED_WEIGHT = 0.2126
const GREEN_WEIGHT = 0.7152
const BLUE_WEIGHT = 0.0722

/** Text covers all of the backdrop, so its brighter areas decide, but not a single highlight. */
const BRIGHTNESS_PERCENTILE = 0.85
/** The sRGB brightness of a backdrop on which light text has a contrast of at least 4.5:1. */
const MAX_READABLE_BRIGHTNESS = 0.3
/** Even a white cover keeps some of its color. */
const MAX_SCRIM_OPACITY = 0.72

const toLinear = (channel: number): number => {
	const value = channel / 255

	return value <= 0.040_45 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

const toSrgb = (value: number): number =>
	value <= 0.003_130_8 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055

/** @returns brightness of the brighter areas from 0 to 1, of RGBA pixels. */
export const getBackdropBrightness = (pixels: ArrayLike<number>): number => {
	const luminances: number[] = []
	for (let index = 0; index + 3 < pixels.length; index += 4) {
		luminances.push(
			RED_WEIGHT * toLinear(pixels[index] ?? 0) +
				GREEN_WEIGHT * toLinear(pixels[index + 1] ?? 0) +
				BLUE_WEIGHT * toLinear(pixels[index + 2] ?? 0),
		)
	}
	luminances.sort((a, b) => a - b)

	return toSrgb(luminances[Math.floor((luminances.length - 1) * BRIGHTNESS_PERCENTILE)] ?? 0)
}

/** How much a black layer has to darken a backdrop, none at all if it is dark already. */
export const getScrimOpacity = (brightness: number): number =>
	brightness <= MAX_READABLE_BRIGHTNESS
		? 0
		: Math.min(1 - MAX_READABLE_BRIGHTNESS / brightness, MAX_SCRIM_OPACITY)

const SCRIM_OPACITY_STEP = 0.05

/**
 * The scrim covers the window and fades to every new opacity at the full frame rate, so it does
 * not follow each small change. It is never lighter than needed, and barely darker.
 */
export const adjustScrimOpacity = (current: number, needed: number): number =>
	needed > current || needed < current - 2 * SCRIM_OPACITY_STEP
		? Math.ceil(needed / SCRIM_OPACITY_STEP) * SCRIM_OPACITY_STEP
		: current
