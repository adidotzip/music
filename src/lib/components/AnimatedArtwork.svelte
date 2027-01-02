<script lang="ts">
	import { online } from 'svelte/reactivity/window'
	import { isPageVisible } from '#lib/helpers/page-visibility.svelte.ts'
	import { getAnimatedArtwork } from '#lib/library/artwork/animated-artwork.ts'
	import { isSafari } from '#lib/platform/ua.ts'
	import Artwork from './Artwork.svelte'
	import type { IconType } from './icon/Icon.svelte'

	interface Props {
		artist?: string
		album?: string
		title?: string
		src?: string
		alt?: string
		fallbackIcon?: IconType | false
		/** The picture stands still, for example while the music is paused. */
		isPaused?: boolean
		/** Prefers the portrait version. */
		isTall?: boolean
		/** Called with width by height once the picture moves, without it when it no longer can. */
		isCrossfaded?: boolean
		onmotionchange?: (ratio: number | undefined) => void
		class?: ClassValue
		children?: Snippet
	}

	const {
		artist,
		album,
		title,
		src,
		alt,
		fallbackIcon,
		isPaused = false,
		isTall = false,
		isCrossfaded = false,
		onmotionchange,
		class: className,
		children,
	}: Props = $props()

	/** Covers that are only scrolled past are not worth a request. */
	const LOAD_DELAY_MS = 300
	/** The same few seconds are repeated, so there is no need to load far ahead. */
	const MAX_BUFFER_SECONDS = 10
	const HLS_MIME_TYPE = 'application/vnd.apple.mpegurl'

	const mainStore = useMainStore()

	let video = $state<HTMLVideoElement | null>(null)
	let isPlaying = $state(false)
	let isInView = $state(false)
	/** Loaded once it may move, and kept while it only pauses. */
	let isNeeded = $state(false)

	/**
	 * Unlike blurred backgrounds, the listener has turned these on. The guess that a device is
	 * slow does not overrule that, and videos are decoded by hardware of their own.
	 */
	const isEnabled = $derived(
		mainStore.animatedArtworkEnabled &&
			!mainStore.isReducedMotion &&
			mainStore.visualEffects !== 'reduced',
	)

	const canMove = $derived(isInView && !isPaused && isPageVisible())

	/**
	 * Safari plays HLS natively, other browsers need a library. Chromium claims to play it as
	 * well, but its own player fails in the web view of Android.
	 */
	const attachStream = async (
		element: HTMLVideoElement,
		url: string,
		signal: AbortSignal,
	): Promise<void> => {
		if (isSafari() && element.canPlayType(HLS_MIME_TYPE)) {
			element.src = url

			return
		}

		// The pictures have no sound or subtitles, which make up a third of the library.
		const { default: Hls } = await import('hls.js/light')
		if (signal.aborted || !Hls.isSupported()) {
			return
		}

		// Decoding a large picture for a small tile takes many times the work.
		const hls = new Hls({ capLevelToPlayerSize: true, maxBufferLength: MAX_BUFFER_SECONDS })
		hls.on(Hls.Events.ERROR, (_event, { fatal, type, details }) => {
			if (fatal) {
				// The cover itself is still there.
				console.warn(`Animated artwork stopped: ${type}, ${details}`)
				hls.destroy()
			}
		})
		hls.loadSource(url)
		hls.attachMedia(element)
		signal.addEventListener('abort', () => hls.destroy())
	}

	const start = async (element: HTMLVideoElement, signal: AbortSignal): Promise<void> => {
		if (!(artist && album) || album.startsWith('~')) {
			return
		}

		try {
			const artwork = await getAnimatedArtwork(artist, album, title)
			if (artwork && !signal.aborted) {
				await attachStream(element, (isTall && artwork.urlTall) || artwork.url, signal)
			}
		} catch (error) {
			console.warn('Animated artwork is unavailable', error)
		}
	}

	$effect(() => {
		if (!video) {
			return
		}

		const observer = new IntersectionObserver(([entry]) => {
			isInView = entry?.isIntersecting ?? false
		})
		observer.observe(video)

		return () => {
			observer.disconnect()
			isInView = false
		}
	})

	$effect(() => {
		if (!isInView) {
			isNeeded = false
		} else if (canMove && !isNeeded && online.current !== false) {
			const timer = setTimeout(() => {
				isNeeded = true
			}, LOAD_DELAY_MS)

			return () => clearTimeout(timer)
		}

		return undefined
	})

	$effect(() => {
		if (!(video && isNeeded)) {
			return
		}

		const element = video
		const controller = new AbortController()
		void start(element, controller.signal)

		return () => {
			controller.abort()
			isPlaying = false
			onmotionchange?.(undefined)
			element.pause()
			element.removeAttribute('src')
			element.load()
		}
	})

	$effect(() => {
		if (!(video && isNeeded)) {
			return
		}

		// Starts a stream that is attached later as well.
		video.autoplay = canMove
		if (!canMove) {
			video.pause()
		} else if (video.currentSrc) {
			// Rejects if it is paused again before it could start.
			video.play().catch(() => {})
		}
	})
</script>

<div class={['relative overflow-hidden', className]}>
	<Artwork {src} {alt} {fallbackIcon} {isCrossfaded} class="size-full">
		{#if isEnabled}
			<video
				bind:this={video}
				class={[
					'absolute inset-0 size-full object-cover transition-opacity duration-300',
					isPlaying ? 'opacity-100' : 'opacity-0',
				]}
				muted
				loop
				playsinline
				preload="none"
				aria-hidden="true"
				onplaying={({ currentTarget }) => {
					isPlaying = true
					onmotionchange?.(currentTarget.videoWidth / currentTarget.videoHeight)
				}}
			></video>
		{/if}
		{@render children?.()}
	</Artwork>
</div>
