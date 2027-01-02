<script lang="ts">
	import { ripple } from '#lib/attachments/ripple.ts'
	import PlayPauseIcon from '#lib/components/animated-icons/PlayPauseIcon.svelte'
	import Button from '#lib/components/Button.svelte'
	import ExplicitBadge from '#lib/components/discovery/ExplicitBadge.svelte'
	import SongActions from '#lib/components/discovery/SongActions.svelte'
	import SongArtwork from '#lib/components/discovery/SongArtwork.svelte'
	import type { SongsController } from '#lib/components/discovery/songs-controller.svelte.ts'
	import Icon from '#lib/components/icon/Icon.svelte'
	import PlayingOverlay from '#lib/components/PlayingOverlay.svelte'
	import type { DiscoverySong } from '#lib/discovery/song.ts'

	interface Props {
		song: DiscoverySong
		store: SongsController
	}

	const { song, store }: Props = $props()

	const isPlaying = $derived(store.isPlaying(song))
	const play = () => void store.play(song)
</script>

<div
	class={[
		'group relative flex flex-col gap-5 overflow-hidden rounded-3xl p-5 transition-colors sm:flex-row sm:items-center',
		store.isActive(song)
			? 'bg-secondaryContainer/70 text-onSecondaryContainer'
			: 'bg-surfaceContainerLow hover:bg-surfaceContainer',
	]}
>
	<button
		type="button"
		class="interactable relative size-36 shrink-0 overflow-hidden rounded-2xl bg-surfaceContainerHigh shadow-md sm:size-40"
		aria-label={m.trackPlay({ name: song.title })}
		{@attach ripple()}
		onclick={play}
	>
		<SongArtwork
			src={song.artwork}
			class="transition-transform duration-300 group-hover:scale-105"
			iconClass={['size-12', store.isActive(song) && 'invisible']}
		/>
		{#if store.isActive(song)}
			<PlayingOverlay playing={isPlaying} />
		{/if}
	</button>

	<div class="flex min-w-0 flex-1 flex-col gap-2">
		<div class="flex flex-wrap items-center gap-2">
			<span
				class="rounded-full bg-primaryContainer px-2.5 py-0.5 text-label-sm font-semibold text-onPrimaryContainer"
			>
				{m.discoverySpotlight()}
			</span>
			{#if song.isExplicit}
				<ExplicitBadge />
			{/if}
			{#if store.getLibraryState(song)?.isDownloaded}
				<span
					class="inline-flex items-center gap-1 rounded-full bg-surfaceContainerHighest px-2.5 py-0.5 text-label-sm text-onSurfaceVariant"
				>
					<Icon type="check" class="size-3.5" />
					{m.discoverySavedOffline()}
				</span>
			{/if}
		</div>

		<h3 class="min-w-0">
			<button type="button" class="block w-full text-left" onclick={play}>
				<span class="block truncate text-headline-sm font-semibold text-onSurface"
					>{song.title}</span
				>
				<span class="mt-0.5 block truncate text-body-md text-onSurfaceVariant">
					{[song.artist, song.album, song.year].filter(Boolean).join(' · ')}
				</span>
			</button>
		</h3>

		<div class="mt-2 flex flex-wrap items-center gap-2">
			<Button kind="filled" onclick={play}>
				<PlayPauseIcon playing={isPlaying} />
				{isPlaying ? m.pause() : m.play()}
			</Button>
			<SongActions {song} {store} />
		</div>
	</div>
</div>
