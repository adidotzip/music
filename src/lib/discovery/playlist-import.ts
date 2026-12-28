import { getInnerTubePlaylist } from '#lib/discovery/innertube.ts'
import { saveDiscoveryTrack } from '#lib/discovery/save-track.ts'
import { dbCreatePlaylist, dbBatchModifyPlaylistsSelection } from '#lib/library/playlists-actions.ts'

const parsePlaylistId = (input: string): string => {
	const value = input.trim()
	let playlistId = value

	try {
		const url = new URL(value)
		const host = url.hostname.toLowerCase()
		if (!['music.youtube.com', 'youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(host)) {
			throw new Error('Paste a YouTube Music playlist link.')
		}
		playlistId = url.searchParams.get('list') ?? ''
	} catch (error) {
		if (error instanceof Error && error.message === 'Paste a YouTube Music playlist link.') {
			throw error
		}
		// Also accept a playlist ID copied without its URL.
		playlistId = value
	}

	if (
		playlistId.length < 10 ||
		playlistId.length > 100 ||
		!/^[A-Za-z0-9_-]+$/.test(playlistId)
	) {
		throw new Error('That link does not contain a valid YouTube Music playlist ID.')
	}

	return playlistId
}

const durationInSeconds = (duration: string): number => {
	const parts = duration.split(':').map((part) => Number(part))
	if (
		parts.length < 2 ||
		parts.length > 3 ||
		parts.some((part) => !Number.isInteger(part) || part < 0)
	) {
		return 0
	}

	return parts.reduce((total, part) => total * 60 + part, 0)
}

export interface ImportedYouTubePlaylist {
	playlistId: number
	name: string
	importedCount: number
}

/**
 * Imports playlist metadata only. Empty audioData is intentional: no YouTube
 * audio endpoint is called and no song bytes are downloaded or cached.
 */
export const importYouTubeMusicPlaylist = async (
	input: string,
): Promise<ImportedYouTubePlaylist> => {
	const sourcePlaylistId = parsePlaylistId(input)
	const source = await getInnerTubePlaylist(sourcePlaylistId)
	const uniqueTracks = [...new Map(source.tracks.map((track) => [track.videoId, track])).values()]

	if (uniqueTracks.length === 0) {
		throw new Error('No tracks were found in that YouTube Music playlist.')
	}

	const trackIds: number[] = []
	const batchSize = 8

	for (let offset = 0; offset < uniqueTracks.length; offset += batchSize) {
		const batch = uniqueTracks.slice(offset, offset + batchSize)
		const saved = await Promise.all(
			batch.map((track) =>
				saveDiscoveryTrack({
					id: track.videoId,
					source: 'youtube',
					name: track.title,
					artist: track.artist,
					album: track.album,
					year: track.year,
					duration: durationInSeconds(track.duration),
					artwork: track.thumbnail.startsWith('https://') ? track.thumbnail : undefined,
					audioData: '',
					mimeType: 'audio/mp4',
					extension: 'm4a',
				}),
			),
		)
		trackIds.push(...saved)
	}

	const playlistId = await dbCreatePlaylist(
		source.title || 'YouTube Music Playlist',
		source.description || 'Imported from YouTube Music',
	)
	try {
		await dbBatchModifyPlaylistsSelection({
			trackIds,
			playlistsIdsAddTo: [playlistId],
			playlistsIdsRemoveFrom: [],
		})
	} catch (error) {
		// Do not leave an empty playlist behind if IndexedDB rejects the entries.
		const { dbRemovePlaylist } = await import('#lib/library/playlists-actions.ts')
		await dbRemovePlaylist(playlistId).catch(() => {})
		throw error
	}

	return {
		playlistId,
		name: source.title || 'YouTube Music Playlist',
		importedCount: trackIds.length,
	}
}
