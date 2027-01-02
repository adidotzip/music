<script lang="ts">
	import MediaCard from '#lib/components/discovery/MediaCard.svelte'
	import { createRecentPlay } from '#lib/components/discovery/recent-play.svelte.ts'
	import type { RecentPlay } from '#lib/library/play-history-actions.ts'

	interface Props {
		play: RecentPlay
		/** Library songs that playback continues with. */
		trackIds?: readonly number[]
	}

	const { play, trackIds }: Props = $props()

	const view = createRecentPlay(
		() => play,
		() => trackIds ?? [],
	)
</script>

<MediaCard
	title={view.title}
	subtitle={view.artist}
	image={view.image}
	fallbackIcon="musicNote"
	isActive={view.isActive}
	isPlaying={view.isPlaying}
	onplay={view.play}
/>
