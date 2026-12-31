import type { IDBPTransaction } from 'idb'
import { type AppDB, getDatabase } from '#lib/db/database.ts'
import type { Playlist, PlaylistEntry, PlaylistSource, Track } from '#lib/db/entities.ts'
import { type DatabaseChangeDetails, dispatchDatabaseChangedEvent } from '#lib/db/events.ts'
import { hasStoredAudio } from '#lib/library/discovery-tracks.ts'
import { recordLibraryChanges } from '#lib/library/get/library-index.ts'
import { createMetadataTrack, songUuid } from './save-track.ts'
import type { DiscoverySong } from './song.ts'

interface PlaylistToSave {
	/** Used for a new playlist only, the listener may have renamed an existing one. */
	name: string
	description: string
	/** A playlist saved from the same source before is updated instead of duplicated. */
	source?: PlaylistSource
	songs: readonly DiscoverySong[]
}

type SaveTransaction = IDBPTransaction<
	AppDB,
	('tracks' | 'playlists' | 'playlistEntries' | 'libraryIndexChanges')[],
	'readwrite'
>

/** Metadata-only tracks create no artists and albums, so writing the track is enough. */
const saveTracks = async (
	tx: SaveTransaction,
	songs: readonly DiscoverySong[],
	changes: DatabaseChangeDetails[],
): Promise<number[]> => {
	const store = tx.objectStore('tracks')
	const trackIds: number[] = []
	for (const song of songs) {
		const existing = await store.index('uuid').get(songUuid(song.videoId))
		// Tags of downloaded audio were resolved more thoroughly than a playlist row.
		if (existing && hasStoredAudio(existing)) {
			trackIds.push(existing.id)
			continue
		}

		const track = createMetadataTrack(song, existing)
		const id = await store.put((existing ? { ...track, id: existing.id } : track) as Track)
		trackIds.push(id)
		changes.push({ storeName: 'tracks', key: id, operation: existing ? 'update' : 'add' })
	}

	return trackIds
}

const savePlaylistRecord = async (
	tx: SaveTransaction,
	{ name, description, source }: PlaylistToSave,
	changes: DatabaseChangeDetails[],
): Promise<Playlist> => {
	const store = tx.objectStore('playlists')
	const existing =
		source &&
		(await store.getAll()).find(
			(playlist) => playlist.source?.type === source.type && playlist.source.id === source.id,
		)
	const record: Omit<Playlist, 'id'> = existing
		? { ...existing, source }
		: {
				name,
				description,
				uuid: crypto.randomUUID(),
				createdAt: Date.now(),
				...(source ? { source } : {}),
			}
	const id = await store.put(record as Playlist)
	changes.push({ storeName: 'playlists', key: id, operation: existing ? 'update' : 'add' })

	return { ...record, id }
}

/** Entries are shown by id, so everything behind the first difference is written anew. */
const saveEntries = async (
	tx: SaveTransaction,
	playlistId: number,
	importedIds: readonly number[],
	isComplete: boolean,
	changes: DatabaseChangeDetails[],
): Promise<void> => {
	const store = tx.objectStore('playlistEntries')
	const existing = await store.index('playlistId').getAll(playlistId)
	const existingIds = existing.map((entry) => entry.trackId)
	const trackIds = new Set(
		// A partial import does not know where the remaining songs belong.
		isComplete ? [...importedIds, ...existingIds] : [...existingIds, ...importedIds],
	)

	const desired = [...trackIds]
	const firstDifference = existing.findIndex((entry, index) => entry.trackId !== desired[index])
	const keptCount = firstDifference < 0 ? existing.length : firstDifference
	const addedAtByTrack = new Map(existing.map((entry) => [entry.trackId, entry.addedAt]))
	for (const entry of existing.slice(keptCount)) {
		await store.delete(entry.id)
		changes.push({
			storeName: 'playlistEntries',
			operation: 'delete',
			key: entry.id,
			value: entry,
		})
	}

	const now = Date.now()
	for (const trackId of desired.slice(keptCount)) {
		const entry: Omit<PlaylistEntry, 'id'> = {
			playlistId,
			trackId,
			addedAt: addedAtByTrack.get(trackId) ?? now,
		}
		const id = await store.add(entry as PlaylistEntry)
		changes.push({
			storeName: 'playlistEntries',
			operation: 'add',
			key: id,
			value: { ...entry, id },
		})
	}
}

/**
 * Saves a playlist with the metadata of all its tracks in one transaction, so that it is
 * either stored completely or not at all. No audio is downloaded.
 */
export const saveSongsAsPlaylist = async (
	playlist: PlaylistToSave,
): Promise<{ playlistId: number; name: string }> => {
	const db = await getDatabase()
	const tx = db.transaction(
		['tracks', 'playlists', 'playlistEntries', 'libraryIndexChanges'],
		'readwrite',
	)
	const changes: DatabaseChangeDetails[] = []
	try {
		const trackIds = await saveTracks(tx, playlist.songs, changes)
		const { id, name } = await savePlaylistRecord(tx, playlist, changes)
		await saveEntries(tx, id, trackIds, playlist.source?.isComplete !== false, changes)
		await recordLibraryChanges(tx, changes)
		await tx.done
		dispatchDatabaseChangedEvent(changes)

		return { playlistId: id, name }
	} catch (error) {
		// The failure itself may have ended the transaction already.
		tx.done.catch(() => {})
		try {
			tx.abort()
		} catch {}

		throw error
	}
}
