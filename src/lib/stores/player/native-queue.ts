import type { NativeItemResult } from '#lib/audio/native-playback-controller.svelte.ts'
import { getLibraryValue } from '#lib/library/get/value.ts'
import { isNativeFile } from '#lib/platform/native-file.ts'
import { getNowPlaying } from './now-playing.ts'
import type { QueueItem } from './queue-entry.ts'

/** Describes a row to the native player. Songs without a file on the device cannot be played. */
export const getNativeItem = async ({ entryId, trackId }: QueueItem): Promise<NativeItemResult> => {
	const track = await getLibraryValue('tracks', trackId, true)
	if (!(track && isNativeFile(track.file))) {
		return { status: 'not-found' }
	}

	const { title, artist, album } = getNowPlaying(track)

	return {
		status: 'loaded',
		item: {
			entryId,
			trackId,
			uri: track.file.uri,
			title,
			artist: artist || undefined,
			album,
			durationMs: Math.round(track.duration * 1000),
		},
	}
}
