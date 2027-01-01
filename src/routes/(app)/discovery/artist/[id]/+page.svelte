<script lang="ts">
	import ArtistHero from '#lib/components/discovery/ArtistHero.svelte'
	import ArtistSections from '#lib/components/discovery/ArtistSections.svelte'
	import { getRadioStarter } from '#lib/components/discovery/artist-radio.ts'
	import DiscoveryPage from '#lib/components/discovery/DiscoveryPage.svelte'
	import PageMessage from '#lib/components/discovery/PageMessage.svelte'
	import ProfilePlaceholder from '#lib/components/discovery/ProfilePlaceholder.svelte'
	import { RemoteResource } from '#lib/components/discovery/remote-resource.svelte.ts'
	import { getQueueMenuItems } from '#lib/components/discovery/song-menu-items.ts'
	import { SongsController } from '#lib/components/discovery/songs-controller.svelte.ts'
	import MenuButton from '#lib/components/MenuButton.svelte'
	import { getArtistProfile } from '#lib/discovery/catalog.ts'
	import type { DiscoverySong } from '#lib/discovery/song.ts'
	import { isMobile } from '#lib/platform/ua.ts'
	import type { QueueOrigin } from '#lib/stores/player/queue.svelte.ts'

	const { data } = $props()

	const artist = new RemoteResource(() => data.id, getArtistProfile)
	const profile = $derived(artist.value)

	let allSongs = $state.raw<{ artistId: string; songs: DiscoverySong[] }>()
	const songs = $derived(
		(allSongs?.artistId === profile?.id && allSongs?.songs) || (profile?.songs ?? []),
	)
	const store = new SongsController(usePlayer(), () => songs)
	const origin: QueueOrigin = $derived({ type: 'artist', name: profile?.name ?? '' })
</script>

<DiscoveryPage title={profile?.name ?? m.artist()} isHeaderOverlay={Boolean(profile)}>
	{#snippet headerActions()}
		{#if profile && songs.length > 0}
			<MenuButton menuItems={() => getQueueMenuItems(songs, profile.name, store)} />
		{/if}
	{/snippet}

	{#if profile}
		{#key profile.id}
			<ArtistHero
				name={profile.name}
				image={profile.thumbnail}
				banner={profile.banner}
				isVerified={profile.isVerified}
				facts={[
					profile.monthlyListeners,
					profile.subscribers && m.artistSubscribers({ count: profile.subscribers }),
				]}
				description={profile.description}
				canPlay={songs.length > 0}
				onplay={() => void store.playList(songs, 0, origin)}
				onshuffle={() => void store.playList(songs, 'shuffle', origin)}
				onradio={getRadioStarter(songs, store)}
				isBelowHeader
				pictureClass={['-mr-4 sm:-mr-8', isMobile() && 'max-sm:-ml-4']}
			/>
			{#if store.error}
				<p
					class="rounded-2xl bg-errorContainer px-4 py-3 text-body-md text-onErrorContainer"
					role="status"
				>
					{store.error}
				</p>
			{/if}
			<ArtistSections
				{profile}
				{songs}
				{store}
				onsongsload={(loaded) => (allSongs = { artistId: profile.id, songs: loaded })}
			/>
		{/key}
	{:else if artist.error}
		<PageMessage icon="person" message={m.catalogLoadError()} onretry={artist.retry} />
	{:else}
		<ProfilePlaceholder />
	{/if}
</DiscoveryPage>
