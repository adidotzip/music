<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity'
	import AnimatedArtwork from '#lib/components/AnimatedArtwork.svelte'
	import Artwork from '#lib/components/Artwork.svelte'
	import CollectionHero from '#lib/components/CollectionHero.svelte'
	import Header from '#lib/components/Header.svelte'
	import MenuButton from '#lib/components/MenuButton.svelte'
	import type { MenuActionItem, MenuItem } from '#lib/components/menu/types.ts'
	import { getPlaylistMenuItems } from '#lib/components/playlists/playlist-menu-items.ts'
	import TracksListContainer from '#lib/components/tracks/TracksListContainer.svelte'
	import {
		createTrackRowsSource,
		playlistEntryRows,
		type TrackRows,
		trackIdRows,
	} from '#lib/components/tracks/track-rows.svelte.ts'
	import type { TrackRowLocator } from '#lib/components/tracks/use-track-menu-items.ts'
	import type { Playlist } from '#lib/db/entities.ts'
	import { initPageQueries } from '#lib/db/query/page-query.svelte.ts'
	import { createQuery } from '#lib/db/query/query.ts'
	import { formatDuration } from '#lib/helpers/utils/format-duration.ts'
	import {
		createManagedArtwork,
		getAlbumManagedArtworkSource,
		getTrackManagedArtworkSource,
	} from '#lib/library/artwork/managed-artwork.svelte.ts'
	import { formatArtists, formatNameOrUnknown, knownOrUndefined } from '#lib/library/format.ts'
	import { getTracksDuration } from '#lib/library/get/ids.ts'
	import type { AlbumData, TrackData } from '#lib/library/get/value.ts'
	import { createTrackQuery } from '#lib/library/get/value-queries.ts'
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
			// Albums have a button for it.
			...(slug === 'artists'
				? [
						{
							label: m.libraryAddToPlaylist(),
							action: () => {
								dialogs.openDialog('addToPlaylist', rows.trackIds())
							},
						},
					]
				: []),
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

	const headerMenuItems = $derived<MenuItem[]>([
		...playMenuItems,
		...(menuItems ? [{ separator: true } as const, ...menuItems] : []),
	])
	const hasHeader = $derived(!(isWideLayout.current && main.librarySplitLayoutEnabled))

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

	const durationQuery = createQuery({
		key: () => [slug, item.id, rows.count],
		fetcher: () => getTracksDuration(rows.trackIds()),
	})

	/** Playlists have no cover of their own, unless they were imported. */
	const firstTrackQuery = createTrackQuery(
		() => (slug === 'playlists' ? (rows.trackIds()[0] ?? 0) : 0),
		{ allowEmpty: true },
	)
	const firstTrack = $derived(firstTrackQuery.value)
	const trackArtworkSrc = createManagedArtwork(() =>
		getTrackManagedArtworkSource(firstTrack, 'large'),
	)
	const coverSrc = $derived(
		slug === 'playlists'
			? ((item as Playlist).source?.artworkUrl ?? trackArtworkSrc() ?? firstTrack?.artworkUrl)
			: (artworkSrc() ?? (item as AlbumData).artworkUrl),
	)

	const tracksSource = createTrackRowsSource(() => rows, {
		queueOrigin: () => queueOrigin,
	})
</script>

{#if hasHeader}
	<Header isOverlay>
		<MenuButton menuItems={() => headerMenuItems} />
	</Header>
{/if}

{#snippet artistNames()}
	{artists}
{/snippet}

{#snippet tracksList()}
	<TracksListContainer
		source={tracksSource}
		isNumbered={slug === 'albums'}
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
			menuItems={headerMenuItems}
			{hasHeader}
			onplay={(start) => player.playFrom(start, rows.trackIds(), queueOrigin)}
			tracks={tracksList}
		/>
	{:else}
		<div class="pb-5">
			<CollectionHero
				title={formatNameOrUnknown(item.name)}
				subtitle={artists ? artistNames : undefined}
				description={description || undefined}
				facts={[
					data.singularTitle(),
					slug === 'albums' && knownOrUndefined((item as AlbumData).year),
					m.libraryTracksCount({ count: rows.count }),
					Boolean(durationQuery.value) && formatDuration(durationQuery.value ?? 0),
				]}
				hasCover={coverSrc !== undefined}
				{coverSrc}
				canPlay={rows.count > 0}
				onplay={() => player.playFrom(0, rows.trackIds(), queueOrigin)}
				onshuffle={() => player.playFrom('shuffle', rows.trackIds(), queueOrigin)}
				save={{
					label: m.libraryAddToPlaylist(),
					icon: 'addPlaylist',
					action: () => dialogs.openDialog('addToPlaylist', rows.trackIds()),
				}}
				isBelowHeader={hasHeader}
				coverClass="-mx-4"
			>
				{#snippet cover()}
					{#if slug === 'albums'}
						<AnimatedArtwork
							artist={formatArtists((item as AlbumData).artists)}
							album={(item as AlbumData).name}
							src={coverSrc}
							alt={item.name}
							fallbackIcon="album"
							class="size-full"
						/>
					{:else}
						<Artwork
							src={coverSrc}
							fallbackIcon={isFavoritesView ? 'favorite' : 'playlist'}
							class="size-full"
						/>
					{/if}
				{/snippet}
				{#snippet actions()}
					{#if !hasHeader}
						<MenuButton menuItems={() => headerMenuItems} />
					{/if}
				{/snippet}
			</CollectionHero>
		</div>

		{#if slug === 'playlists' && isCatalogAvailable}
			<div class="pb-4">
				<PlaylistOnlineStatus playlistId={item.id} source={(item as Playlist).source} />
			</div>
		{/if}

		{@render tracksList()}
	{/if}
</div>
