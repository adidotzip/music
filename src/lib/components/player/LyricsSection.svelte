<script lang="ts">
	import { getLyricsKey } from '#lib/discovery/lyrics/cache.ts'
	import { findLyrics } from '#lib/discovery/lyrics/find-lyrics.ts'
	import { setSpicyLyricsChallengeContainer } from '#lib/discovery/lyrics/spicy-lyrics-sdk.ts'
	import type { Lyrics, LyricsQuery } from '#lib/discovery/lyrics/types.ts'
	import { UNKNOWN_ARTIST } from '#lib/discovery/song.ts'
	import { TranslationNotNeededError, translateLyrics } from '#lib/discovery/translate-lyrics.ts'
	import { knownOrUndefined } from '#lib/library/format.ts'
	import { watchCustomCss } from '#lib/platform/custom-css.ts'
	import { hasOnlineCatalog } from '#lib/platform/desktop.ts'
	import { getYouTubeVideoId } from '#lib/stores/player/external-tracks.ts'
	import { getLocale } from '#i18n/runtime'
	import Loading from '../Loading.svelte'
	import LyricsCredits from './LyricsCredits.svelte'

	type LyricsElement = HTMLElement & {
		currentTime: number
		duration: number
		paused: boolean
		playbackRate: number
		translator: typeof translateLyrics
	}

	interface AlternateError {
		kind: 'translation' | 'romanization'
		error?: unknown
	}

	/**
	 * Lines scroll in and out through a soft edge instead of being cut off by the container.
	 * The mask sits on the scroller, so that the time shown while scrolling is not faded.
	 *
	 * The browser arranges its layers anew whenever a word starts or stops moving, and goes through
	 * every line for it, unless it is hidden. The renderer marks lines as far while they are well out
	 * of view. They have to keep their place, `content-visibility` would break jumps to them.
	 */
	const COMPONENT_CSS = `
		.lyrics-footer .source-info, .version-info { display: none !important; }
		.lyrics-line[data-lyric-viewport='far'] { visibility: hidden; }
		.lyrics-container {
			mask-image: linear-gradient(
				to bottom,
				transparent,
				rgb(0 0 0 / 16%) calc(var(--lyrics-fade-top) * 0.25),
				rgb(0 0 0 / 50%) calc(var(--lyrics-fade-top) * 0.5),
				rgb(0 0 0 / 84%) calc(var(--lyrics-fade-top) * 0.75),
				#000 var(--lyrics-fade-top),
				#000 calc(100% - var(--lyrics-fade-bottom)),
				rgb(0 0 0 / 84%) calc(100% - var(--lyrics-fade-bottom) * 0.75),
				rgb(0 0 0 / 50%) calc(100% - var(--lyrics-fade-bottom) * 0.5),
				rgb(0 0 0 / 16%) calc(100% - var(--lyrics-fade-bottom) * 0.25),
				transparent
			);
		}`

	const player = usePlayer()
	const mainStore = useMainStore()

	/**
	 * With every new line, all visible ones glide up one after another, each as a layer of its own
	 * below the mask. Without a graphics card this is a third of what showing lyrics costs.
	 */
	const lineMotion = $derived(mainStore.isReducedEffects ? 'instant' : undefined)
	const track = $derived(player.activeTrack)

	let element = $state<LyricsElement | null>(null)
	let lyrics = $state.raw<Lyrics | undefined>()
	let isLoading = $state(false)
	let hasFailed = $state(false)

	const query = $derived(
		track && {
			title: player.nowPlaying?.title ?? track.name,
			artist: player.nowPlaying?.artist ?? '',
			artists: track.artists.filter(
				(artist) => artist !== UNKNOWN_ARTIST && knownOrUndefined(artist) !== undefined,
			),
			album: player.nowPlaying?.album,
			durationSeconds: track.duration,
			youtubeVideoId: getYouTubeVideoId(track),
			isrc: track.isrc,
		},
	)

	/** The installed apps show this check in a window of its own. */
	const showLyricsCheck = (container: HTMLElement) => {
		if (hasOnlineCatalog()) {
			return
		}
		setSpicyLyricsChallengeContainer(container)

		return () => setSpicyLyricsChallengeContainer(null)
	}

	const loadLyrics = async (activeQuery: LyricsQuery, signal: AbortSignal) => {
		isLoading = true
		hasFailed = false
		lyrics = undefined
		try {
			// The renderer registers the custom element and is only needed here.
			const [found] = await Promise.all([
				findLyrics(activeQuery, signal),
				import('@uimaxbai/am-lyrics/am-lyrics.js'),
			])
			if (!signal.aborted) {
				lyrics = found
			}
		} catch (error) {
			if (!signal.aborted) {
				console.error('Failed to load lyrics', error)
				hasFailed = true
			}
		}
		if (!signal.aborted) {
			isLoading = false
		}
	}

	// Only a different song needs new lyrics, not every update of its library record. Streamed
	// songs can start without their artist and length, so they are looked up again with these.
	const trackId = $derived(track?.id)
	const queryKey = $derived(query && getLyricsKey(query))
	let loadedTrackId: number | undefined
	let retryController: AbortController | undefined

	$effect(() => {
		if (trackId === undefined || queryKey === undefined) {
			return
		}

		const controller = new AbortController()
		untrack(() => {
			if (query && !(loadedTrackId === trackId && lyrics)) {
				loadedTrackId = trackId
				void loadLyrics(query, controller.signal)
			}
		})

		return () => {
			controller.abort()
			retryController?.abort()
		}
	})

	const retryFailed = () => {
		if (query && hasFailed && !isLoading) {
			retryController?.abort()
			retryController = new AbortController()
			void loadLyrics(query, retryController.signal)
		}
	}

	$effect(() => {
		const root = element?.shadowRoot
		if (!root) {
			return
		}

		// The document's styles do not reach into the shadow root.
		const style = document.createElement('style')
		root.append(style)
		const unwatch = watchCustomCss((css) => {
			style.textContent = `${COMPONENT_CSS}\n${css}`
		})

		return () => {
			unwatch()
			style.remove()
		}
	})

	$effect(() => {
		if (!element) {
			return
		}

		element.duration = player.duration * 1000
		element.paused = !player.playing
		// The renderer moves on by itself in between, at the speed of the song.
		element.playbackRate = player.playbackRate
	})

	$effect(() => {
		if (element) {
			element.currentTime = player.currentTime * 1000
		}
	})

	$effect(() => {
		const current = element
		if (!current) {
			return
		}

		const handleLineClick = (event: Event) => {
			const { timestamp } = (event as CustomEvent<{ timestamp: number }>).detail
			player.seek(timestamp / 1000)
			player.play()
		}
		const handleAlternateError = (event: Event) => {
			const { kind, error } = (event as CustomEvent<AlternateError>).detail
			let message = m.playerLyricsRomanizationError()
			if (kind === 'translation') {
				message =
					error instanceof TranslationNotNeededError
						? m.playerLyricsTranslationNotNeeded()
						: m.playerLyricsTranslationError()
			}
			snackbar({ id: `player-lyrics-${kind}-error`, message })
		}
		current.translator = translateLyrics
		current.addEventListener('line-click', handleLineClick)
		current.addEventListener('lyrics-alternate-error', handleAlternateError)

		return () => {
			current.removeEventListener('line-click', handleLineClick)
			current.removeEventListener('lyrics-alternate-error', handleAlternateError)
		}
	})
