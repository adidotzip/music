<script lang="ts">
	import IconButton from '#lib/components/IconButton.svelte'
	import { getDatabase } from '#lib/db/database.ts'
	import { onDatabaseChange } from '#lib/db/events.ts'
	import { discoveryDownloads } from '#lib/discovery/download-manager.svelte.ts'
	import type { DiscoverySong } from '#lib/discovery/metadata-cache.ts'
	import { discoveryTrackUuid, saveDiscoveryTrack } from '#lib/discovery/save-track.ts'

	const player = usePlayer()
	const dialogs = useDialogsStore()

	const track = $derived(player.activeTrack)
	const youtubeVideoId = $derived(
		track && track.id < 0 && 'youtubeVideoId' in track ? String(track.youtubeVideoId) : undefined,
	)

	let isDownloaded = $state(false)
	let busyPlaylist = $state(false)

	const downloadState = $derived(
		youtubeVideoId ? discoveryDownloads.getState(youtubeVideoId) : undefined,
	)
	const isDownloading = $derived(
		youtubeVideoId ? discoveryDownloads.isDownloading(youtubeVideoId) : false,
	)

	const refreshDownloadedState = async (videoId: string, cancelled: () => boolean) => {
		try {
			const db = await getDatabase()
			const saved = await db.getFromIndex(
				'tracks',
				'uuid',
				discoveryTrackUuid({ source: 'youtube', id: videoId }),
			)
			if (cancelled()) {
				return
			}
			// IndexedDB may deserialize a stored File as a Blob. A metadata-only
			// placeholder is therefore a zero-byte Blob, not necessarily a File.
			isDownloaded = Boolean(saved?.file instanceof Blob && saved.file.size > 0)
		} catch {
			if¶»§q«^