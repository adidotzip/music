<script lang="ts">
	import { devicePixelRatio } from 'svelte/reactivity/window'
	import {
		createManagedArtwork,
		getTrackManagedArtworkSource,
	} from '#lib/library/artwork/managed-artwork.svelte.ts'
	import AnimatedArtwork from '../AnimatedArtwork.svelte'
	import type { IconType } from '../icon/Icon.svelte'

	interface Props {
		fallbackIcon?: IconType | null
		/** Shows the cover in more detail where the display can make use of it. */
		isLarge?: boolean
		/** See `AnimatedArtwork`. */
		isTall?: boolean
		onmotionchange?: (ratio: number | undefined) => void
		class?: ClassValue
		children?: Snippet
	}

	const {
		fallbackIcon,
		isLarge = false,
		isTall = false,
		onmotionchange,
		class: className,
		children,
	}: Props = $props()
	const player = usePlayer()
	const track = $derived(player.activeTrack)
	const nowPlaying = $derived(player.nowPlaying)

	const largeSrc = createManagedArtwork(() =>
		isLarge && (devicePixelRatio.current ?? 1) > 1
			? getTrackManagedArtworkSource(track, 'large')
			: undefined,
	)
	const src = $derived((largeSrc.isCurrent() && largeSrc()) || player.artworkSrc)
</script>

<AnimatedArtwork
	artist={nowPlaying?.artist}
	album={track?.album}
	title={nowPlaying?.title}
	{src}
	isPaused={!player.playing}
	{isTall}
	isCrossfaded
	{onmotionchange}
	alt={nowPlaying?.title}
	fallbackIcon={fallbackIcon ?? (track ? undefined : false)}
	class={className}
>
	{@render children?.()}
</AnimatedArtwork>
