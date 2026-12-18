<script lang="ts">
	import { onMount } from 'svelte'
	import { formatArtists } from '#lib/helpers/utils/text.ts'

	const player = usePlayer()
	const track = $derived(player.activeTrack)

	type LyricsElement = HTMLElement & {
		currentTime: number
		duration: number
		paused: boolean
		songTitle: string
		songArtist: string
		songAlbum?: string
		songDuration?: number
		query: string
	}

	let lyricsElement = $state<LyricsElement | null>(null)
	let componentReady = $state(false)

	onMount(() => {
		let active = true
		void import('@uimaxbai/am-lyrics/am-lyrics.js').then(() => {
			if (active) componentReady = true
		}).catch((error: unknown) => {
			console.error('The bundled lyrics renderer could not be loaded:', error)
		})

		return () => {
			active = false
		}
	})

	$effect(() => {
		const element = lyricsElement
		const activeTrack = track
		const currentTime = player.currentTime
		const playing = player.playing

		if (!element || !activeTrack) return

		const artist = formatArtists(activeTrack.artists)
		element.songTitle = activeTrack.name
		element.songArtist = artist
		element.songAlbum = activeTrack.album
		element.songDuration = activeTrack.duration * 1000
		element.query = `${activeTrack.name} ${artist}`
		element.duration = activeTrack.duration * 1000
		element.currentTime = currentTime * 1000
		element.paused = !playing
	})

	$effect(() => {
		const element = lyricsElement
		if (!element) return

		const handleLineClick = (event: Event) => {
			const timestamp = (event as CustomEvent<{ timestamp?: number }>).detail?.timestamp
			if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) return
			player.seek(timestamp / 1000)
			if (!player.playing) player.play()
		}

		element.addEventListener('line-click', handleLineClick)
		return () => element.removeEventListener('line-click', handleLineClick)
	})
</script>

<section class="relative flex h-full min-h-0 w-full flex-col overflow-hidden">
	{#if !track}
		<div class="grid min-h-0 flex-1 place-items-center text-body-md text-onSecondaryContainer">
			<span>{m.libraryNoResults()}</span>
		</div>
	{:else if !componentReady}
		<div class="grid min-h-0 flex-1 place-items-center text-body-md text-onSecondaryContainer">
			<span>{m.playerLyricsLoading()}</span>
		</div>
	{:else}
		<am-lyrics
			bind:this={lyricsElement}
			class="block min-h-0 flex-1 overflow-hidden"
			song-title={track.name}
			song-artist={formatArtists(track.artists)}
			song-album={track.album}
			song-duration={track.duration * 1000}
			query={`${track.name} ${formatArtists(track.artists)}`}
			current-time={player.currentTime * 1000}
			duration={track.duration * 1000}
			highlight-color="var(--color-primary)"
			font-family="var(--font-sans)"
			autoscroll
			interpolate
		></am-lyrics>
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
	}

	@media (max-width: 900px) {
		am-lyrics {
			--lyplus-font-size-base: clamp(24px, 4vw, 32px);
			--am-lyrics-compact-font-size: clamp(24px, 4vw, 32px);
			--am-lyrics-compact-line-spacing: 20px;
		}
	}
</style>
