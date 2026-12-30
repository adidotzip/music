import { downloadSong, getErrorReason } from '#lib/discovery/download.ts'
import type { DiscoverySong } from '#lib/discovery/song.ts'

/** Downloads a song and tells the listener how it went. */
export const downloadSongWithFeedback = async (song: DiscoverySong): Promise<void> => {
	const id = `youtube-track-download-${song.videoId}`
	snackbar({ id, message: m.youtubeTrackDownloading({ title: song.title }) })
	try {
		const { saveError } = await downloadSong(song)
		snackbar({
			id,
			message: saveError
				? m.discoverySavedOfflineOnly({ reason: saveError })
				: m.discoverySavedOffline(),
		})
	} catch (error) {
		snackbar({ id, message: getErrorReason(error) })
	}
}