</script>

<svelte:window ononline={retryFailed} />

<section
	data-part="lyrics"
	{@attach showLyricsCheck}
	class="relative flex h-full min-h-0 w-full flex-col overflow-hidden"
>
	{#if track && isLoading}
		<div class="flex min-h-0 flex-1 items-center justify-center text-onSecondaryContainer">
			<Loading size={32} />
		</div>
	{:else if track && lyrics}
		<div class="relative min-h-0 flex-1">
			<am-lyrics
				bind:this={element}
				class="block size-full overflow-hidden"
				no-blur={mainStore.isReducedEffects || undefined}
				line-motion={lineMotion}
				ttml={lyrics.ttml}
				ttml-source={lyrics.source?.name}
				song-title={player.nowPlaying?.title}
				song-artist={player.nowPlaying?.artist}
				song-album={track.album}
				song-duration={track.duration * 1000}
				translation-language={getLocale()}
				highlight-color="var(--color-primary)"
				font-family="var(--font-sans)"
				autoscroll
				interpolate={!mainStore.isReducedMotion}
			></am-lyrics>
		</div>
		<LyricsCredits source={lyrics.source} attribution={lyrics.attribution} />
	{:else}
		<div class="grid min-h-0 flex-1 place-items-center text-body-md text-onSecondaryContainer">
			{hasFailed ? m.playerLyricsUnavailable() : m.playerLyricsNotFound()}
		</div>
	{/if}
</section>

<style lang="postcss">
	@reference '../../../app.css';

	am-lyrics {
		display: block;
		width: 100%;
		height: 100%;
		min-height: 0;
		color: var(--color-onSurface);
		font-family: var(--font-sans);
		--am-lyrics-highlight-color: var(--color-onSurface);
		--highlight-color: var(--color-onSurface);
		--am-lyrics-highlight-surface: transparent;
		--am-lyrics-highlight-radius: 0px;
		--am-lyrics-inline-padding: 0px;
		--lyplus-font-size-base: clamp(30px, 2.35vw, 48px);
		--am-lyrics-wide-font-size: clamp(30px, 2.35vw, 48px);
		--am-lyrics-line-height: 1.35;
		--am-lyrics-line-spacing: clamp(18px, 1.6vw, 32px);
		--am-lyrics-wide-line-spacing: clamp(18px, 1.6vw, 32px);
		--am-lyrics-wide-selected-position: 20%;
		--lyrics-scroll-padding-top: 20%;
		--lyrics-fade-top: --spacing(8);
		--lyrics-fade-bottom: --spacing(24);
		/* The defaults suit a dark page, on artwork the other lines need more contrast. */
		--lyplus-text-secondary: --alpha(var(--color-onSurface) / 64%);
		--lyplus-inactive-text-opacity: 0.64;
		--am-lyrics-deselected-line-opacity: 1;
		--lyplus-blur-amount: 2px;
		--lyplus-blur-amount-near: 1px;
		--am-lyrics-blur-past: 1px;
		--am-lyrics-blur-future-1: 0.5px;
		--am-lyrics-blur-future-2: 1px;
		--am-lyrics-blur-future-3: 1.5px;
	}

	@media (max-width: 900px) {
		am-lyrics {
			--lyplus-font-size-base: clamp(24px, 4vw, 32px);
			--am-lyrics-compact-font-size: clamp(24px, 4vw, 32px);
			--am-lyrics-compact-line-spacing: 20px;
		}
	}
</style>
