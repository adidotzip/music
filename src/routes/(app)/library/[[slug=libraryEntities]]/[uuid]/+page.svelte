<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity'
	import AnimatedArtwork from '#lib/components/AnimatedArtwork.svelte'
	import Artwork from '#lib/components/Artwork.svelte'
	import Button from '#lib/components/Button.svelte'
	import Header from '#lib/components/Header.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import MenuButton from '#lib/components/MenuButton.svelte'
	import type { MenuActionItem, MenuItem } from '#lib/components/menu/types.ts'
	import { getPlaylistMenuItems } from '#lib/components/playlists/playlist-menu-items.ts'
	import SplitButton from '#lib/components/SplitButton.svelte'
	import TracksListContainer from '#lib/components/tracks/TracksListContainer.svelte'
	import {
		createTrackRowsSource,
		playlistEntryRows,
		type TrackRows,
		trackIdRows,
	} from '#lib/components/tracks/track-rows.svelte.ts'
	import type { TrackRowLocator } from '#lib/components/tracks/use-track-menu-items.ts'
	import { type Playlist, UNKNOWN_ITEM } from '#lib/db/entities.ts'
	import { initPageQueries } from '#lib/db/query/page-query.svelte.ts'
	import {
		createManagedArtwork,
		getAlbumManagedArtworkSource,
	} from '#lib/library/artwork/managed-artwork.svelte.ts'
	import { formatArtists, formatNameOrUnknown } from '#lib/library/format.ts'
	import type { AlbumData, TrackData } from '#lib/library/get/value.ts'
	import {
		FAVORITE_PLAYLIST_ID,
		removeTrackEntryFromPlaylist,
	} from '#lib/library/playlists-actions.ts'
	import { hasOnlineCatalog } from '#lib/platform/desktop.ts'
	import type { QueueOrigin } from '#lib/stores/player/queue.svelte.ts'
	import ArtistDetails from './ArtistDetails.svelte'
	import PlaylistOnlineStatus from './PlaylistOnlineStatus.svelte'

	const { data } = $props()

	const main = useMainStore()
	const dialogs = useDialogsStore()
	const player = usePlayer()
	const isCatalogAvailable = hasOnlineCatalog()

	initPageQueries(() => data)

	const item = $derived(data.itemQuery.value)
	const tracks = $derived(data.tracksQuery.value)
	const slug = $derived(data.slug)

	const isFavoritesView = $derived(slug === 'playlists' && item.id === FAVORITE_PLAYLIST_ID)

	const artworkSrc = createManagedArtwork(() => {
		if (slug !== 'playlists') {
			const album = item as AlbumData
			return getAlbumManagedArtworkSource(album)
		}

		return null
	})

	const isWideLayout = new MediaQuery('(min-width: 1154px)')

	// Only used on playlist views, where a row's `entryId` is the `PlaylistEntry` id.
	const playlistTrackMenuItems = (_track: TrackData, { entryId }: TrackRowLocator) => {
		if (isFavoritesView) {
			return []
		}

		return [
			{
				label: m.libraryTrackRemoveFromPlaylist(),
				action: () => {
					void removeTrackEntryFromPlaylist(entryId)
				},
			},
		]
	}

	const playMenuItems: MenuActionItem[] = [
		{
			label: m.playerPlayNext(),
			action: () => player.queue.enqueue(rows.trackIds(), 'next'),
		},
		{
			label: m.playerAddToQueue(),
			action: () => player.queue.enqueue(rows.trackIds(), 'last'),
		},
	]

	const getMenuItems = (): MenuItem[] => {
		if (slug === 'playlists') {
			return isFavoritesView ? [] : getPlaylistMenuItems(dialogs, item as Playlist)
		}

		return [
			{
				label: m.libraryAddToPlaylist(),
				action: () => {
					dialogs.openDialog('addToPlaylist', rows.trackIds())
				},
			},
			{
				label: m.libraryRemoveFromLibrary(),
				action: () => {
					dialogs.openDialog('removeFromLibrary', {
						type: 'single',
						id: item.id,
						name: item.name,
						storeName: slug,
					})
				},
			},
		]
	}

	const menuItems = $derived.by(() => {
		const items = getMenuItems()

		return items.length > 0 ? items : null
	})

	const description = $derived(slug === 'playlists' && (item as Playlist).description)

	const artists = $derived(slug === 'albums' && formatArtists((item as AlbumData).artists))

	const queueOriginTypes = {
		albums: 'album',
		artists: 'artist',
		playlists: 'playlist',
	} as const

	const queueOrigin: QueueOrigin = $derived({
		type: queueOriginTypes[slug],
		name: formatNameOrUnknown(item.name),
	})

	// Playlists key rows by `PlaylistEntry.id`, exact under duplicate tracks; every
	// other view has one row per track, so the track id stands in. Branching here
	// rather than per row, since only a refetch can change the shape.
	const rows = $derived.by((): TrackRows => {
		const value = tracks

		return 'entries' in value
			? playlistEntryRows(() => value.entries)
			: trackIdRows(() => value.trackIds)
	})

	const tracksSource = createTrackRowsSource(() => rows, {
		queueOrigin: () => queueOrigin,
	})
