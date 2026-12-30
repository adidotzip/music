import type { LayoutMode } from '#lib/components/ListDetailsLayout.svelte'

type Ramp = readonly [start: number, end: number]

interface BlurMask {
	/** Where the layer starts to appear and where it covers everything, as a fraction. */
	across?: Ramp
	down?: Ramp
	/** Where the layer starts to disappear again and where it is gone. */
	leave?: Ramp
}

interface BlurLayer {
	/** Width of the shrunken picture. The smaller it is, the stronger the blur. */
	width: number
	masks: Partial<Record<LayoutMode, BlurMask>>
}

/**
 * Each layer starts later than the weaker one below it, so the blur grows toward the lyrics
 * instead of starting at a line. The strong ones also let go before the top and the bottom.
 */
export const BLUR_LAYERS: readonly BlurLayer[] = [
	{
		width: 24,
		masks: {
			both: { across: [0, 0.45] },
			details: { down: [0, 0.25] },
			list: { down: [0.3, 1] },
		},
	},
	{
		width: 12,
		masks: {
			both: { across: [0.12, 0.6], down: [-0.1, 0.25], leave: [0.8, 1.1] },
			details: { down: [0, 0.4], leave: [0.8, 1.1] },
		},
	},
	{
		width: 6,
		masks: {
			both: { across: [0.25, 0.85], down: [0, 0.35], leave: [0.7, 1] },
			details: { down: [0.05, 0.5], leave: [0.7, 1] },
		},
	},
]
/** Doubling the size step by step is smooth, a single step would leave visible squares. */
const STRETCH_WIDTHS = [12, 24, 48, 96] as const
const ASPECT_RATIO = 2
/** Without noise, rounding the faint parts of a layer would leave visible stripes. */
const MASK_NOISE = 4 / 255

/** Has no slope at its ends, where a linear ramp would leave a visible edge. */
const ease = (position: number, [start, end]: Ramp): number => {
	const value = Math.min(1, Math.max(0, (position - start) / (end - start)))

	return value * value * (3 - 2 * value)
}

/** @returns opacity of a layer from 0 to 1, at a position given as fractions. */
export const getMaskOpacity = (mask: BlurMask, x: number, y: number): number =>
	(mask.across ? ease(x, mask.across) : 1) *
	(mask.down ? ease(y, mask.down) : 1) *
	(mask.leave ? 1 - ease(y, mask.leave) : 1)

export const createCanvas = (width: number, height: number): HTMLCanvasElement => {
	const element = document.createElement('canvas')
	element.width = width
	element.height = height

	return element
}

/** Replaces the content of a canvas, also where the picture is transparent. */
export const replaceWith = (target: HTMLCanvasElement, source: HTMLCanvasElement): void => {
	const context = target.getContext('2d')
	if (context) {
		context.globalCompositeOperation = 'copy'
		context.drawImage(source, 0, 0, target.width, target.height)
		context.globalCompositeOperation = 'source-over'
	}
}

const createMaskCanvas = (mask: BlurMask, width: number, height: number): HTMLCanvasElement => {
	const canvas = createCanvas(width, height)
	const context = canvas.getContext('2d')
	if (!context) {
		return canvas
	}

	const image = context.createImageData(width, height)
	for (let index = 0; index < width * height; index += 1) {
		const x = ((index % width) + 0.5) / width
		const y = (Math.floor(index / width) + 0.5) / height
		const opacity = getMaskOpacity(mask, x, y)
		const isPartial = opacity > 0 && opacity < 1
		const noise = isPartial ? (Math.random() - 0.5) * MASK_NOISE : 0
		image.data[index * 4 + 3] = Math.round((opacity + noise) * 255)
	}
	context.putImageData(image, 0, 0)

	return canvas
}

export interface ProgressiveBlur {
	/** Blurs the picture on the canvas more and more toward the lyrics. */
	apply: (canvas: HTMLCanvasElement, layoutMode: LayoutMode) => void
	/** A tiny version of the last picture, before most of the blur. */
	thumbnail: HTMLCanvasElement
}

/**
 * Shrinking the picture and stretching it again blurs it for almost nothing. The masks are a
 * part of the picture: as elements with a `backdrop-filter` and a mask, every layer would have
 * to be blurred anew at the full size of the window whenever the picture moves.
 */
export const createProgressiveBlur = (width: number, height: number): ProgressiveBlur => {
	const layers = BLUR_LAYERS.map(({ width: smallWidth, masks }) => ({
		small: createCanvas(smallWidth, smallWidth / ASPECT_RATIO),
		steps: STRETCH_WIDTHS.filter((stepWidth) => stepWidth > smallWidth),
		masks,
		maskCanvases: new Map<LayoutMode, HTMLCanvasElement>(),
	}))
	const steps = new Map(
		STRETCH_WIDTHS.map((stepWidth) => [
			stepWidth,
			createCanvas(stepWidth, stepWidth / ASPECT_RATIO),
		]),
	)
	const stretched = createCanvas(width, height)
	const [weakest] = layers
	invariant(weakest)

	return {
		thumbnail: weakest.small,
		apply: (canvas, layoutMode) => {
			let previous = canvas
			for (const { small } of layers) {
				replaceWith(small, previous)
				previous = small
			}

			const context = canvas.getContext('2d')
			const stretchedContext = stretched.getContext('2d')
			for (const layer of layers) {
				const mask = layer.masks[layoutMode]
				if (!(mask && context && stretchedContext)) {
					continue
				}

				let picture = layer.small
				for (const stepWidth of layer.steps) {
					const step = steps.get(stepWidth)
					if (step) {
						replaceWith(step, picture)
						picture = step
					}
				}
				replaceWith(stretched, picture)

				let maskCanvas = layer.maskCanvases.get(layoutMode)
				if (!maskCanvas) {
					maskCanvas = createMaskCanvas(mask, width, height)
					layer.maskCanvases.set(layoutMode, maskCanvas)
				}
				stretchedContext.globalCompositeOperation = 'destination-in'
				stretchedContext.drawImage(maskCanvas, 0, 0)
				context.drawImage(stretched, 0, 0)
			}
		},
	}
}
