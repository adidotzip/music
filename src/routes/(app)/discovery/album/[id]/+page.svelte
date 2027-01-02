<script lang="ts">
	import CollectionView from '#lib/components/discovery/CollectionView.svelte'
	import { getArtistHref } from '#lib/components/discovery/catalog-navigation.ts'
	import DiscoveryPage from '#lib/components/discovery/DiscoveryPage.svelte'
	import PageMessage from '#lib/components/discovery/PageMessage.svelte'
	import ProfilePlaceholder from '#lib/components/discovery/ProfilePlaceholder.svelte'
	import { getReleaseKindLabel } from '#lib/components/discovery/release-label.ts'
	import { RemoteResource } from '#lib/components/discovery/remote-resource.svelte.ts'
	import { saveAsPlaylistWithFeedback } from '#lib/components/discovery/save-collection.ts'
	import { getQueueMenuItems } from '#lib/components/discovery/song-menu-items.ts'
	import { SongsController } from '#lib/components/discovery/songs-controller.svelte.ts'
	import MenuButton from '#lib/components/MenuButton.svelte'
	import { getAlbumDetails } from '#lib/discovery/catalog.ts'

	const { data } = $props()

	const resource = new RemoteResource(() => data.id, getAlbumDetails)
	const album = $derived(resource.value)
	const store = new SongsController(usePlayer(), () => album?.songs ?? [])

	let savedAlbumId = $state<string>()
	const isSaved = $derived(savedAlbumId === album?.id)

	const save = async () => {
		if (!album) {
			return
		}

		const { id, title, songs } = album
		savedAlbumId = id
		const artists = album.artists.map(({ name }) => name).join(', ')
		if (!(await saveAsPlaylistWithFeedback(title, artists, songs)) && savedAlbumId === id) {
			savedAlbumId = undefined
		}
	}
</script>

<DiscoveryPage title={album?.title ?? m.album()} isHeaderOverlay={!resource.error}>
	{#snippet headerActions()}
		{#if album}
			<MenuButton menuItems={() => getQueueMenuItems(album.songs, album.title, store)} />
		{/if}
	{/snippet}
	{#if album}
		<CollectionView
			kind={[getReleaseKindLabel(album.kind), album.year].filter(Boolean).join(' · ')}
			title={album.title}
			image={album.thumbnail}
			description={album.description}
			songs={album.songs}
			isNumbered
			{store}
			origin={{ type: 'album', name: album.title }}
			save={{
				label: isSaved ? m.playlistSaved() : m.playlistSaveAs(),
				icon: isSaved ? 'check' : 'addPlaylist',
				disabled: isSaved,
				action: () => void save(),
			}}
		>
			{#snippet subtitle()}
				{#each album.artists as artist, index (`${artist.id}-${artist.name}`)}
					{index > 0 ? ', ' : ''}
					{#if artist.id}
						<a href={getArtistHref(artist.id)} class="interactable rounded-sm text-primary">
							{artist.name}
						</a>
					{:else}
						{artist.name}
					{/if}
				{/each}
			{/snippet}
		</CollectionView>
	{:else if resource.error}
		<PageMessage icon="album" message={m.catalogLoadError()} onretry={resource.retry} />
	{:else}
		<ProfilePlaceholder isCentered />
	{/if}
</DiscoveryPage>
