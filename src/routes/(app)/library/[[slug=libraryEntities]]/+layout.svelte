<script lang="ts" module>
	import { goto, snapshot } from '$app/navigation'
	import { resolve } from '$app/paths'
	import { page } from '$app/state'
	import type { RouteId } from '$app/types'
	import AlbumsListContainer from '#lib/components/AlbumsListContainer.svelte'
	import ArtistListContainer from '#lib/components/ArtistListContainer.svelte'
	import Button from '#lib/components/Button.svelte'
	import ConnectedButtons from '#lib/components/ConnectedButtons.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import LibraryNavigation from '#lib/components/LibraryNavigation.svelte'
	import ListDetailsLayout from '#lib/components/ListDetailsLayout.svelte'
	import { SEARCH_HASH } from '#lib/components/mobile-destination.ts'
	import PlaylistListContainer from '#lib/components/playlists/PlaylistListContainer.svelte'
	import { getPlaylistMenuItems } from '#lib/components/playlists/playlist-menu-items.ts'
	import TracksListContainer from '#lib/components/tracks/TracksListContainer.svelte'
	import { createTrackRowsSource, trackIdRows } from '#lib/components/tracks/track-rows.svelte.ts'
	import { initPageQueries } from '#lib/db/query/page-query.svelte.ts'
	import { FAVORITE_PLAYLIST_ID } from '#lib/library/playlists-actions.ts'
	import { isMobile } from '#lib/platform/ua.ts'
	import Search from './Search.svelte'
</script>

<script lang="ts">
	import { hasOnlineCatalog } from '#lib/platform/desktop.ts'

	const { data, children } = $props()

	initPageQueries(() => data)

	const main = useMainStore()
	const dialogs = useDialogsStore()

	const itemsIds = $derived(data.itemsIdsQuery.value)
	const slug = $derived(data.slug)
	/** Albums and artists can belong to songs that are only online. Playlists always have Favorites. */
	const isEmpty = $derived(
		slug === 'tracks'
			? data.tracksCountQuery.value === 0
			: slug !== 'playlists' && itemsIds.length === 0 && data.store.searchTerm.trim() === '',
	)
	const isHandHeldDevice = isMobile()
	/** The mobile navigation has one destination for all of them. */
	const collections = [
		{ value: 'tracks', label: m.tracks() },
		{ value: 'albums', label: m.albums() },
		{ value: 'artists', label: m.artists() },
		{ value: 'playlists', label: m.playlists() },
	] as const
	const canImportYouTubePlaylist = hasOnlineCatalog()

	// Only read on the tracks slug, where `itemsIds` are track ids.
	const allTracksRows = trackIdRows(() => itemsIds)
	const allTracksSource = createTrackRowsSource(() => allTracksRows, {
		queueOrigin: () => ({ type: 'tracks', name: m.tracks() }),
	})

	const isWideLayout = $derived(data.isWideLayout())
	const layoutMode = $derived(
		data.layoutMode(main.librarySplitLayoutEnabled, isWideLayout, page.params.uuid),
	)

	snapshot({
		capture: () => data.store.searchTerm,
		restore: (value) => {
			data.store.searchTerm = value
		},
	})
</script>

<LibraryNavigation activeSlug={slug} {layoutMode} {isWideLayout} />

