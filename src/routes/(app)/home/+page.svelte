<script lang="ts">
	import { online } from 'svelte/reactivity/window'
	import { resolve } from '$app/paths'
	import Button from '#lib/components/Button.svelte'
	import MediaShelf from '#lib/components/discovery/MediaShelf.svelte'
	import IconButton from '#lib/components/IconButton.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import LibraryNavigation from '#lib/components/LibraryNavigation.svelte'
	import { SEARCH_HASH } from '#lib/components/mobile-destination.ts'
	import { FAVORITE_PLAYLIST_UUID } from '#lib/db/entities.ts'
	import { initPageQueries } from '#lib/db/query/page-query.svelte.ts'
	import { discoveryHome } from '#lib/discovery/recommendations/home-state.svelte.ts'
	import type { RecentPlay } from '#lib/library/play-history-actions.ts'
	import { hasOnlineCatalog } from '#lib/platform/desktop.ts'
	import { isMobile } from '#lib/platform/ua.ts'
	import AlbumCard from './AlbumCard.svelte'
	import CategoryChips from './CategoryChips.svelte'
	import { getGreeting } from './greeting.ts'
	import Mixes from './Mixes.svelte'
	import PlaylistCard from './PlaylistCard.svelte'
	import RecentPlayCard from './RecentPlayCard.svelte'
	import ShowAllLink from './ShowAllLink.svelte'
	import SpeedDial from './SpeedDial.svelte'
	import TrackCard from './TrackCard.svelte'

	const { data } = $props()

	initPageQueries(() => data)

	const player = usePlayer()
	const isHandHeldDevice = isMobile()
	const isCatalogAvailable = hasOnlineCatalog()
	const greeting = getGreeting(new Date().getHours())

	const recent = $derived(data.listeningQuery.value?.recent ?? [])
	const frequent = $derived(data.listeningQuery.value?.frequent ?? [])
	const favoriteIds = $derived(data.favoritesQuery.value ?? [])
	const recentlyAdded = $derived(data.recentlyAddedQuery.value ?? [])
	const playlists = $derived(data.playlistsQuery.value ?? [])
	const hasStoredTracks = $derived(data.tracksCountQuery.value > 0)
	const isLibraryEmpty = $derived(
		!(hasStoredTracks || frequent.length > 0 || playlists.length > 0 || favoriteIds.length > 0),
	)

	const getTrackIds = (plays: readonly RecentPlay[]) =>
		plays.flatMap(({ track }) => (track ? [track.id] : []))
	const frequentTrackIds = $derived(getTrackIds(frequent))
	const recentTrackIds = $derived(getTrackIds(recent))
	const addedTrackIds = $derived(
		recentlyAdded.filter(({ type }) => type === 'tracks').map(({ id }) => id),
	)

	/** With a short history both sections would show the very same songs. */
	const isRecentShown = $derived(
		recent.some(({ entry }) => !frequent.some((play) => play.entry.id === entry.id)),
	)

	const playlistsHref = resolve('/(app)/library/[[slug=libraryEntities]]', { slug: 'playlists' })
	const tracksHref = resolve('/(app)/library/[[slug=libraryEntities]]', { slug: 'tracks' })
	const favoritesHref = resolve('/(app)/library/[[slug=libraryEntities]]/[uuid]', {
		slug: 'playlists',
		uuid: FAVORITE_PLAYLIST_UUID,
	})

	$effect(() => (isCatalogAvailable && !isLibraryEmpty ? untrack(discoveryHome.mount) : undefined))

	const retryFailed = () => {
		if (isCatalogAvailable && discoveryHome.error) {
			discoveryHome.refresh()
		}
	}
</script>

<svelte:head>
	<title>{m.navigationHome()} • {m.appName()}</title>
</svelte:head>

<svelte:window ononline={retryFailed} />

<LibraryNavigation activeSlug="home" layoutMode="list" isWideLayout={false} />

<main
	class={[
		'mx-auto flex w-full max-w-(--app-max-content-width) min-w-0 grow flex-col gap-8 px-4 pt-(--safe-area-inset-top) pb-[calc(var(--bottom-overlay-height)+3rem)] sm:gap-10 sm:pr-8',
		// The navigation rail moves to the bottom on handheld devices only.
		isHandHeldDevice ? 'sm:pl-28' : 'pl-24 sm:pl-28',
	]}
