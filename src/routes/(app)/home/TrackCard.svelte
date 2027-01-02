<script lang="ts">
	import MediaCard from '#lib/components/discovery/MediaCard.svelte'
	import { useTrackMenuItems } from '#lib/components/tracks/use-track-menu-items.ts'
	import {
		createManagedArtwork,
		getTrackManagedArtworkSource,
	} from '#lib/library/artwork/managed-artwork.svelte.ts'
	import { formatArtists } from '#lib/library/format.ts'
	import { createTrackQuery } from '#lib/library/get/value-queries.ts'

	interface Props {
		trackId: number
		onplay: () => void
	}

	const { trackId, onplay }: Props = $props()

	const player = usePlayer()
	const menu = useMenu()
	const { getMenuItems } = useTrackMenuItems(
		() => null,
		() => ({}),
	)

	const query = createTrackQuery(() => trackId, { allowEmpty: true })
	const track = $derived(query.value)
	const artwork = createManagedArtwork(() => getTrackManagedArtworkSource(track, 'medium'))
	const isActive = $derived(player.activeTrack?.id === trackId)
</script>

<MediaCard
	title={track?.name ?? ''}
	subtitle={track && formatArtists(track.artists)}
	image={artwork() ?? track?.artworkUrl ?? ''}
	fallbackIcon="musicNote"
	{isActive}
	isPlaying={isActive && player.playing}
	onplay={() => {
		if (isActive) {
			player.togglePlay()
		} else {
			onplay()
		}
	}}
	oncontextmenu={(event) => {
		event.preventDefault()
		if (track) {
			menu.showFromEvent(event, getMenuItems(track, { index: 0, entryId: track.id }), {
				anchor: false,
				position: { top: event.y, left: event.x },
			})
		}
	}}
/>
