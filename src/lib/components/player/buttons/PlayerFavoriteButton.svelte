<script lang="ts">
	import IconButton from '#lib/components/IconButton.svelte'
	import FavoriteButton from '#lib/components/FavoriteButton.svelte'
	import { getDatabase } from '#lib/db/database.ts'
	import { downloadInnerTubeTrack } from '#lib/discovery/innertube.ts'
	import { discoveryTrackUuid, saveDiscoveryTrack } from '#lib/discovery/save-track.ts'
	import { FAVORITE_PLAYLIST_ID, toggleFavoriteTrack } from '#lib/library/playlists-actions.ts'

	const player = usePlayer()
	const track = $derived(player.activeTrack)
	const youtubeVideoId = $derived(
		track && track.id < 0 && 'youtubeVideoId' in track
			? String(track.youtubeVideoId)
			: undefined,
	)
	let savedTrackId = $state<number | null>(null)
	let externalFavorite = $state(false)
	let saving = $state(false)

	$effect(() => {
		const videoId = youtubeVideoId
		if (!videoId) {
			savedTrackId = null
			externalFavorite = false
			return
		}

		let cancelled = false
		void (async () => {
			try {
				const db = await getDatabase()
				const saved = await db.getFromIndex(
					'tracks',
					'uuid',
					discoveryTrackUuid({ source: 'youtube', id: videoId }),
				)
				if (cancelled) return
				savedTrackId = saved?.id ?? null
				if (!saved) {
					externalFavorite = false
					return
				}
				const favorite = await db.getFromIndex('playlistEntries', 'playlistTrack', [
					FAVORITE_PLAYLIST_ID,
					saved.id,
				])
				if (!cancelled) externalFavorite = Boolean(favorite)
			} catch {
				if (!cancelled) {
					savedTrackId = null
					externalFavorite = false
				}
			}
		})()

		return () => {
			cancelled = true
		}
	})

	const toggleExternalFavorite = async () => {
		if (!youtubeVideoId || saving) return
		saving = true
		try {
			let trackId = savedTrackId
			if (trackId === null) {
				const download = await downloadInnerTubeTrack(youtubeVideoId)
				const current = track
				if (!current) return
				trackId = await saveDiscoveryTrack({
					id: youtubeVideoId,
					source: 'youtube',
					name: current.name,
					artist: current.artists?.join(', ') || 'Unknown artist',
					album: current.album || 'Single',
					year: current.year || undefined,
					genre: current.genre?.[0],
					duration: download.durationSeconds || current.duration / 1000,
					artwork: player.artworkSrc || undefined,
					audioData: download.data,
					mimeType: download.mimeType,
					extension: download.mimeType.includes('webm') ? 'webm' : 'm4a',
				})
				savedTrackId = trackId
			}

			const success = await toggleFavoriteTrack(externalFavorite, trackId)
			if (success) externalFavorite = !externalFavorite
		} catch (error) {
			snackbar.unexpectedError(error)
		} finally {
			saving = false
		}
	}
</script>

{#if track && youtubeVideoId}
	<IconButton
		icon={externalFavorite ? 'favorite' : 'favoriteOutline'}
		tooltip={externalFavorite ? m.trackRemoveFromFavorites() : m.trackAddToFavorites()}
		disabled={saving}
		onclick={toggleExternalFavorite}
	/>
{:else if track}
	<FavoriteButton trackId={track.id} favorite={track.favorite} />
{/if}
