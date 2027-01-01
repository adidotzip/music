<script lang="ts">
	import type { ComponentProps } from 'svelte'
	import CollectionHero from '#lib/components/CollectionHero.svelte'
	import type { DiscoverySong } from '#lib/discovery/song.ts'
	import { formatDuration } from '#lib/helpers/utils/format-duration.ts'
	import { isMobile } from '#lib/platform/ua.ts'
	import type { QueueOrigin } from '#lib/stores/player/queue.svelte.ts'
	import SongArtwork from './SongArtwork.svelte'
	import SongList from './SongList.svelte'
	import type { SongsController } from './songs-controller.svelte.ts'

	interface Props
		extends Pick<
			ComponentProps<typeof CollectionHero>,
			'title' | 'subtitle' | 'description' | 'save'
		> {
		kind: string
		image: string
		/** Number of songs when it differs from the listed ones. */
		songCount?: number
		songs: readonly DiscoverySong[]
		/** Shows positions instead of covers, which are all the same on an album. */
		isNumbered?: boolean
		store: SongsController
		origin: QueueOrigin
	}

	const {
		kind,
		title,
		image,
		subtitle,
		description,
		songCount,
		songs,
		isNumbered = false,
		store,
		origin,
		save,
	}: Props = $props()

	const duration = $derived(songs.reduce((total, song) => total + song.duration, 0) / 1000)
	const isPartial = $derived(songCount !== undefined && songCount > songs.length)
	const play = (start: number | 'shuffle') => void store.playList(songs, start, origin)
</script>

<CollectionHero
	{title}
	{subtitle}
	{description}
	{save}
	facts={[
		kind,
		m.libraryTracksCount({ count: songCount ?? songs.length }),
		duration > 0 && !isPartial && formatDuration(duration),
	]}
	hasCover={image !== ''}
	coverSrc={image}
	canPlay={songs.length > 0}
	onplay={() => play(0)}
	onshuffle={() => play('shuffle')}
	isBelowHeader
	coverClass={['-mr-4 sm:-mr-8', isMobile() && 'max-sm:-ml-4']}
>
	{#snippet cover()}
		<div class="size-full bg-surfaceContainerHigh">
			<SongArtwork src={image} iconClass="size-16" />
		</div>
	{/snippet}
</CollectionHero>

{#if store.error}
	<p
		class="rounded-2xl bg-errorContainer px-4 py-3 text-body-md text-onErrorContainer"
		role="status"
	>
		{store.error}
	</p>
{/if}

<SongList {songs} {store} {isNumbered} detail={isNumbered ? 'none' : 'album'} onplay={play} />
