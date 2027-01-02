<script lang="ts">
	import Artwork from '#lib/components/Artwork.svelte'
	import MenuButton from '#lib/components/MenuButton.svelte'
	import PlayingOverlay from '#lib/components/PlayingOverlay.svelte'
	import type { PlayHistoryEntry, PlayHistorySnapshot } from '#lib/db/entities.ts'
	import { songFromSnapshot } from '#lib/discovery/song.ts'
	import { formatDuration } from '#lib/helpers/utils/format-duration.ts'
	import { getRowCoverUrl } from '#lib/helpers/utils/youtube-image.ts'
	import { dbRemoveFromPlayHistory } from '#lib/library/play-history-actions.ts'
	import { hasOnlineCatalog } from '#lib/platform/desktop.ts'
	import { getYouTubeVideoId } from '#lib/stores/player/external-tracks.ts'

	interface Props {
		entry: PlayHistoryEntry
		snapshot: PlayHistorySnapshot
	}

	const { entry, snapshot }: Props = $props()

	const player = usePlayer()
	const song = $derived(hasOnlineCatalog() ? songFromSnapshot(snapshot) : undefined)
	const isActive = $derived(
		player.activeTrack !== undefined &&
			snapshot.youtubeVideoId !== undefined &&
			getYouTubeVideoId(player.activeTrack) === snapshot.youtubeVideoId,
	)
	const play = () => {
		if (isActive) {
			player.togglePlay()
		} else if (song) {
			player.playDiscoverySong(song)
		}
	}
</script>

<!-- Looks like `TrackListItem`, which only knows songs of the library. -->
<div
	data-part="song"
	role="gridcell"
	class={[
		'relative flex h-full items-center rounded-2xl pr-2 pl-4 transition-colors duration-150',
		isActive ? 'bg-secondaryContainer/70 text-onSecondaryContainer' : 'hover:bg-onSurface/8',
	]}
>
	<button
		type="button"
		class="absolute inset-0 rounded-2xl -outline-offset-2"
		aria-label={m.trackPlay({ name: snapshot.name })}
		disabled={!song}
		onclick={play}
	></button>

	<Artwork
		src={getRowCoverUrl(snapshot.artworkUrl)}
		alt=""
		class="pointer-events-none mr-4 hidden! size-10 rounded-sm @xs:flex!"
	>
		{#if isActive}
			<PlayingOverlay playing={player.playing} />
		{/if}
	</Artwork>

	<div class="track pointer-events-none grow items-center gap-5">
		<div class="flex flex-col truncate">
			<div class={['truncate', isActive && 'text-primary']}>{snapshot.name}</div>
			<div class="truncate">{snapshot.artist}</div>
		</div>
		<div class="hidden truncate @3xl:block">{snapshot.album}</div>
	</div>

	<MenuButton
		menuItems={[
			...(song ? [{ label: m.playerPlayAgain(), action: play }] : []),
			{
				label: m.playerRemoveFromHistory(),
				action: () => void dbRemoveFromPlayHistory(entry.trackId),
			},
		]}
	/>
	<div class="pointer-events-none ml-1 hidden w-11 text-right tabular-nums @sm:block">
		{formatDuration(snapshot.duration / 1000)}
	</div>
</div>

<style lang="postcss">
	@reference '../../../app.css';

	.track {
		display: grid;
		min-width: 0;
		grid-template-columns: minmax(0, 1fr);
	}

	@container (width >= --theme(--container-3xl)) {
		.track {
			grid-template-columns: 1.5fr minmax(--spacing(50), 1fr);
		}
	}
</style>
