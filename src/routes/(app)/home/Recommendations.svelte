<script lang="ts">
	import { resolve } from '$app/paths'
	import { getArtistHref } from '#lib/components/discovery/catalog-navigation.ts'
	import MediaCard from '#lib/components/discovery/MediaCard.svelte'
	import MediaShelf from '#lib/components/discovery/MediaShelf.svelte'
	import PageMessage from '#lib/components/discovery/PageMessage.svelte'
	import SongsPlaceholder from '#lib/components/discovery/SongsPlaceholder.svelte'
	import { SongsController } from '#lib/components/discovery/songs-controller.svelte.ts'
	import { discoveryHome } from '#lib/discovery/recommendations/home-state.svelte.ts'
	import HomeReleases from '../discovery/HomeReleases.svelte'
	import HomeSongs from '../discovery/HomeSongs.svelte'
	import ShowAllLink from './ShowAllLink.svelte'

	/** A taste of what Discover has to offer, everything else stays there. */
	const LISTED_SONGS = 8

	const home = $derived(discoveryHome.home)
	const madeForYou = $derived(home?.madeForYou.slice(0, LISTED_SONGS) ?? [])
	const trending = $derived(
		madeForYou.length === 0 ? (home?.trending.slice(0, LISTED_SONGS) ?? []) : [],
	)
	const store = new SongsController(usePlayer(), () => [...madeForYou, ...trending])
</script>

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
		songs={madeForYou}
		{store}
		layout="list"
	>
		{#snippet actions()}
			<ShowAllLink href={resolve('/(app)/discovery')} section={m.discoveryMadeForYou()} />
		{/snippet}
	</HomeSongs>
	<HomeSongs title={m.discoveryTopTen()} songs={trending} {store} layout="list" />
	<HomeReleases title={m.discoveryNewReleases()} releases={home.newReleases} />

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
{:else if discoveryHome.error && navigator.onLine}
	<PageMessage
		icon="compass"
		message={m.discoveryErrorRecommendations()}
		onretry={discoveryHome.refresh}
	/>
{:else if discoveryHome.loading}
	<SongsPlaceholder />
{/if}
