import { fetchInnerTubeAudio } from './innertube.ts'

/** The current song, the next one, and the one before in case the listener goes back. */
const MAX_KEPT_SONGS = 3

const songs = new Map<string, Promise<Blob>>()

/**
 * Fetches the audio of a streamed song into memory. The embedded player remains the regular
 * way to stream, this is only for what it cannot do.
 */
export const getStreamAudio = (videoId: string): Promise<Blob> => {
	const existing = songs.get(videoId)
	songs.delete(videoId)
	const request = existing ?? fetchInnerTubeAudio(videoId).then(({ audio }) => audio)
	songs.set(videoId, request)
	if (existing) {
		return request
	}

	const [oldest] = songs.keys()
	if (songs.size > MAX_KEPT_SONGS && oldest !== undefined) {
		songs.delete(oldest)
	}
	request.catch(() => {
		if (songs.get(videoId) === request) {
			songs.delete(videoId)
		}
	})

	return request
}
