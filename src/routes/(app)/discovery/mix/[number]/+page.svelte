<script lang="ts">
	import { onMount } from 'svelte'
	import CollectionView from '#lib/components/discovery/CollectionView.svelte'
	import DiscoveryPage from '#lib/components/discovery/DiscoveryPage.svelte'
	import { getMixCover } from '#lib/components/discovery/mix-cover.ts'
	import PageMessage from '#lib/components/discovery/PageMessage.svelte'
	import SongsPlaceholder from '#lib/components/discovery/SongsPlaceholder.svelte'
	import { saveAsPlaylistWithFeedback } from '#lib/components/discovery/save-collection.ts'
	import { getQueueMenuItems } from '#lib/components/discovery/song-menu-items.ts'
	import { SongsController } from '#lib/components/discovery/songs-controller.svelte.ts'
	import MenuButton from '#lib/components/MenuButton.svelte'
	import { discoveryHome } from '#lib/discovery/recommendations/home-state.svelte.ts'

	const { data } = $props()

	onMount(discoveryHome.mount)

	const mix = $derived(discoveryHome.home?.mixes.find(({ number }) => number === data.number))
	const store = new SongsController(usePlayer(), () => mix?.songs ?? [])
	const title = $derived(m.discoveryMix({ number: data.number }))

	let isSaved = $state(false)

	const save = async () => {
		if (mix) {
			isSaved = true
			isSaved = await saveAsPlaylistWithFeedback(title, mix.artists.join(', '), mix.songs)
		}
	}
</script>

<DiscoveryPage {title} activeSlug="home" isHeaderOverlay={Boolean(mix)}>
	{#snippet headerActions()}
		{#if mix}
			<MenuButton menuItems={() => getQueueMenuItems(mix.songs, title, store)} />
		{/if}
	{/snippet}
	{#if mix}
		<CollectionView
			kind={m.discoveryMixes()}
			{title}
			image={getMixCover(mix)}
			description={mix.artists.join(', ')}
			songs={mix.songs}
			{store}
			origin={{ type: 'playlist', name: title }}
			save={{
				label: isSaved ? m.playlistSaved() : m.playlistSaveAs(),
				icon: isSaved ? 'check' : 'addPlaylist',
				disabled: isSaved,
				action: () => void save(),
			}}
		/>
	{:else if discoveryHome.loading}
		<SongsPlaceholder />
	{:else}
		<PageMessage
			icon="playlistMusic"
			message={m.catalogLoadError()}
			onretry={discoveryHome.refresh}
		/>
	{/if}
</DiscoveryPage>
