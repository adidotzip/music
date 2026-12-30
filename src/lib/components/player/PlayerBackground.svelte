<script lang="ts">
	import type { Kawarp } from '@kawarp/core'
	import { onMount } from 'svelte'
	import type { LayoutMode } from '#lib/components/ListDetailsLayout.svelte'
	import { createSlowRenderingDetector } from '#lib/helpers/frame-rate-monitor.ts'
	import { getBackdropBrightness, getScrimOpacity } from '#lib/helpers/utils/backdrop-contrast.ts'

	interface Props {
		/** The backdrop is blurred and darkened toward the side with the lyrics and the queue. */
		layoutMode: LayoutMode
		class?: ClassValue
	}

	const { layoutMode, class: className }: Props = $props()

	const player = usePlayer()
	const mainStore = useMainStore()

	/** The picture moves slowly, more frames only cost power. */
	const FRAME_INTERVAL_MS = 1000 / 30
	/** Displays never hit the interval exactly, without it 60 Hz would drop to 20 frames. */
	const FRAME_INTERVAL_TOLERANCE_MS = 4
	const MAX_ANIMATION_STEP_MS = 100
	const TRANSITION_DURATION_MS = 1000
	const BRIGHTNESS_INTERVAL_MS = 1500
	/** While a new cover fades in, the scrim has to follow quickly. */
	const TRANSITION_BRIGHTNESS_INTERVAL_MS = 200
	const BRIGHTNESS_SAMPLE_SIZE = 8
	/** Used when the brightness of the cover cannot be read. */
	const FALLBACK_SCRIM_OPACITY = 0.55

	const isStill = $derived(mainStore.isReducedMotion || mainStore.isReducedEffects)

	interface BlurLayer {
		/** Shrinking the picture and stretching it again blurs it for almost nothing. */
		small: HTMLCanvasElement
		/** Holds the stretched picture. A single step of stretching leaves visible squares. */
		stretched: HTMLCanvasElement
		/** Where the layer starts to appear and where it covers everything, as a fraction. */
		fade: Record<LayoutMode, [start: number, end: number]>
	}

	let canvas: HTMLCanvasElement

	let renderer = $state.raw<Kawarp | undefined>()
	let isUnsupported = $state(false)
	let failedSource = $state<string | undefined>()
	let measuredScrimOpacity = $state(0)
	let animatedUntil = $state(0)

	const isFallback = $derived(
		isUnsupported || (failedSource !== undefined && failedSource === player.artworkSrc),
	)
	const scrimOpacity = $derived(isFallback ? FALLBACK_SCRIM_OPACITY : measuredScrimOpacity)

	let sampleContext: CanvasRenderingContext2D | null = null

	const createCanvas = (width: number, height: number): HTMLCanvasElement => {
		const element = document.createElement('canvas')
		element.width = width
		element.height = height

		return element
	}

	const sourceCanvas = createCanvas(300, 150)
	/** Every layer fades in slowly and starts later than the one below, so no edge is visible. */
	const blurLayers: [BlurLayer, BlurLayer] = [
		{
			small: createCanvas(32, 16),
			stretched: createCanvas(128, 64),
			fade: { both: [0.05, 0.4], details: [0, 0.25], list: [0.3, 1] },
		},
		{
			small: createCanvas(12, 6),
			stretched: createCanvas(96, 48),
			fade: { both: [0.25, 0.7], details: [0.05, 0.5], list: [1, 1.5] },
		},
	]

	const copy = (source: HTMLCanvasElement, target: HTMLCanvasElement) => {
		target.getContext('2d')?.drawImage(source, 0, 0, target.width, target.height)
	}

	/** The masks are a part of the picture, as CSS masks they would cost a layer each. */
	const fadeIn = ({ stretched, fade }: BlurLayer) => {
		const context = stretched.getContext('2d')
		if (!context) {
			return
		}

		const { width, height } = stretched
		const [start, end] = fade[layoutMode]
		const gradient =
			layoutMode === 'both'
				? context.createLinearGradient(start * width, 0, end * width, 0)
				: context.createLinearGradient(0, start * height, 0, end * height)
		gradient.addColorStop(0, 'transparent')
		gradient.addColorStop(1, 'black')
		context.globalCompositeOperation = 'destination-in'
		context.fillStyle = gradient
		context.fillRect(0, 0, width, height)
		context.globalCompositeOperation = 'source-over'
	}

	let animationSeconds = 0

	const draw = (current: Kawarp, elapsedMs = 0) => {
		// The time that passes while the picture stands still must not make it jump.
		animationSeconds += Math.min(elapsedMs, MAX_ANIMATION_STEP_MS) / 1000
		current.renderFrame(animationSeconds)
		copy(sourceCanvas, canvas)

		// Reading from WebGL is the expensive part, so the layers start from the copy.
		let previous = canvas
		for (const layer of blurLayers) {
			const { small, stretched } = layer
			copy(previous, small)
			stretched.getContext('2d')?.clearRect(0, 0, stretched.width, stretched.height)
			copy(small, stretched)
			fadeIn(layer)
			copy(stretched, canvas)
			previous = small
		}
	}

	const measureBrightness = () => {
		if (!sampleContext) {
			sampleContext = createCanvas(BRIGHTNESS_SAMPLE_SIZE, BRIGHTNESS_SAMPLE_SIZE).getContext(
				'2d',
				{ willReadFrequently: true },
			)
		}
		if (!sampleContext) {
			return
		}

		const size = BRIGHTNESS_SAMPLE_SIZE
		sampleContext.drawImage(blurLayers[0].small, 0, 0, size, size)
		const { data } = sampleContext.getImageData(0, 0, size, size)
		measuredScrimOpacity = getScrimOpacity(getBackdropBrightness(data))
	}

	onMount(() => {
		let disposed = false
		let instance: Kawarp | undefined

		void (async () => {
			const { Kawarp: Renderer } = await import('@kawarp/core')
			if (disposed) {
				return
			}

			instance = new Renderer(sourceCanvas, {
				warpIntensity: 1.0,
				blurPasses: 4,
				animationSpeed: 1.0,
				transitionDuration: TRANSITION_DURATION_MS,
				saturation: 1.5,
				tintIntensity: 0.15,
				dithering: 0.008,
				scale: 1.0,
			})
			renderer = instance
		})().catch((error: unknown) => {
			console.warn('Kawarp background could not be initialized:', error)
			isUnsupported = true
		})

		return () => {
			disposed = true
			instance?.dispose()
			renderer = undefined
		}
	})

	$effect(() => {
		const source = player.artworkSrc
		const current = renderer
		if (!(current && source)) {
			return
		}

		let isStale = false
		void untrack(async () => {
			try {
				await current.loadImage(source)
				if (!isStale) {
					failedSource = undefined
					animatedUntil = performance.now() + TRANSITION_DURATION_MS
				}
			} catch (error) {
				console.warn('Kawarp artwork could not be loaded:', error)
				if (!isStale) {
					failedSource = source
				}
			}
		})

		return () => {
			isStale = true
		}
	})

	$effect(() => {
		const current = renderer
		// A change of the cover fades even while paused.
		const until = animatedUntil
		const isMoving = player.playing && !isStill
		// Fades differ between layouts, which can change while nothing moves.
		void layoutMode
		if (!current || until === 0) {
			return
		}

		if (isStill) {
			current.transitionDuration = 0
			draw(current)
			measureBrightness()

			return
		}
		current.transitionDuration = TRANSITION_DURATION_MS

		const isSlow = createSlowRenderingDetector()
		let lastFrame = 0
		let lastMeasurement = 0
		let request = requestAnimationFrame(function onFrame(timestamp) {
			if (mainStore.visualEffects === 'auto' && isSlow(timestamp)) {
				mainStore.reportSlowRendering()

				return
			}

			const isDone = !isMoving && performance.now() > until
			if (isDone || timestamp - lastFrame >= FRAME_INTERVAL_MS - FRAME_INTERVAL_TOLERANCE_MS) {
				draw(current, timestamp - lastFrame)
				lastFrame = timestamp
			}
			const measurementInterval =
				timestamp < until ? TRANSITION_BRIGHTNESS_INTERVAL_MS : BRIGHTNESS_INTERVAL_MS
			if (isDone || timestamp - lastMeasurement >= measurementInterval) {
				lastMeasurement = timestamp
				measureBrightness()
			}
			if (!isDone) {
				request = requestAnimationFrame(onFrame)
			}
		})

		return () => cancelAnimationFrame(request)
	})