</script>

{#if !(isWideLayout.current && main.librarySplitLayoutEnabled)}
	<Header title={data.singularTitle()} />
{/if}

{#snippet tracksList()}
	<TracksListContainer
		source={tracksSource}
		predefinedMenuItems={{
			viewAlbum: slug !== 'albums',
			viewArtist: slug !== 'artists',
			addToFavorites: !isFavoritesView,
			removeFromFavorites: isFavoritesView,
		}}
		menuItems={slug === 'playlists' ? playlistTrackMenuItems : undefined}
	/>
{/snippet}

<div class="@container flex grow flex-col px-4 pb-4">
	{#if slug === 'artists'}
		<ArtistDetails
			name={item.name}
			trackCount={rows.count}
			albumIds={data.artistAlbumsQuery.value}
			{menuItems}
			{playMenuItems}
			onplay={(start) => player.playFrom(start, rows.trackIds(), queueOrigin)}
			tracks={tracksList}
		/>
	{:else}
		<section class="flex w-full flex-col gap-5 py-5 @2xl:flex-row @2xl:items-center">
			{#if slug === 'albums'}
				<AnimatedArtwork
					artist={formatArtists((item as AlbumData).artists)}
					album={(item as AlbumData).name}
					src={artworkSrc()}
					alt={item.name}
					fallbackIcon="album"
					class="mx-auto aspect-square w-full max-w-64 shrink-0 rounded-2xl @2xl:mx-0 @2xl:w-56"
				/>
			{:else}
				<Artwork
					src={artworkSrc() ?? (item as Playlist).source?.artworkUrl}
					fallbackIcon="playlist"
					class="mx-auto h-49 shrink-0 rounded-2xl"
				/>
			{/if}

			<div class="flex min-w-0 grow flex-col justify-center gap-2 text-center @2xl:text-left">
				<div class="text-label-lg text-onSurfaceVariant">
					{data.singularTitle()}
				</div>
				<h1 class="text-headline-md font-semibold text-onSurface">
					{formatNameOrUnknown(item.name)}
				</h1>
				{#if description}
					<div class="text-body-md text-onSurfaceVariant">{description}</div>
				{/if}
				{#if artists}
					<div class="text-body-lg text-onSurfaceVariant">{artists}</div>
				{/if}
				<div class="text-body-sm text-onSurfaceVariant">
					{#if slug === 'albums' && (item as AlbumData).year !== UNKNOWN_ITEM}
						{(item as AlbumData).year}
						·
					{/if}
					{m.libraryTracksCount({ count: rows.count })}
				</div>

				<div class="mt-3 flex flex-wrap items-center justify-center gap-2 @2xl:justify-start">
					<SplitButton
						label={m.play()}
						icon="play"
						disabled={rows.count === 0}
						onclick={() => player.playFrom(0, rows.trackIds(), queueOrigin)}
						menuItems={playMenuItems}
					/>
					<Button
						kind="toned"
						disabled={rows.count === 0}
						onclick={() => player.playFrom('shuffle', rows.trackIds(), queueOrigin)}
					>
						<Icon type="shuffle" />
						{m.shuffle()}
					</Button>
					{#if menuItems}
						<MenuButton tooltip={m.more()} menuItems={() => menuItems} />
					{/if}
				</div>
			</div>
		</section>

		{#if slug === 'playlists' && isCatalogAvailable}
			<div class="pb-4">
				<PlaylistOnlineStatus playlistId={item.id} source={(item as Playlist).source} />
			</div>
		{/if}

		{@render tracksList()}
	{/if}
</div>
