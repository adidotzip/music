import type { Kawarp } from '@kawarp/core'
import { BACKDROP_SETTINGS } from './backdrop-settings.ts'
import { createCanvas, createProgressiveBlur, type ProgressiveBlur } from './progressive-blur.ts'

/** The picture is so blurred that it can be stretched to any window. */
export const PICTURE_WIDTH = 300
export const PICTURE_HEIGHT = 150

export interface BackdropRenderer {
	kawarp: Kawarp
	/** What the renderer draws on. */
	canvas: HTMLCanvasElement
	blur: ProgressiveBlur
}

let shared: Promise<BackdropRenderer> | undefined

const createBackdropRenderer = async (): Promise<BackdropRenderer> => {
	const { Kawarp: Renderer } = await import('@kawarp/core')
	const canvas = createCanvas(PICTURE_WIDTH, PICTURE_HEIGHT)
	// Happens when the graphics driver restarts, for example. The next player gets a new one.
	canvas.addEventListener('webglcontextlost', () => {
		shared = undefined
	})

	return {
		kawarp: new Renderer(canvas, BACKDROP_SETTINGS),
		canvas,
		blur: createProgressiveBlur(PICTURE_WIDTH, PICTURE_HEIGHT),
	}
}

/**
 * Lives as long as the app. Another one for every time the player opens would compile its
 * shaders while the player is being animated, and browsers are slow to free the old ones.
 */
export const getBackdropRenderer = (): Promise<BackdropRenderer> => {
	shared ??= createBackdropRenderer().catch((error: unknown) => {
		shared = undefined
		throw error
	})

	return shared
}
