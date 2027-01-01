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
		/** Shows the cover in its original quality where the display can make use of it. */
		isLarge?: boolean
		class?: ClassValue
		children?: Snippet
	}

	const { fallbackIcon, isLarge = false, class: className, children }: Props = $props()
	const player = usePlayer()
	const track = $derived(player.activeTrack)
	const nowPlaying = $derived(player.nowPlaying)

	const originalSrc = createManagedArtwork(() =>
		isLarge && (devicePixelRatio.current ?? 1) > 1
			? getTrackManagedArtworkSource(track, 'full')
			: undefined,
	)
	const src = $derived((originalSrc.isCurrent() && originalSrc()) || player.artworkSrc)
</script>

<AnimatedArtwork
	artist={nowPlaying?.artist}
	album={track?.album}
	title={nowPlaying?.title}
	{src}
	isPaused={!player.playing}
	alt={nowPlaying?.title}
	fallbackIcon={fallbackIcon ?? (track ? undefined : false)}
	class={className}
>
	{@render children?.()}
</AnimatedArtwork>
