<script lang="ts">
	import Button from '#lib/components/Button.svelte'
	import { getArtistReleases } from '#lib/discovery/catalog.ts'
	import type { InnerTubeRelease, InnerTubeReleaseShelf } from '#lib/discovery/innertube.ts'
	import { getAlbumHref } from './catalog-navigation.ts'
	import MediaCard from './MediaCard.svelte'
	import MediaShelf from './MediaShelf.svelte'
	import { getReleaseKindLabel } from './release-label.ts'

	interface Props {
		title: string
		shelf: InnerTubeReleaseShelf
	}

	const { title, shelf }: Props = $props()

	/** Shelves this short are complete at a glance, so there is nothing to expand. */
	const MIN_EXPANDABLE_ITEMS = 5

	let isExpanded = $state(false)
	let isLoading = $state(false)
	let allReleases = $state.raw<InnerTubeRelease[]>()

	const releases = $derived((isExpanded && allReleases) || shelf.items)
	const isExpandable = $derived(Boolean(shelf.more) || shelf.items.length > MIN_EXPANDABLE_ITEMS)

	const toggle = async () => {
		if (isExpanded || !shelf.more || allReleases) {
			isExpanded = !isExpanded

			return
		}

		isLoading = true
		try {
			const loaded = await getArtistReleases(shelf.more)
			// The shelf is a part of the full list, which is only empty if it was not understood.
			allReleases = loaded.length < shelf.items.length ? shelf.items : loaded
			isExpanded = true
		} catch (error) {
			console.warn('Failed to load the full discography', error)
			snackbar({ id: 'artist-releases', message: m.catalogLoadError() })
		} finally {
			isLoading = false
		}
	}
</script>

{#if shelf.items.length > 0}
	<MediaShelf
		isDeferred
		{title}
		items={releases}
		key={(release) => release.id}
		layout={isExpanded ? 'grid' : 'scroll'}
	>
		{#snippet actions()}
			{#if isExpandable}
				<Button kind="flat" class="shrink-0" disabled={isLoading} onclick={toggle}>
					{isExpanded ? m.showLess() : m.showAll()}
				</Button>
			{/if}
		{/snippet}
		{#snippet item(release)}
			<MediaCard
				title={release.title}
				subtitle={[release.year, getReleaseKindLabel(release.kind)].filter(Boolean).join(' · ')}
				image={release.thumbnail}
				fallbackIcon="album"
				href={getAlbumHref(release.id)}
			/>
		{/snippet}
	</MediaShelf>
{/if}
