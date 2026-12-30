import { getDatabase } from '#lib/db/database.ts'
import type { Track } from '#lib/db/entities.ts'
import { foldForSearch } from '#lib/helpers/utils/text.ts'
import { hasStoredAudio } from '#lib/library/discovery-tracks.ts'
import { isDesktopApp } from '#lib/platform/desktop.ts'
import { getDiscoveryTrackStates } from './save-track.ts'
import { type DiscoverySong, getSongArtists } from './song.ts'

const isBySameArtist = (track: Track, artists: ReadonlySet<string>): boolean =>
	track.artists.some((artist) => artists.has(foldForSearch(artist)))

/** The song in the library, whatever file it came from. Only exact titles are found. */
const findOwnedTrack = async (song: DiscoverySong): Promise<number | undefined> => {
	const db = await getDatabase()
	const tracks = await db.getAllFromIndex('tracks', 'name', song.title)
	const artists = new Set(getSongArtists(song).map(foldForSearch))

	return tracks.find((track) => hasStoredAudio(track) && isBySameArtist(track, artists))?.id
}

/**
 * Tracks with audio on this device by the id of their online song. Without streaming these are
 * all that can be played, so songs from the listener's own files count as well then.
 */
export const getPlayableTrackIds = async (
	songs: readonly DiscoverySong[],
): Promise<Map<string, number>> => {
	const ids = new Map<string, number>()
	const states = await getDiscoveryTrackStates(songs.map(({ videoId }) => videoId))
	for (const [videoId, { trackId, isDownloaded }] of states) {
		if (isDownloaded) {
			ids.set(videoId, trackId)
		}
	}

	if (isDesktopApp()) {
		return ids
	}

	await Promise.all(
		songs.map(async (song) => {
			const trackId = ids.has(song.videoId) ? undefined : await findOwnedTrack(song)
			if (trackId !== undefined) {
				ids.set(song.videoId, trackId)
			}
		}),
	)

	return ids
}
