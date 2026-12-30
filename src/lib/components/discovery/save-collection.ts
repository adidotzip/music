import { goto } from '$app/navigation'
import { resolve } from '$app/paths'
import { getDatabase } from '#lib/db/database.ts'
import { getErrorReason } from '#lib/discovery/download.ts'
import {
	getImportMessage,
	isAbortError,
	playlistImports,
} from '#lib/discovery/playlist-imports.svelte.ts'
import { saveSongsAsPlaylist } from '#lib/discovery/save-playlist.ts'
import type { DiscoverySong } from '#lib/discovery/song.ts'

const openPlaylist = async (playlistId: number): Promise<void> => {
	const db = await getDatabase()
	const playlist = await db.get('playlists', playlistId)
	if (playlist) {
		await goto(
			resolve('/(app)/library/[[slug=libraryEntities]]/[uuid]', {
				slug: 'playlists',
				uuid: playlist.uuid,
			}),
		)
	}
}

const showSaved = (playlistId: number, message: string): void => {
	snackbar({
		id: `playlist-saved-${playlistId}`,
		message,
		duration: 8000,
		controls: {
			label: m.libraryViewDetails(),
			action: () => void openPlaylist(playlistId),
		},
	})
}

/** Adds a remote playlist to the library, without downloading it. Returns whether it worked. */
export const importPlaylistWithFeedback = async (sourceId: string): Promise<boolean> => {
	try {
		const imported = await playlistImports.start(sourceId)
		showSaved(imported.playlistId, getImportMessage(imported))

		return true
	} catch (error) {
		if (!isAbortError(error)) {
			console.warn('Failed to import a playlist', error)
			snackbar({
				id: `playlist-import-${sourceId}`,
				message: `${m.youtubeImportErrorGeneric()} ${getErrorReason(error)}`,
			})
		}

		return false
	}
}

/** Keeps an album or a mix as a playlist, without downloading it. Returns whether it worked. */
export const saveAsPlaylistWithFeedback = async (
	name: string,
	description: string,
	songs: readonly DiscoverySong[],
): Promise<boolean> => {
	try {
		const { playlistId } = await saveSongsAsPlaylist({ name, description, songs })
		showSaved(playlistId, m.libraryPlaylistCreated({ playlistName: name }))

		return true
	} catch (error) {
		snackbar.unexpectedError(error)

		return false
	}
}
