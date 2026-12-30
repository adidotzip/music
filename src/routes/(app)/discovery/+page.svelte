<script lang="ts">
	import { onMount } from 'svelte'
	import Button from '#lib/components/Button.svelte'
	import ArtistResult from '#lib/components/discovery/ArtistResult.svelte'
	import SongList from '#lib/components/discovery/SongList.svelte'
	import SongsPlaceholder from '#lib/components/discovery/SongsPlaceholder.svelte'
	import IconButton from '#lib/components/IconButton.svelte'
	import LibraryNavigation from '#lib/components/LibraryNavigation.svelte'
	import { discoveryHome } from '#lib/discovery/recommendations/home-state.svelte.ts'
	import { isMobile } from '#lib/platform/ua.ts'
	import { FOR_YOU_CATEGORY, getCategoryLabel } from './categories.ts'
	import type { DiscoverySearchKind } from './discovery-store.svelte.ts'
	import { DiscoveryStore } from './discovery-store.svelte.ts'
	import FeaturedSong from './FeaturedSong.svelte'
	import HomeView from './HomeView.svelte'
	import SearchEntityCard from './SearchEntityCard.svelte'
	import ViewSwitcher from './ViewSwitcher.svelte'

	const store = new DiscoveryStore(usePlayer())
	onMount(() => store.mount())

	let searchTerm = $state(store.query)
	$effect(() => {
		searchTerm = store.query
	})

	const isDiscoverTab = $derived(store.activeTab === 'discover')
	const entityKind = $derived(store.searchKind === 'songs' ? undefined : store.searchKind)
	const entitySearch = $derived(isDiscoverTab && store.query && entityKind !== undefined)
	const featuredSong = $derived(isDiscoverTab && store.category ? store.songs[0] : undefined)
	const listSongs = $derived(featuredSong ? store.songs.slice(1) : store.songs)
	const isLoading = $derived(store.isHome ? discoveryHome.loading : store.isLoading)

	const VISIBLE_SONGS_STEP = 100
	let visibleSongs = $state(VISIBLE_SONGS_STEP)

	// The profile answers a search for songs or artists, but not one for albums.
	const queriedArtist = $derived(
		isDiscoverTab && (store.searchKind === 'songs' || store.searchKind === 'artists')
			? store.queriedArtist
			: null,
	)
	const shownEntities = $derived(
		queriedArtist ? store.entities.filter(({ id }) => id !== queriedArtist.id) : store.entities,
	)
	const searchKinds: { kind: DiscoverySearchKind; label: () => string }[] = [
		{ kind: 'songs', label: m.discoverySearchSongs },
		{ kind: 'artists', label: m.discoverySearchArtists },
		{ kind: 'albums', label: m.discoverySearchAlbums },
		{ kind: 'playlists', label: m.discoverySearchPlaylists },
	]
	const heading = $derived.by(() => {
		if (!isDiscoverTab) {
			return m.discoverySavedTab()
		}

		if (entitySearch) {
			return m.discoveryTopResults()
		}

		return store.category ? getCategoryLabel(store.category) : m.discoveryTopResults()
	})

	const submitSearch = () => store.search(searchTerm)
</script>

<svelte:head>
	<title>{m.discoveryTitle()} • {m.appName()}</title>
	<meta name="description" content={m.discoveryPageDescription()}>
</svelte:head>

<LibraryNavigation variant="rail" activeSlug="discovery" layoutMode="list" isWideLayout={false} />

<main
	class={[
		'mx-auto flex w-full max-w-(--app-max-content-width) grow flex-col px-4 pt-(--safe-area-inset-top) pb-[calc(var(--bottom-overlay-height)+3rem)] sm:pr-8',
		// The navigation rail moves to the bottom on handheld devices only.
		isMobile() ? 'sm:pl-24' : 'pl-20 sm:pl-24',
	]}
