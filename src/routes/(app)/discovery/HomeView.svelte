<script lang="ts">
	import { onMount } from 'svelte'
	import { resolve } from '$app/paths'
	import { getArtistHref, getPlaylistHref } from '#lib/components/discovery/catalog-navigation.ts'
	import MediaCard from '#lib/components/discovery/MediaCard.svelte'
	import MediaShelf from '#lib/components/discovery/MediaShelf.svelte'
	import { getMixCover } from '#lib/components/discovery/mix-cover.ts'
	import PageMessage from '#lib/components/discovery/PageMessage.svelte'
	import SongsPlaceholder from '#lib/components/discovery/SongsPlaceholder.svelte'
	import { getQueueMenuItems } from '#lib/components/discovery/song-menu-items.ts'
	import { SongsController } from '#lib/components/discovery/songs-controller.svelte.ts'
	import { createQuery } from '#lib/db/query/query.ts'
	import { discoveryHome } from '#lib/discovery/recommendations/home-state.svelte.ts'
	import type { DiscoverySong } from '#lib/discovery/song.ts'
	import { dbGetRecentPlays } from '#lib/library/play-history-actions.ts'
	import HomeReleases from './HomeReleases.svelte'
	import HomeSongs from './HomeSongs.svelte'
	import RecentPlayCard from './RecentPlayCard.svelte'

	const RECENT_PLAYS = 12

	const menu = useMenu()

	const home = $derived(discoveryHome.home)
	const allSongs = $derived<DiscoverySong[]>(
		home
			? [
					...home.madeForYou,
					...home.basedOnListening,
					...home.similarToFavorites,
					...home.somethingNew,
					...home.trending,
				]
			: [],
	)
	const store = new SongsController(usePlayer(), () => allSongs)

	const recentPlays = createQuery({
		key: 'recent-plays',
		fetcher: () => dbGetRecentPlays(RECENT_PLAYS),
		onDatabaseChange: (changes, { refetch }) => {
			if (changes.some(({ storeName }) => storeName === 'playHistory')) {
				void refetch()
			}
		},
	})
	const recent = $derived(recentPlays.value ?? [])

	onMount(discoveryHome.mount)

	const showMixMenu = (event: MouseEvent, songs: readonly DiscoverySong[], title: string) => {
		event.preventDefault()
		const items = [
			{
				label: m.play(),
				action: () => void store.playList(songs, 0, { type: 'playlist', name: title }),
			},
			...getQueueMenuItems(songs, title, store),
		]
		menu.showFromEvent(event, items, {
			anchor: false,
			position: { top: event.y, left: event.x },
		})
	}

	const retryFailed = () => {
		if (discoveryHome.error) {
			discoveryHome.refresh()
		}
	}
</script>

<svelte:window ononline={retryFailed} />

<div class="flex flex-col gap-10">
	{#if store.error}
		<p
			class="rounded-2xl bg-errorContainer px-4 py-3 text-body-md text-onErrorContainer"
			role="status"
		>
			{store.error}
		</p>
	{/if}

	{#if home}
		<HomeSongs
			title={m.discoveryMadeForYou()}
			description={m.discoveryMadeForYouDescription()}
			songs={home.madeForYou}
			{store}
			layout="list"
		/>
	{/if}

	{#if recent.length > 0}
		<MediaShelf
			title={m.discoveryRecentlyPlayed()}
			items={recent}
			key={({ entry }) => String(entry.id)}
		>
			{#snippet item(play)}
				<RecentPlayCard {play} />
			{/snippet}
		</MediaShelf>
	{/if}

	{#if home}
		{#if home.mixes.length > 0}
			<MediaShelf
				title={m.discoveryMixes()}
				items={home.mixes}
				key={({ number }) => String(number)}
			>
				{#snippet item(mix)}
					{const title = $derived(m.discoveryMix({ number: mix.number }))}
					<MediaCard
						{title}
						subtitle={mix.artists.join(', ')}
						image={getMixCover(mix)}
						fallbackIcon="playlistMusic"
						href={resolve('/(app)/discovery/mix/[number]', { number: String(mix.number) })}
						oncontextmenu={(event) => showMixMenu(event, mix.songs, title)}
					/>
				{/snippet}
			</MediaShelf>
		{/if}

		<HomeSongs title={m.discoveryBasedOnListening()} songs={home.basedOnListening} {store} />
		<HomeReleases title={m.discoveryNewReleases()} releases={home.newReleases} />
		<HomeSongs title={m.discoverySimilarToFavorites()} songs={home.similarToFavorites} {store} />

		{#if home.artists.length > 0}
			<MediaShelf
				title={m.discoveryRecommendedArtists()}
				items={home.artists}
				key={({ id }) => id}
				shape="circle"
			>
				{#snippet item(artist)}
					<MediaCard
						title={artist.title}
						subtitle={artist.subtitle}
						image={artist.thumbnail}
						fallbackIcon="person"
						shape="circle"
						href={getArtistHref(artist.id)}
					/>
				{/snippet}
			</MediaShelf>
		{/if}

		<HomeReleases title={m.discoveryRecommendedAlbums()} releases={home.albums} />
		<HomeSongs
			title={m.discoverySomethingNew()}
			description={m.discoverySomethingNewDescription()}
			songs={home.somethingNew}
			{store}
		/>
		<HomeSongs title={m.discoveryTopTen()} songs={home.trending} {store} layout="list" />

		{#if home.playlists.length > 0}
			<MediaShelf
				title={m.discoveryRecommendedPlaylists()}
				items={home.playlists}
				key={({ id }) => id}
			>
				{#snippet item(playlist)}
					<MediaCard
						title={playlist.title}
						subtitle={playlist.subtitle}
						image={playlist.thumbnail}
						fallbackIcon="playlist"
						href={getPlaylistHref(playlist.id)}
					/>
				{/snippet}
			</MediaShelf>
		{/if}
	{:else if discoveryHome.error}
		<PageMessage
			icon="compass"
			message={m.discoveryErrorRecommendations()}
			onretry={discoveryHome.refresh}
		/>
	{:else}
		<SongsPlaceholder />
	{/if}
</div>
