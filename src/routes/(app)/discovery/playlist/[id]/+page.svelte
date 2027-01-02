<script lang="ts">
	import CollectionView from '#lib/components/discovery/CollectionView.svelte'
	import DiscoveryPage from '#lib/components/discovery/DiscoveryPage.svelte'
	import PageMessage from '#lib/components/discovery/PageMessage.svelte'
	import ProfilePlaceholder from '#lib/components/discovery/ProfilePlaceholder.svelte'
	import { RemoteResource } from '#lib/components/discovery/remote-resource.svelte.ts'
	import { importPlaylistWithFeedback } from '#lib/components/discovery/save-collection.ts'
	import { getQueueMenuItems } from '#lib/components/discovery/song-menu-items.ts'
	import { SongsController } from '#lib/components/discovery/songs-controller.svelte.ts'
	import MenuButton from '#lib/components/MenuButton.svelte'
	import { getPlaylistPreview } from '#lib/discovery/catalog.ts'
	import { formatProgress, playlistImports } from '#lib/discovery/playlist-imports.svelte.ts'

	const { data } = $props()

	const resource = new RemoteResource(() => data.id, getPlaylistPreview)
	const playlist = $derived(resource.value)
	const store = new SongsController(usePlayer(), () => playlist?.songs ?? [])
	const progress = $derived(playlistImports.getProgress(data.id))
	const songCount = $derived(playlist?.trackCount ?? undefined)
</script>

<DiscoveryPage title={playlist?.title || m.playlist()} isHeaderOverlay={!resource.error}>
	{#snippet headerActions()}
		{#if playlist}
			<MenuButton menuItems={() => getQueueMenuItems(playlist.songs, playlist.title, store)} />
		{/if}
	{/snippet}
	{#if playlist}
		<CollectionView
			kind={m.playlist()}
			title={playlist.title || m.youtubePlaylistDefaultName()}
			image={playlist.thumbnail}
			description={playlist.description}
			{songCount}
			songs={playlist.songs}
			{store}
			origin={{ type: 'playlist', name: playlist.title }}
			save={progress
				? {
						label: m.libraryCancel(),
						status: formatProgress(progress),
						icon: 'close',
						action: () => playlistImports.cancel(data.id),
					}
				: {
						label: m.playlistAddToLibrary(),
						icon: 'addPlaylist',
						action: () => void importPlaylistWithFeedback(data.id),
					}}
		/>
		{#if playlist.continuation}
			<p class="text-center text-body-md text-onSurfaceVariant">{m.playlistPreviewHint()}</p>
		{/if}
	{:else if resource.error}
		<PageMessage icon="playlist" message={m.catalogLoadError()} onretry={resource.retry} />
	{:else}
		<ProfilePlaceholder isCentered />
	{/if}
</DiscoveryPage>