>
	<header class="flex flex-col gap-5 pt-5 pb-6 sm:pt-8">
		<div class="flex flex-wrap items-center gap-3">
			<h1 class="text-headline-lg font-semibold tracking-tight text-onSurface">
				{m.discoveryTitle()}
			</h1>
			{#if !store.isOnline}
				<span
					class="rounded-full bg-errorContainer px-3 py-1 text-label-sm font-medium text-onErrorContainer"
				>
					{m.discoveryOffline()}
				</span>
			{/if}
		</div>

		<form
			class="flex w-full max-w-2xl items-center gap-2 rounded-full bg-surfaceContainerHigh px-2 transition-colors focus-within:bg-surfaceContainerHighest has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-primary"
			onsubmit={(event) => {
				event.preventDefault()
				submitSearch()
			}}
		>
			<IconButton
				icon="magnify"
				tooltip={m.discoverySearchPlaceholder()}
				ariaLabel={m.librarySearch()}
				onclick={submitSearch}
			/>
			<input
				bind:value={searchTerm}
				type="search"
				name="search"
				placeholder={m.discoverySearchPlaceholder()}
				aria-label={m.discoverySearchPlaceholder()}
				class="h-12 min-w-0 flex-1 bg-transparent pr-3 text-body-md text-onSurface placeholder:text-onSurface/54 outline-none!"
			>
		</form>

		<ViewSwitcher {store} />
		{#if store.query && isDiscoverTab}
			<div class="flex flex-wrap gap-2" role="group" aria-label={m.discoveryViews()}>
				{#each searchKinds as { kind, label } (kind)}
					<button
						type="button"
						aria-pressed={store.searchKind === kind}
						class={[
							'interactable rounded-full px-4 py-2 text-label-lg font-medium transition-colors',
							store.searchKind === kind
								? 'bg-primaryContainer text-onPrimaryContainer'
								: 'bg-surfaceContainerLow text-onSurfaceVariant hover:bg-surfaceContainerHigh',
						]}
						onclick={() => store.selectSearchKind(kind)}
					>
						{label()}
					</button>
				{/each}
			</div>
		{/if}
	</header>

	{#if !store.isOnline}
		<div
			class="mb-5 flex items-center justify-between gap-4 rounded-3xl bg-surfaceContainerLow px-5 py-4 text-body-md text-onSurfaceVariant"
			role="status"
		>
			<span>{m.discoveryOfflineMessage()}</span>
			{#if isDiscoverTab}
				<Button kind="toned" onclick={store.showSaved}>{m.discoverySavedTab()}</Button>
			{/if}
		</div>
	{/if}

	<section aria-labelledby="discovery-section-heading" class="flex flex-col gap-5">
		<div class="flex items-center justify-between gap-3">
			<h2 id="discovery-section-heading" class="text-title-lg font-semibold text-onSurface">
				{heading}
			</h2>

			{#if isDiscoverTab}
				<div class="flex items-center gap-1">
					<IconButton
						icon="restore"
						tooltip={m.discoveryRefresh()}
						disabled={!store.isOnline || isLoading}
						onclick={store.refresh}
					/>
					{#if !store.category}
						<Button kind="flat" onclick={() => store.selectCategory(FOR_YOU_CATEGORY)}>
							{m.discoveryClearSearch()}
						</Button>
					{/if}
				</div>
			{/if}
		</div>

		{#if store.isHome}
			<HomeView />
		{:else if entitySearch && entityKind}
			{#if queriedArtist}
				<ArtistResult profile={queriedArtist} {store} />
			{/if}
			{#if store.entities.length > 0}
				<div
					class={[
						'grid',
						entityKind === 'playlists' ? 'grid-cols-1 gap-3 xl:grid-cols-2' : 'entity-grid gap-2',
					]}
					role="list"
				>
					{#each shownEntities as entity (entity.id)}
						<div role="listitem" class="min-w-0">
							<SearchEntityCard {entity} kind={entityKind} />
						</div>
					{/each}
				</div>
			{:else if store.isLoading}
				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-hidden="true">
					{#each [1, 2, 3] as item (item)}
						<div class="h-48 animate-pulse rounded-3xl bg-surfaceContainerLow"></div>
					{/each}
				</div>
			{/if}
		{:else if store.songs.length > 0 || queriedArtist}
			{#if queriedArtist}
				<ArtistResult profile={queriedArtist} {store} />
			{/if}
			{#if featuredSong}
				<FeaturedSong song={featuredSong} {store} />
			{/if}

			<SongList
				songs={listSongs.slice(0, visibleSongs)}
				{store}
				firstPosition={featuredSong ? 2 : 1}
			/>
			{#if listSongs.length > visibleSongs}
				<Button
					kind="toned"
					class="self-center"
					onclick={() => (visibleSongs += VISIBLE_SONGS_STEP)}
				>
					{m.showMore()}
				</Button>
			{/if}
		{:else if store.isLoading}
			<SongsPlaceholder />
		{:else if !(isDiscoverTab || store.error)}
			<div class="rounded-3xl bg-surfaceContainerLow p-6 text-body-md text-onSurfaceVariant">
				{m.discoveryEmptySaved()}
			</div>
		{/if}
	</section>

	{#if store.error}
		<div
			class="mt-4 flex flex-col items-start gap-3 rounded-2xl bg-errorContainer px-4 py-3 text-body-sm text-onErrorContainer"
			role="status"
		>
			<p>{store.error}</p>
			{#if store.isOnline && isDiscoverTab && store.songs.length === 0 && store.entities.length === 0}
				<Button kind="toned" onclick={store.refresh}>{m.discoveryRetry()}</Button>
			{/if}
		</div>
	{/if}
</main>

<style lang="postcss">
	@reference '../../../app.css';

	.entity-grid {
		grid-template-columns: repeat(auto-fill, minmax(--spacing(36), 1fr));
	}
</style>
