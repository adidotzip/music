<script lang="ts">
	import { resolve } from '$app/paths'
	import MediaCard from '#lib/components/discovery/MediaCard.svelte'
	import {
		createManagedArtwork,
		getTrackManagedArtworkSource,
	} from '#lib/library/artwork/managed-artwork.svelte.ts'
	import type { RecentPlaylist } from '#lib/library/get/recent-items.ts'
	import { createLibraryValueQuery, createTrackQuery } from '#lib/library/get/value-queries.ts'

	const { id, trackCount, firstTrackId }: RecentPlaylist = $props()

	const query = createLibraryValueQuery(
		() => 'playlists',
		() => id,
	)
	const playlist = $derived(query.value)
	const ownCover = $derived(playlist?.source?.artworkUrl)
	const firstTrackQuery = createTrackQuery(() => firstTrackId ?? 0, { allowEmpty: true })
	const firstTrack = $derived(firstTrackQuery.value)
	const artwork = createManagedArtwork(() =>
		ownCover ? undefined : getTrackManagedArtworkSource(firstTrack, 'medium'),
	)
</script>

<MediaCard
	title={playlist?.name ?? ''}
	subtitle={m.libraryTracksCount({ count: trackCount })}
	image={ownCover ?? artwork() ?? firstTrack?.artworkUrl ?? ''}
	fallbackIcon="playlist"
	href={playlist &&
		resolve('/(app)/library/[[slug=libraryEntities]]/[uuid]', {
			slug: 'playlists',
			uuid: playlist.uuid,
		})}
/>
