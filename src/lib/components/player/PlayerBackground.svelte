<script lang="ts">
	import { onMount } from 'svelte'
	import { fade } from 'svelte/transition'
	import type { LayoutMode } from '#lib/components/ListDetailsLayout.svelte'
	import { createSlowRenderingDetector } from '#lib/helpers/frame-rate-monitor.ts'
	import { getBackdropBrightness, getScrimOpacity } from '#lib/helpers/utils/backdrop-contrast.ts'
	import { isWebGlSlow } from '#lib/platform/device.ts'
	import { loadBackdropCover } from './backdrop-cover.ts'
	import {
		type BackdropRenderer,
		getBackdropRenderer,
		PICTURE_HEIGHT,
		PICTURE_WIDTH,
	} from './backdrop-renderer.ts'
	import { BACKDROP_SETTINGS } from './backdrop-settings.ts'
	import { createCanvas, replaceWith } from './progressive-blur.ts'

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
	const TRANSITION_DURATION_MS = BACKDROP_SETTINGS.transitionDuration
	const BRIGHTNESS_INTERVAL_MS = 1500
	/** While a new cover fades in, the scrim has to follow quickly. */
	const TRANSITION_BRIGHTNESS_INTERVAL_MS = 200
	const BRIGHTNESS_SAMPLE_SIZE = 8
	/** Used when the brightness of the cover cannot be read. */
	const FALLBACK_SCRIM_OPACITY = 0.55

	const isStill = $derived(mainStore.isReducedMotion || mainStore.isReducedEffects)
	const fadeDuration = $derived(isStill ? 0 : TRANSITION_DURATION_MS)

	let canvas: HTMLCanvasElement

	let renderer = $state.raw<BackdropRenderer | undefined>()
	let isUnsupported = $state(false)
	let failedSource = $state<string | undefined>()
	/** The canvas shows the cover of the playing song, or still that of the one before. */
	let hasPicture = $state(false)
	let measuredScrimOpacity = $state(0)
	let animatedUntil = $state(0)

	const isFallback = $derived(
		player.artworkSrc !== undefined && (isUnsupported || failedSource === player.artworkSrc),
	)
	const scrimOpacity = $derived.by(() => {
		if (isFallback) {
			return FALLBACK_SCRIM_OPACITY
		}

		return hasPicture ? measuredScrimOpacity : 0
	})

	let sampleContext: CanvasRenderingContext2D | null = null

	/**
	 * The renderer fades between two covers only. When a song is skipped during a fade, the
	 * picture of that moment is kept here and fades out on top, otherwise it would jump.
	 */
	const interrupted = createCanvas(PICTURE_WIDTH, PICTURE_HEIGHT)
	let interruptedUntil = 0

	const getInterruptedOpacity = (): number => {
		const remaining = (interruptedUntil - performance.now()) / TRANSITION_DURATION_MS

		return Math.min(1, Math.max(0, remaining))
	}

	let animationSeconds = 0

	const keepInterruptedFade = ({ kawarp, canvas: source }: BackdropRenderer) => {
		const context = interrupted.getContext('2d')
		if (!context) {
			return
		}

		// Drawing buffers of WebGL are only readable right after they were drawn.
		kawarp.renderFrame(animationSeconds)
		context.globalAlpha = 1 - getInterruptedOpacity()
		context.drawImage(source, 0, 0)
		interruptedUntil = performance.now() + TRANSITION_DURATION_MS
	}

	const draw = ({ kawarp, canvas: source, blur }: BackdropRenderer, elapsedMs = 0) => {
		// The time that passes while the picture stands still must not make it jump.
		const step = Math.min(elapsedMs, MAX_ANIMATION_STEP_MS) / 1000
		// The renderer applies its speed only to a clock of its own.
		animationSeconds += step * kawarp.animationSpeed
		kawarp.renderFrame(animationSeconds)
		replaceWith(canvas, source)

		const interruptedOpacity = getInterruptedOpacity()
		const context = canvas.getContext('2d')
		if (context && interruptedOpacity > 0) {
			context.globalAlpha = interruptedOpacity
			context.drawImage(interrupted, 0, 0)
			context.globalAlpha = 1
		}

		blur.apply(canvas, layoutMode)
	}

	const measureBrightness = ({ blur }: BackdropRenderer) => {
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
		sampleContext.drawImage(blur.thumbnail, 0, 0, size, size)
		const { data } = sampleContext.getImageData(0, 0, size, size)
		measuredScrimOpacity = getScrimOpacity(getBackdropBrightness(data))
	}

	onMount(() => {
		let disposed = false
		let sourceCanvas: HTMLCanvasElement | undefined

		const handleContextLost = () => {
			if (!disposed) {
				isUnsupported = true
				hasPicture = false
				renderer = undefined
			}
		}

		void (async () => {
			if (mainStore.visualEffects === 'auto' && !mainStore.isReducedEffects && isWebGlSlow()) {
				mainStore.reportSlowRendering()
			}
			const instance = await getBackdropRenderer()
			if (disposed) {
				return
			}

			sourceCanvas = instance.canvas
			sourceCanvas.addEventListener('webglcontextlost', handleContextLost)
			renderer = instance
		})().catch((error: unknown) => {
			console.warn('Kawarp background could not be initialized:', error)
			isUnsupported = true
		})

		return () => {
			disposed = true
			sourceCanvas?.removeEventListener('webglcontextlost', handleContextLost)
			renderer = undefined
		}
	})

	const showCover = async (current: BackdropRenderer, source: string, signal: AbortSignal) => {
		try {
			const cover = await loadBackdropCover(source, signal)
			const isFading = hasPicture && !isStill
			if (isFading && performance.now() < animatedUntil) {
				keepInterruptedFade(current)
			}
			// Without a picture the canvas itself fades in, not from an outdated cover.
			current.kawarp.transitionDuration = isFading ? TRANSITION_DURATION_MS : 0
			current.kawarp.loadImageElement(cover)
			if (cover instanceof ImageBitmap) {
				cover.close()
			}
			failedSource = undefined
			hasPicture = true
			animatedUntil = performance.now() + TRANSITION_DURATION_MS
		} catch (error) {
			if (!signal.aborted) {
				console.warn('Backdrop artwork could not be loaded:', error)
				failedSource = source
				hasPicture = false
			}
		}
	}

	$effect(() => {
		const source = player.artworkSrc
		const current = renderer
		if (!source) {
			if (player.activeTrack && player.isArtworkCurrent) {
				hasPicture = false
			}

			return
		}
		if (!current) {
			return
		}

		const controller = new AbortController()
		untrack(() => void showCover(current, source, controller.signal))

		return () => controller.abort()
	})

	$effect(() => {
		const current = renderer
		// A change of the cover fades even while paused.
		const until = animatedUntil
		const isMoving = player.playing && hasPicture && !isStill
		// Fades differ between layouts, which can change while nothing moves.
		void layoutMode
		if (!current || until === 0) {
			return
		}

		if (isStill) {
			current.kawarp.transitionDuration = 0
			interruptedUntil = 0
			draw(current)
			measureBrightness(current)

			return
		}

		const isSlow = createSlowRenderingDetector()
		let lastFrame: number | undefined
		let lastMeasurement = 0
		let request = requestAnimationFrame(function onFrame(timestamp) {
			if (mainStore.visualEffects === 'auto' && isSlow(timestamp)) {
				mainStore.reportSlowRendering()

				return
			}

			const isDone = !isMoving && performance.now() > until
			if (
				isDone ||
				timestamp - (lastFrame ?? 0) >= FRAME_INTERVAL_MS - FRAME_INTERVAL_TOLERANCE_MS
			) {
				draw(current, timestamp - (lastFrame ?? timestamp))
				lastFrame = timestamp
			}
			const measurementInterval =
				timestamp < until ? TRANSITION_BRIGHTNESS_INTERVAL_MS : BRIGHTNESS_INTERVAL_MS
			if (isDone || timestamp - lastMeasurement >= measurementInterval) {
				lastMeasurement = timestamp
				measureBrightness(current)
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
	{#if isFallback}
		{#key player.artworkSrc}
			<!-- The old cover stays below until the new one has faded in. -->
			<img
				src={player.artworkSrc}
				alt=""
				class="fallback absolute size-full object-cover"
				in:fade={{ duration: fadeDuration }}
				out:fade={{ duration: 0, delay: fadeDuration }}
			>
		{/key}
	{/if}
	<canvas
		bind:this={canvas}
		width={PICTURE_WIDTH}
		height={PICTURE_HEIGHT}
		class={['picture absolute size-full', hasPicture ? 'opacity-100' : 'opacity-0']}
		style:transition-duration="{fadeDuration}ms"
	></canvas>
	<div class="scrim absolute inset-0" style:opacity={scrimOpacity}></div>
</div>

<style lang="postcss">
	@reference '../../../app.css';

	.picture {
		transition-property: opacity;
		transition-timing-function: linear;
	}

	/*
	 * Lighter over the artwork and the controls than over the lyrics. The stops follow a smooth
	 * curve, a plain gradient has a visible edge where it ends.
	 */
	.scrim {
		--scrim-60: --alpha(var(--color-scrim) / 60%);
		--scrim-65: --alpha(var(--color-scrim) / 65%);
		--scrim-76: --alpha(var(--color-scrim) / 76%);
		--scrim-91: --alpha(var(--color-scrim) / 91%);
		background: linear-gradient(
			to right,
			var(--scrim-60),
			var(--scrim-65) 10%,
			var(--scrim-76) 20%,
			var(--scrim-91) 32%,
			var(--color-scrim) 46%
		);
		transition: opacity 600ms linear;
	}

	.background[data-layout='details'] .scrim {
		background: linear-gradient(
			to bottom,
			var(--scrim-76),
			var(--scrim-91) 15%,
			var(--color-scrim) 30%
		);
	}

	.background[data-layout='list'] .scrim {
		background: linear-gradient(to bottom, var(--scrim-60), --alpha(var(--color-scrim) / 85%));
	}

	/* A still picture is blurred once, unlike a filter on top of something that moves. */
	.fallback {
		scale: 1.2;
		filter: blur(--spacing(12)) saturate(1.5);
	}
</style>
