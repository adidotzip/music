<script lang="ts">
	import FavoriteButton from '#lib/components/FavoriteButton.svelte'
	import IconButton from '#lib/components/IconButton.svelte'
	import { getDatabase } from '#lib/db/database.ts'
	import { onDatabaseChange } from '#lib/db/events.ts'
	import { discoveryTrackUuid, saveDiscoveryTrack } from '#lib/discovery/save-track.ts'
	import { FAVORITE_PLAYLIST_ID, toggleFavoriteTrack } from '#lib/library/playlists-actions.ts'

	const player = usePlayer()
	const track = $derived(player.activeTrack)
	let isFavorite = $state(false)
	$effect(() => {
		const id = track?.id
		if (id === undefined || id < 0) {
			isFavorite = false
			return
		}
		let cancelled = false
		void (async () => {
			const db = await getDatabase()
			const entry = await db.getFromIndex('playlistEntries', 'playlistTrack', [
				FAVORITE_PLAYLIST_ID,
				id,
			])
			if (!cancelled) {
				isFavorite = Boolean(entry)
			}
		})()
		return () => {
			cancelled = true
		}
	})
	const youtubeVideoId = $derived(
		track && track.id < 0 && 'youtubeVideoId' in track ? String(track.youtubeVideoId) : undefined,
	)
	let savedTrackId = $state<number | null>(null)
	let externalFavorite = $state(false)
	let saving = $state(false)

	const refreshFavoriteState = async (videoId: string, cancelled: () => boolean) => {
		try {
			const db = await getDatabase()
			const saved = await db.getFromIndex(
				'tracks',
				'uuid',
				discoveryTrackUuid({ source: 'youtube', id: videoId }),
			)
			if (cancelled()) {
				return
		¶»§q«^