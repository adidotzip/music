import type { Track } from '#lib/db/entities.ts'

export type DiscoverySource = 'audius' | 'apple' | 'youtube'

const DISCOVERY_UUID_PREFIX = 'discovery:'
const YOUTUBE_UUID_PREFIX = `${DISCOVERY_UUID_PREFIX}youtube:`

// What is saved about an online song whose source names neither. They are data markers and must
// not be translated.
export const UNKNOWN_ARTIST = 'Unknown artist'
export const UNKNOWN_ALBUM = 'Single'

export const discoveryTrackUuid = (item: { id: string; source: DiscoverySource }): string =>
	`${DISCOVERY_UUID_PREFIX}${item.source}:${item.id}`

/** Returns the YouTube video id of a track saved from Discovery, if it is one. */
export const getSavedYouTubeVideoId = (track: Pick<Track, 'uuid'>): string | undefined =>
	track.uuid.startsWith(YOUTUBE_UUID_PREFIX)
		? track.uuid.slice(YOUTUBE_UUID_PREFIX.length)
		: undefined

// Structural check instead of `instanceof Blob`: a `FileSystemFileHandle` has no size,
// and IndexedDB implementations may return clones without the `Blob` prototype.
export const hasStoredAudio = (track: { file?: unknown }): boolean => {
	const { file } = track

	return (
		typeof file === 'object' &&
		file !== null &&
		'size' in file &&
		typeof file.size === 'number' &&
		file.size > 0
	)
}

/** Saved from the online catalog, no matter whether it was downloaded. */
export const isDiscoveryTrack = (track: Pick<Track, 'uuid'>): boolean =>
	track.uuid.startsWith(DISCOVERY_UUID_PREFIX)

/**
 * Songs without downloaded audio are part of the library through the playlists that contain
 * them. They are not listed among the songs on the device.
 */
export const isMetadataOnlyTrack = (track: Pick<Track, 'uuid' | 'file'>): boolean =>
	isDiscoveryTrack(track) && !hasStoredAudio(track)
