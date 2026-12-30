<script lang="ts">
	import AnimatedArtwork from '../AnimatedArtwork.svelte'
	import type { IconType } from '../icon/Icon.svelte'

	interface Props {
		fallbackIcon?: IconType | null
		class?: ClassValue
		children?: Snippet
	}

	const { fallbackIcon, class: className, children }: Props = $props()
	const player = usePlayer()
	const track = $derived(player.activeTrack)
	const nowPlaying = $derived(player.nowPlaying)
</script>

<AnimatedArtwork
	artist={nowPlaying?.artist}
	album={track?.album}
	title={nowPlaying?.title}
	src={player.artworkSrc}
	alt={nowPlaying?.title}
	fallbackIcon={fallbackIcon ?? (track ? undefined : false)}
	class={className}
>
	{@render children?.()}
</AnimatedArtwork>
