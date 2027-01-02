<script lang="ts">
	import { ripple } from '#lib/attachments/ripple.ts'
	import { createRecentPlay } from '#lib/components/discovery/recent-play.svelte.ts'
	import SongArtwork from '#lib/components/discovery/SongArtwork.svelte'
	import PlayingOverlay from '#lib/components/PlayingOverlay.svelte'
	import type { RecentPlay } from '#lib/library/play-history-actions.ts'

	interface Props {
		play: RecentPlay
		trackIds: readonly number[]
	}

	const { play, trackIds }: Props = $props()

	const view = createRecentPlay(
		() => play,
		() => trackIds,
	)
</script>

<button
	data-part="speed-dial-tile"
	type="button"
	class="interactable aspect-square w-full rounded-xl bg-surfaceContainerHighest text-left"
	aria-label={m.trackPlay({ name: [view.title, view.artist].filter(Boolean).join(', ') })}
	title={view.title}
	{@attach ripple()}
	onclick={view.play}
>
	<SongArtwork src={view.image} iconClass={['size-10', view.isActive && 'invisible']} />
	{#if view.isActive}
		<PlayingOverlay playing={view.isPlaying} />
	{/if}

	<!-- The same caption as on the cards of the shelves. -->
	<span
		class="absolute inset-x-0 bottom-0 flex h-1/2 items-end bg-linear-to-t from-scrim/80 to-transparent p-2.5 text-label-lg text-white sm:p-3 sm:text-title-sm"
		aria-hidden="true"
	>
		<span class="truncate">{view.title}</span>
	</span>
</button>
