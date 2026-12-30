<script lang="ts">
	import { onMount } from 'svelte'
	import CollectionView from '#lib/components/discovery/CollectionView.svelte'
	import DiscoveryPage from '#lib/components/discovery/DiscoveryPage.svelte'
	import PageMessage from '#lib/components/discovery/PageMessage.svelte'
	import SongsPlaceholder from '#lib/components/discovery/SongsPlaceholder.svelte'
	import { saveAsPlaylistWithFeedback } from '#lib/components/discovery/save-collection.ts'
	import { SongsController } from '#lib/components/discovery/songs-controller.svelte.ts'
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

<DiscoveryPage {title}>
	{#if mix}
		<CollectionView
			kind={m.discoveryMixes()}
			{title}
			image={mix.songs[0]?.artwork ?? ''}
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
