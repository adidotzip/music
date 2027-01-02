<script lang="ts">
	import { onMount } from 'svelte'
	import { getArtistHref, getPlaylistHref } from '#lib/components/discovery/catalog-navigation.ts'
	import MediaCard from '#lib/components/discovery/MediaCard.svelte'
	import MediaShelf from '#lib/components/discovery/MediaShelf.svelte'
	import PageMessage from '#lib/components/discovery/PageMessage.svelte'
	import SongsPlaceholder from '#lib/components/discovery/SongsPlaceholder.svelte'
	import { SongsController } from '#lib/components/discovery/songs-controller.svelte.ts'
	import { discoveryHome } from '#lib/discovery/recommendations/home-state.svelte.ts'
	import type { DiscoverySong } from '#lib/discovery/song.ts'
	import { appear } from '#lib/helpers/animations.ts'
	import HomeReleases from './HomeReleases.svelte'
	import HomeSongs from './HomeSongs.svelte'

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

	onMount(discoveryHome.mount)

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
		<div class="flex flex-col gap-10" in:appear={{ y: 12, duration: 300 }}>
			<HomeReleases title={m.discoveryNewReleases()} releases={home.newReleases} />
			<HomeSongs
				title={m.discoveryMadeForYou()}
				description={m.discoveryMadeForYouDescription()}
				songs={home.madeForYou}
				{store}
				layout="list"
			/>
			<HomeSongs title={m.discoveryTopTen()} songs={home.trending} {store} layout="list" />
			<HomeSongs title={m.discoveryBasedOnListening()} songs={home.basedOnListening} {store} />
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
		</div>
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
