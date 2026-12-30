<script lang="ts">
	import { getAlbumHref } from '#lib/components/discovery/catalog-navigation.ts'
	import MediaCard from '#lib/components/discovery/MediaCard.svelte'
	import MediaShelf from '#lib/components/discovery/MediaShelf.svelte'
	import type { HomeRelease } from '#lib/discovery/recommendations/home.ts'

	interface Props {
		title: string
		releases: readonly HomeRelease[]
	}

	const { title, releases }: Props = $props()
</script>

{#if releases.length > 0}
	<MediaShelf {title} items={releases} key={({ id }) => id}>
		{#snippet item(release)}
			<MediaCard
				title={release.title}
				subtitle={[release.artist, release.year].filter(Boolean).join(' · ')}
				image={release.thumbnail}
				fallbackIcon="album"
				href={getAlbumHref(release.id)}
			/>
		{/snippet}
	</MediaShelf>
{/if}
