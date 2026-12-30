import { getDatabase } from '#lib/db/database.ts'
import { FAVORITE_PLAYLIST_ID, type Track } from '#lib/db/entities.ts'
import { hasStoredAudio, isMetadataOnlyTrack } from '#lib/library/discovery-tracks.ts'
import { knownOrUndefined } from '#lib/library/format.ts'
import { normalizeSongTitle, songFromSavedTrack } from '../song.ts'
import type { LibrarySong } from './taste-profile.ts'

export interface LibrarySnapshot {
	songs: LibrarySong[]
	/** Normalized titles. */
	albums: ReadonlySet<string>
	/** Remote playlists that were imported already. */
	importedPlaylistIds: ReadonlySet<string>
}

interface Memberships {
	isFavorite: boolean
	playlistCount: number
	isImported: boolean
}

const createLibrarySong = (track: Track, memberships: Memberships | undefined): LibrarySong => {
	const artists = track.artists.filter((artist) => knownOrUndefined(artist) !== undefined)

	return {
		title: track.name,
		artist: artists.join(', '),
		artists,
		genre: track.genre.find(Boolean),
		song: track.isUnavailable && !hasStoredAudio(track) ? undefined : songFromSavedTrack(track),
		isFavorite: memberships?.isFavorite ?? false,
		playlistCount: memberships?.playlistCount ?? 0,
		isImported: memberships?.isImported ?? false,
		isStored: !isMetadataOnlyTrack(track),
	}
}

export const readLibrarySnapshot = async (): Promise<LibrarySnapshot> => {
	const db = await getDatabase()
	const tx = db.transaction(['tracks', 'playlists', 'playlistEntries'])
	const [tracks, playlists, entries] = await Promise.all([
		tx.objectStore('tracks').getAll(),
		tx.objectStore('playlists').getAll(),
		tx.objectStore('playlistEntries').getAll(),
	])
	const sources = playlists.map(({ source }) => source?.id)
	const importedIds = new Set(playlists.filter(({ source }) => source).map(({ id }) => id))

	const memberships = new Map<number, Memberships>()
	for (const { trackId, playlistId } of entries) {
		const membership = memberships.get(trackId) ?? {
			isFavorite: false,
			playlistCount: 0,
			isImported: false,
		}
		if (playlistId === FAVORITE_PLAYLIST_ID) {
			membership.isFavorite = true
		} else if (importedIds.has(playlistId)) {
			membership.isImported = true
		} else {
			membership.playlistCount += 1
		}
		memberships.set(trackId, membership)
	}

	return {
		// A track without tags cannot be matched with anything.
		songs: tracks
			.map((track) => createLibrarySong(track, memberships.get(track.id)))
			.filter((song) => song.artists.length > 0),
		albums: new Set(tracks.map((track) => normalizeSongTitle(track.album)).filter(Boolean)),
		importedPlaylistIds: new Set(sources.filter((id) => id !== undefined)),
	}
}
