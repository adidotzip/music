<script lang="ts">
	import { resolve } from '$app/paths'
	import MediaCard from '#lib/components/discovery/MediaCard.svelte'
	import {
		createManagedArtwork,
		getAlbumManagedArtworkSource,
	} from '#lib/library/artwork/managed-artwork.svelte.ts'
	import { formatArtists } from '#lib/library/format.ts'
	import { createLibraryValueQuery } from '#lib/library/get/value-queries.ts'

	const { albumId }: { albumId: number } = $props()

	const query = createLibraryValueQuery(
		() => 'albums',
		() => albumId,
	)
	const album = $derived(query.value)
	const artwork = createManagedArtwork(() => getAlbumManagedArtworkSource(album))
</script>

<MediaCard
	title={album?.name ?? ''}
	subtitle={album && formatArtists(album.artists)}
	image={artwork() ?? album?.artworkUrl ?? ''}
	fallbackIcon="album"
	href={album &&
		resolve('/(app)/library/[[slug=libraryEntities]]/[uuid]', {
			slug: 'albums',
			uuid: album.uuid,
		})}
/>