</script>

<div
	class={['background pointer-events-none absolute inset-0 overflow-hidden', className]}
	data-layout={layoutMode}
	aria-hidden="true"
>
	{#if isFallback && player.artworkSrc}
		<img src={player.artworkSrc} alt="" class="fallback absolute size-full object-cover">
	{/if}
	<canvas
		bind:this={canvas}
		width="300"
		height="150"
		class={['absolute size-full', isFallback && 'invisible']}
	></canvas>
	<div class="scrim absolute inset-0" style:opacity={scrimOpacity}></div>
</div>

<style lang="postcss">
	@reference '../../../app.css';

	/* Lighter over the artwork and the controls than over the lyrics. */
	.scrim {
		--scrim-start: --alpha(var(--color-scrim) / 60%);
		background: linear-gradient(to right, var(--scrim-start), var(--color-scrim) 45%);
		transition: opacity 600ms linear;
	}

	.background[data-layout='details'] .scrim {
		--scrim-start: --alpha(var(--color-scrim) / 80%);
		background: linear-gradient(to bottom, var(--scrim-start), var(--color-scrim) 25%);
	}

	.background[data-layout='list'] .scrim {
		background: linear-gradient(to bottom, var(--scrim-start), --alpha(var(--color-scrim) / 85%));
	}

	/* A still picture is blurred once, unlike a filter on top of something that moves. */
	.fallback {
		scale: 1.2;
		filter: blur(--spacing(12)) saturate(1.3);
	}
</style>