>
	<div class="flex flex-col gap-4 pt-5 sm:pt-8">
		<header class="flex min-h-11 items-center gap-1">
			<h1
				class="min-w-0 grow truncate text-headline-lg font-semibold tracking-tight text-onSurface"
			>
				{greeting}
			</h1>
			{#if online.current === false}
				<span
					class="shrink-0 rounded-full bg-surfaceContainerHigh px-3 py-1 text-label-md text-onSurfaceVariant"
					role="status"
				>
					{m.discoveryOffline()}
				</span>
			{/if}
			<!-- Phones have both in their navigation. -->
			<div class={['flex shrink-0 items-center', isHandHeldDevice && 'max-sm:hidden']}>
				<IconButton
					as="a"
					icon="magnify"
					tooltip={m.librarySearch()}
					href={`${tracksHref}${SEARCH_HASH}`}
				/>
				<IconButton
					as="a"
					icon="cogOutline"
					tooltip={m.settings()}
					href={resolve('/(app)/settings')}
				/>
			</div>
		</header>

		<CategoryChips />
	</div>

	{#if frequent.length > 0}
		<SpeedDial plays={frequent} trackIds={frequentTrackIds} canShuffle={hasStoredTracks} />
	{:else if isLibraryEmpty}
		<div class="my-auto flex flex-col items-center gap-1 py-10 text-center">
			<h2 class="text-title-lg">{m.libraryEmpty()}</h2>
			<p class="text-onSurfaceVariant">{m.libraryStartByAdding()}</p>
			<div class="mt-4 flex flex-wrap justify-center gap-2">
				<Button as="a" href={resolve('/(app)/settings')}>
					<Icon type="plus" />
					{m.libraryImportTracks()}
				</Button>
				{#if isCatalogAvailable}
					<Button as="a" kind="toned" href={resolve('/(app)/discovery')}>
						<Icon type="compass" />
						{m.discoveryTitle()}
					</Button>
				{/if}
			</div>
		</div>
	{/if}

	{#if isRecentShown}
		<MediaShelf
			title={m.discoveryRecentlyPlayed()}
			items={recent}
			key={({ entry }) => String(entry.id)}
		>
			{#snippet item(play)}
				<RecentPlayCard {play} trackIds={recentTrackIds} />
			{/snippet}
		</MediaShelf>
	{/if}

	{#if playlists.length > 0}
		<MediaShelf title={m.playlists()} items={playlists} key={({ id }) => String(id)}>
			{#snippet actions()}
				<ShowAllLink href={playlistsHref} section={m.playlists()} />
			{/snippet}
			{#snippet item(playlist)}
				<PlaylistCard {...playlist} />
			{/snippet}
		</MediaShelf>
	{/if}

	{#if favoriteIds.length > 0}
		<MediaShelf title={m.favorites()} items={favoriteIds} key={String}>
			{#snippet actions()}
				<ShowAllLink href={favoritesHref} section={m.favorites()} />
			{/snippet}
			{#snippet item(trackId, index)}
				<TrackCard
					{trackId}
					onplay={() =>
						player.playFrom(index, favoriteIds, { type: 'playlist', name: m.favorites() })}
				/>
			{/snippet}
		</MediaShelf>
	{/if}

	{#if recentlyAdded.length > 0}
		<MediaShelf
			title={m.homeRecentlyAdded()}
			items={recentlyAdded}
			key={({ type, id }) => `${type}:${id}`}
		>
			{#snippet item({ type, id })}
				{#if type === 'albums'}
					<AlbumCard albumId={id} />
				{:else}
					<TrackCard
						trackId={id}
						onplay={() => player.playFrom(addedTrackIds.indexOf(id), addedTrackIds)}
					/>
				{/if}
			{/snippet}
		</MediaShelf>
	{/if}

	<!-- The only recommendations here, because they are made of what the listener knows. -->
	{#if isCatalogAvailable && !isLibraryEmpty}
		<Mixes isExpected={frequent.length > 0} />
	{/if}
</main>
