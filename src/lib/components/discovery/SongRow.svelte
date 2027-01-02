<script lang="ts">
	import { ripple } from '#lib/attachments/ripple.ts'
	import PlayPauseIcon from '#lib/components/animated-icons/PlayPauseIcon.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import PlayingOverlay from '#lib/components/PlayingOverlay.svelte'
	import { type DiscoverySong, UNKNOWN_ALBUM } from '#lib/discovery/song.ts'
	import { appear } from '#lib/helpers/animations.ts'
	import { formatDuration } from '#lib/helpers/utils/format-duration.ts'
	import { getRowCoverUrl } from '#lib/helpers/utils/youtube-image.ts'
	import ExplicitBadge from './ExplicitBadge.svelte'
	import SongActions from './SongActions.svelte'
	import SongArtwork from './SongArtwork.svelte'
	import type { SongsController } from './songs-controller.svelte.ts'

	interface Props {
		song: DiscoverySong
		position: number
		store: SongsController
		/** What the row says next to the artist. */
		detail?: 'album' | 'none'
		/** Shows the position in place of the cover. */
		isNumbered?: boolean
		/** Plays the song in the context of its list, instead of on its own. */
		onplay?: () => void
	}

	const { song, position, store, detail = 'album', isNumbered = false, onplay }: Props = $props()

	const isActive = $derived(store.isActive(song))
	const play = () => {
		if (onplay) {
			onplay()
		} else {
			void store.play(song)
		}
	}
	const album = $derived(song.album === UNKNOWN_ALBUM ? undefined : song.album)
	const details = $derived(
		[song.artist, ...(detail === 'album' ? [album, song.year] : [])].filter(Boolean),
	)
</script>

<div
	data-part="song"
	role="listitem"
	in:appear={{ y: 8 }}
	class={[
		'song-row group flex items-center gap-3 rounded-2xl px-3 py-2.5 transition-colors',
		isActive
			? 'bg-secondaryContainer/70 text-onSecondaryContainer'
			: 'hover:bg-surfaceContainer',
	]}
>
	{#if isNumbered}
		<button
			type="button"
			class="interactable size-9 shrink-0 justify-center rounded-xl text-title-sm text-onSurfaceVariant tabular-nums"
			aria-label={m.trackPlay({ name: song.title })}
			{@attach ripple()}
			onclick={play}
		>
			{#if isActive}
				<PlayPauseIcon playing={store.isPlaying(song)} class="size-6 text-primary" />
			{:else}
				{position}
			{/if}
		</button>
	{:else}
		<span
			class="hidden w-6 shrink-0 text-center text-label-md font-medium text-onSurfaceVariant tabular-nums @md:block"
		>
			{position}
		</span>

		<button
			type="button"
			class="interactable relative size-13 shrink-0 overflow-hidden rounded-xl bg-surfaceContainerHigh"
			aria-label={m.trackPlay({ name: song.title })}
			{@attach ripple()}
			onclick={play}
		>
			<SongArtwork
				src={getRowCoverUrl(song.artwork)}
				iconClass={['size-6', isActive && 'invisible']}
			/>
			{#if isActive}
				<PlayingOverlay playing={store.isPlaying(song)} />
			{:else}
				<div
					class="absolute inset-0 flex items-center justify-center bg-scrim/50 text-white opacity-0 transition-opacity group-hover:opacity-100"
				>
					<Icon type="play" class="size-6" />
				</div>
			{/if}
		</button>
	{/if}

	<button type="button" class="flex min-w-0 flex-1 flex-col text-left" onclick={play}>
		<div class="flex items-center gap-2">
			<span
				class={['truncate text-body-lg font-medium', isActive ? 'text-primary' : 'text-onSurface']}
				>{song.title}</span
			>
			{#if song.isExplicit}
				<ExplicitBadge />
			{/if}
			{#if store.isEnriching(song)}
				<Icon type="cached" class="size-3.5 shrink-0 animate-spin text-onSurfaceVariant" />
			{/if}
		</div>
		<div class="truncate text-body-sm text-onSurfaceVariant">
			{details.join(' · ')}
		</div>
	</button>

	<div class="hidden items-center gap-2 @md:flex">
		{#if song.isUnavailable && !store.getLibraryState(song)?.isDownloaded}
			<span
				class="rounded-full bg-surfaceContainerHigh px-2.5 py-1 text-label-sm text-onSurfaceVariant"
			>
				{m.trackUnavailable()}
			</span>
		{/if}
		{#if store.getLibraryState(song)?.isDownloaded}
			<span
				class="inline-flex items-center gap-1 rounded-full bg-surfaceContainerHigh px-2.5 py-1 text-label-sm text-onSurfaceVariant"
			>
				<Icon type="check" class="size-3.5 text-primary" />
				{m.trackDownloaded()}
			</span>
		{/if}
		{#if song.duration > 0}
			<span class="w-11 text-right text-label-md text-onSurfaceVariant tabular-nums">
				{formatDuration(song.duration / 1000)}
			</span>
		{/if}
	</div>

	<div class="flex shrink-0 items-center gap-0.5">
		<SongActions {song} {store} />
	</div>
</div>

<style lang="postcss">
	@reference '../../../app.css';

	/* These lists hold hundreds of songs, the ones out of sight need no layout or paint. */
	.song-row {
		content-visibility: auto;
		contain-intrinsic-block-size: auto --spacing(18);
	}
</style>