<ListDetailsLayout mode={layoutMode} class="mx-auto w-full max-w-(--app-max-content-width) grow">
	{#snippet list(mode)}
		<div
			class={[isHandHeldDevice ? 'sm:pl-24' : 'pl-24', 'flex grow flex-col pt-(--safe-area-inset-top)']}
		>
			<div class={[mode === 'both' && 'w-100', 'flex grow flex-col px-4']}>
				<Search name={data.pluralTitle()} sortOptions={data.sortOptions} store={data.store} />

				{#if isHandHeldDevice && page.url.hash !== SEARCH_HASH}
					<div class="collections mb-4 overflow-x-auto sm:hidden">
						<ConnectedButtons
							label={m.library()}
							items={collections}
							value={slug}
							onchange={(collection) =>
								void goto(
									resolve('/(app)/library/[[slug=libraryEntities]]', { slug: collection }),
								)}
						/>
					</div>
				{/if}

				{#if slug === 'playlists'}
					<div class="mb-4 flex items-center justify-end gap-2">
						{#if canImportYouTubePlaylist}
							<Button
								kind="toned"
								class="min-w-0 grow"
								onclick={() => {
									dialogs.openDialog('importYouTubePlaylist')
								}}
							>
								<Icon type="playlist" />
								<span class="truncate">{m.youtubeImportTitle()}</span>
							</Button>
						{/if}
						<Button
							kind="outlined"
							class={['shrink-0', canImportYouTubePlaylist && 'size-10 px-0!']}
							tooltip={canImportYouTubePlaylist ? m.libraryNewPlaylist() : undefined}
							ariaLabel={m.libraryNewPlaylist()}
							onclick={() => {
								dialogs.openDialog('newPlaylist')
							}}
						>
							<Icon type="plus" />
							{#if !canImportYouTubePlaylist}
								{m.libraryNewPlaylist()}
							{/if}
						</Button>
					</div>
				{/if}

				{#if isEmpty}
					<div class="my-auto flex flex-col items-center text-center">
						<div class="mb-1 text-title-lg">{m.libraryEmpty()}</div>
						{m.libraryStartByAdding()}
						<Button as="a" href={resolve('/(app)/settings')} class="mt-4">
							<Icon type="plus" />
							{m.libraryImportTracks()}
						</Button>
					</div>
				{:else}
					<div class={['flex w-full grow flex-col']}>
						{#if itemsIds.length === 0}
							<div class="relative m-auto flex flex-col items-center text-center">
								<Icon type="magnify" class="my-auto size-35 opacity-54" />

								<div class="text-body-lg">
									{m.libraryNoResults()}
								</div>
								<div>
									{m.libraryNoResultsExplanation()}
								</div>
							</div>
						{:else if slug === 'tracks'}
							<TracksListContainer source={allTracksSource} />
						{:else if slug === 'albums'}
							<AlbumsListContainer items={itemsIds} />
						{:else if slug === 'artists'}
							<ArtistListContainer items={itemsIds} />
						{:else if slug === 'playlists'}
							<PlaylistListContainer
								items={itemsIds}
								menuItems={{
									disabled: (playlist) => playlist.id === FAVORITE_PLAYLIST_ID,
									items: (playlist) => getPlaylistMenuItems(dialogs, playlist),
								}}
								onItemClick={({ playlist }) => {
									const detailsViewId = '/(app)/library/[[slug=libraryEntities]]/[uuid]' satisfies RouteId
									const shouldReplace = page.route.id === detailsViewId

									void goto(resolve(detailsViewId, { slug: 'playlists', uuid: playlist.uuid }), {
										replace: shouldReplace,
									})
								}}
							/>
						{/if}
					</div>
				{/if}
			</div>
		</div>
	{/snippet}

	{#snippet details()}
		<div
			class={[
				'pointer-events-auto flex h-full flex-col rounded-3xl',
				layoutMode === 'both' && 'mx-4 mt-4 border border-primary/5 bg-surfaceContainer',
			]}
		>
			{#key page.url.pathname}
				{@render children()}
			{/key}
		</div>
	{/snippet}
</ListDetailsLayout>

<style lang="postcss">
	@reference '../../../../app.css';

	.collections {
		scrollbar-width: none;
		overscroll-behavior-x: contain;
	}

	/* Names are never cut off, where they do not fit the row scrolls. */
	.collections :global([role='radiogroup']) {
		grid-auto-columns: auto;
		min-width: max-content;
	}

	.collections :global([role='radiogroup'] label) {
		padding-inline: --spacing(3);
	}

	@media (width < --theme(--breakpoint-xs)) {
		.collections :global([role='radiogroup'] label) {
			padding-inline: --spacing(2);
		}
	}
</style>
