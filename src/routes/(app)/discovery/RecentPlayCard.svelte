<script lang="ts">
	import MediaCard from '#lib/components/discovery/MediaCard.svelte'
	import { songFromSnapshot } from '#lib/discovery/song.ts'
	import {
		createManagedArtwork,
		getTrackManagedArtworkSource,
	} from '#lib/library/artwork/managed-artwork.svelte.ts'
	import { formatArtists } from '#lib/library/format.ts'
	import type { RecentPlay } from '#lib/library/play-history-actions.ts'

	const { play }: { play: RecentPlay } = $props()

	const player = usePlayer()
	const track = $derived(play.track)
	const snapshot = $derived(play.entry.snapshot)
	const storedArtwork = createManagedArtwork(() => getTrackManagedArtworkSource(track, 'medium'))

	const start = () => {
		const song = snapshot && songFromSnapshot(snapshot)
		if (track) {
			player.playFrom(0, [track.id])
		} else if (song) {
			player.playDiscoverySong(song)
		}
	}
</script>

<MediaCard
	title={track?.name ?? snapshot?.name ?? ''}
	subtitle={track ? formatArtists(track.artists) : snapshot?.artist}
	image={storedArtwork() ?? track?.artworkUrl ?? snapshot?.artworkUrl ?? ''}
	fallbackIcon="musicNote"
	onplay={start}
/>
