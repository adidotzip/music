<script lang="ts">
	import Button from '#lib/components/Button.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import TracksListContainer from '#lib/components/tracks/TracksListContainer.svelte'
	import { createTrackRowsSource, trackIdRows } from '#lib/components/tracks/track-rows.svelte.ts'
	import { dbRemoveFromPlayHistory } from '#lib/library/play-history-actions.ts'
	import type { PlayHistoryEntry } from '#lib/library/types.ts'
	import EmptyListMessage from './EmptyListMessage.svelte'

	interface Props {
		items: readonly PlayHistoryEntry[]
	}

	const { items }: Props = $props()
	const player = usePlayer()
	const localTrackIds = $derived(
		items.filter((item) => item.trackId > 0).map((item) => item.trackId),
	)
	const externalItems = $derived(items.filter((item) => item.snapshot !== undefined))

	// Local tracks continue using the normal track list. External tracks render
	// from their saved metadata and never need a fake library entry.
	const rows = trackIdRows(() => localTrackIds)
	const source = createTrackRowsSource(() => rows, {
		onItemClick: ({ track }) => player.playTrackId(track.id),
	})

	const playExternal = (entry: PlayHistoryEntry) => {
		const track = entry.snapshot
		if (!track?.youtubeVideoId) {
			return
		}
		player.playYouTubeTrack({
			videoId: track.youtubeVideoId,
			name: track.name,
			artist: track.artist,
			album: track.album,
			artwork: track.artworkUrl,
			duration: track.duration / 1000,
			genre: 'Music',
		})
	}
</script>

¶»§q«^