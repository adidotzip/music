<script lang="ts" module>
	import { type ArtistProfile, findArtist, getArtistProfile } from '#lib/discovery/catalog.ts'

	const loadProfile = async (artistName: string): Promise<ArtistProfile | null> => {
		const artist = await findArtist(artistName)

		return artist && getArtistProfile(artist.id)
	}
</script>

<script lang="ts">
	import { online } from 'svelte/reactivity/window'
	import ConnectedButtons from '#lib/components/ConnectedButtons.svelte'
	import ArtistHero from '#lib/components/discovery/ArtistHero.svelte'
	import ArtistSections from '#lib/components/discovery/ArtistSections.svelte'
	import { getRadioStarter } from '#lib/components/discovery/artist-radio.ts'
	import { RemoteResource } from '#lib/components/discovery/remote-resource.svelte.ts'
	import { SongsController } from '#lib/components/discovery/songs-controller.svelte.ts'
	import LibraryGridItem from '#lib/components/library-grid/LibraryGridItem.svelte'
	import MenuButton from '#lib/components/MenuButton.svelte'
	import type { MenuItem } from '#lib/components/menu/types.ts'
	import type { DiscoverySong } from '#lib/discovery/song.ts'
	import { formatArtists, formatNameOrUnknown, knownOrUndefined } from '#lib/library/format.ts'
	import { hasOnlineCatalog } from '#lib/platform/desktop.ts'

	interface Props {
		/** Name as stored in the library. */
		name: string
		trackCount: number
		albumIds: readonly number[]
		menuItems: MenuItem[] | null
		/** The page shows its header, which then holds the menu. */
		hasHeader: boolean
		onplay: (start: 0 | 'shuffle') => void
		tracks: Snippet
	}

	const { name, trackCount, albumIds, menuItems, hasHeader, onplay, tracks }: Props = $props()

	const isCatalogAvailable = hasOnlineCatalog()

	const catalog = new RemoteResource(
		() => (isCatalogAvailable ? knownOrUndefined(name) : undefined),
		loadProfile,
	)
	const profile = $derived(catalog.value)

	let allSongs = $state.raw<{ artistId: string; songs: DiscoverySong[] }>()
	const songs = $derived(
		(allSongs?.artistId === profile?.id && allSongs?.songs) || (profile?.songs ?? []),
	)
	const store = new SongsController(usePlayer(), () => songs)

	let view = $state<'profile' | 'library'>('profile')
	const isProfileShown = $derived(Boolean(profile) && view === 'profile')
	const views = $derived([
		{ value: 'profile', label: m.artistOverview() },
		{ value: 'library', label: `${m.artistInLibrary()} · ${trackCount}` },
	] as const)
</script>

<div class="flex flex-col gap-6 pb-5">
	<ArtistHero
		name={formatNameOrUnknown(name)}
		image={profile?.thumbnail}
		banner={profile?.banner}
		isVerified={profile?.isVerified}
		facts={[
			profile?.monthlyListeners,
			profile?.subscribers && m.artistSubscribers({ count: profile.subscribers }),
			!profile && m.libraryTracksCount({ count: trackCount }),
		]}
		description={profile?.description}
		canPlay={trackCount > 0}
		onplay={() => onplay(0)}
		onshuffle={() => onplay('shuffle')}
		onradio={getRadioStarter(songs, store)}
		isBelowHeader={hasHeader}
		pictureClass={['-mx-4', !hasHeader && 'rounded-t-3xl']}
	>
		{#snippet actions()}
			{#if menuItems && !hasHeader}
				<MenuButton tooltip={m.more()} {menuItems} />
			{/if}
		{/snippet}
	</ArtistHero>

	{#if profile && online.current === false}
		<p class="text-body-md text-onSurfaceVariant" role="status">{m.offlineSavedDetails()}</p>
	{/if}

	{#if profile}
		<ConnectedButtons
			label={m.artistViews()}
			items={views}
			bind:value={view}
			class="w-fit max-w-full"
		/>
	{/if}

	{#if store.error}
		<p
			class="rounded-2xl bg-errorContainer px-4 py-3 text-body-md text-onErrorContainer"
			role="status"
		>
			{store.error}
		</p>
	{/if}

	{#if profile && isProfileShown}
		<ArtistSections
			{profile}
			{songs}
			{store}
			onsongsload={(loaded) => (allSongs = { artistId: profile.id, songs: loaded })}
		/>
	{:else}
		{#if albumIds.length > 0}
			<section class="flex flex-col gap-3" aria-labelledby="library-albums-heading">
				<h2 id="library-albums-heading" class="text-title-lg font-semibold text-onSurface">
					{m.albums()}
				</h2>
				<div class="album-grid grid gap-2" role="list">
					{#each albumIds as albumId (albumId)}
						<LibraryGridItem type="albums" itemId={albumId} class="" style="">
							{#snippet children(album)}
								<div class="truncate text-onSurface">{formatNameOrUnknown(album.name)}</div>
								<div class="truncate">{formatArtists(album.artists)}</div>
							{/snippet}
						</LibraryGridItem>
					{/each}
				</div>
			</section>
		{/if}

		<section class="flex flex-col gap-3" aria-labelledby="library-tracks-heading">
			<h2 id="library-tracks-heading" class="text-title-lg font-semibold text-onSurface">
				{m.tracks()}
			</h2>
			{@render tracks()}
		</section>
	{/if}
</div>

<style lang="postcss">
	@reference '../../../../../app.css';

	.album-grid {
		grid-template-columns: repeat(auto-fill, minmax(--spacing(36), 1fr));
	}
</style>
