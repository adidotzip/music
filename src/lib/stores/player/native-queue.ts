import type { NativeItemResult } from '#lib/audio/native-playback-controller.svelte.ts'
import { getLibraryValue, type TrackData } from '#lib/library/get/value.ts'
import { isNativeFile } from '#lib/platform/native-file.ts'
import { type ExternalTrack, getYouTubeVideoId } from './external-tracks.ts'
import { getNowPlaying } from './now-playing.ts'
import type { QueueItem } from './queue-entry.ts'

/** The player finds out where to load the song from when it gets to it, such links expire. */
const getStreamUri = (videoId: string): string =>
	`adi-stream://youtube/${encodeURIComponent(videoId)}`

const getUri = (track: TrackData | ExternalTrack): string | undefined => {
	if (isNativeFile(track.file)) {
		return track.file.uri
	}

	const videoId = getYouTubeVideoId(track)

	return videoId === undefined ? undefined : getStreamUri(videoId)
}

/** Describes a row to the native player. */
export const getNativeItem = async (
	{ entryId, trackId }: QueueItem,
	external: ExternalTrack | undefined,
): Promise<NativeItemResult> => {
	const track = external ?? (await getLibraryValue('tracks', trackId, true))
	const uri = track && getUri(track)
	if (!(track && uri)) {
		return { status: 'not-found' }
	}

	const { title, artist, album } = getNowPlaying(track)

	return {
		status: 'loaded',
		item: {
			entryId,
			trackId,
			uri,
			title,
			artist: artist || undefined,
			album,
			artworkUrl: track.artworkUrl || undefined,
			durationMs: Math.round(track.duration * 1000),
		},
	}
}
