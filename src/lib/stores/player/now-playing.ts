import type { Track } from '#lib/db/entities.ts'
import { UNKNOWN_ALBUM, UNKNOWN_ARTIST } from '#lib/discovery/song.ts'
import { formatArtists, knownOrUndefined } from '#lib/library/format.ts'

/**
 * What every "Now Playing" surface shows: the player, the mini player, the operating system
 * and Discord. Built the same way for streamed songs, downloads and local files.
 */
export interface NowPlaying {
	/** Never empty and never the name of the app. */
	title: string
	/** Empty when unknown. */
	artist: string
	album: string | undefined
}

const FILE_EXTENSION = /\.[a-z\d]{2,5}$/i

const getTitle = ({ name, fileName }: Pick<Track, 'name' | 'fileName'>): string => {
	const title = knownOrUndefined(name?.trim())
	// The scanner names files without a title tag after the file.
	if (title && title !== fileName) {
		return title
	}

	return fileName?.replace(FILE_EXTENSION, '').trim() || m.unknown()
}

export const getNowPlaying = (
	track: Pick<Track, 'name' | 'fileName' | 'artists' | 'album'>,
): NowPlaying => {
	const album = knownOrUndefined(track.album)

	return {
		title: getTitle(track),
		artist: formatArtists(track.artists.filter((artist) => artist !== UNKNOWN_ARTIST)),
		// Songs without a known album carry this placeholder.
		album: album === UNKNOWN_ALBUM ? undefined : album,
	}
}
