<script lang="ts">
	import MediaCard from '#lib/components/discovery/MediaCard.svelte'
	import MediaShelf from '#lib/components/discovery/MediaShelf.svelte'
	import SongRow from '#lib/components/discovery/SongRow.svelte'
	import { createSongMenuItems } from '#lib/components/discovery/song-menu-items.ts'
	import type { SongsController } from '#lib/components/discovery/songs-controller.svelte.ts'
	import type { DiscoverySong } from '#lib/discovery/song.ts'

	interface Props {
		title: string
		description?: string
		songs: readonly DiscoverySong[]
		store: SongsController
		/** Rows show more details and actions, cards take less space. */
		layout?: 'cards' | 'list'
		actions?: Snippet
	}

	const { title, description, songs, store, layout = 'cards', actions }: Props = $props()

	const menu = useMenu()
	const dialogs = useDialogsStore()
	const headingId = $props.id()

	const play = (index: number) => void store.playList(songs, index, { type: 'tracks', name: title })
</script>

{#if songs.length === 0}
<!-- Nothing meaningful to recommend here. -->
{:else if layout === 'cards'}
	<MediaShelf {title} {description} {actions} items={songs} key={(song) => song.videoId}>
		{#snippet item(song, index)}
			<MediaCard
				title={song.title}
				subtitle={song.artist}
				image={song.artwork}
				fallbackIcon="musicNote"
				isActive={store.isActive(song)}
				isPlaying={store.isPlaying(song)}
				onplay={() => play(index)}
				oncontextmenu={(event) => {
					event.preventDefault()
					menu.showFromEvent(event, createSongMenuItems(song, store, dialogs), {
						anchor: false,
						position: { top: event.y, left: event.x },
					})
				}}
			/>
		{/snippet}
	</MediaShelf>
{:else}
	<section class="flex flex-col gap-2" aria-labelledby={headingId}>
		<header class="flex items-center gap-2">
			<div class="min-w-0 grow">
				<h2 id={headingId} class="text-title-lg font-semibold text-onSurface">{title}</h2>
				{#if description}
					<p class="text-body-sm text-onSurfaceVariant">{description}</p>
				{/if}
			</div>
			{@render actions?.()}
		</header>
		<div class="grid grid-cols-1 gap-x-4 gap-y-1 xl:grid-cols-2" role="list">
			{#each songs as song, index (song.videoId)}
				<div class="@container min-w-0">
					<SongRow {song} {store} position={index + 1} detail="none" onplay={() => play(index)} />
				</div>
			{/each}
		</div>
	</section>
{/if}
