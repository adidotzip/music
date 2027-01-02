import { getDatabase } from '#lib/db/database.ts'
import { type DatabaseChangeDetails, dispatchDatabaseChangedEvent } from '#lib/db/events.ts'
import { recordLibraryChanges } from '#lib/library/get/library-index.ts'
import {
	dbRemoveUnusedImagesWithTx,
	dbUpdateTrackLinksWithTx,
	LIBRARY_STORES,
	type LibraryTransaction,
} from '#lib/library/links.ts'
import type { FileEntity } from '#lib/platform/file-system.ts'
import { dbGetAlbumTrackIds, dbGetArtistTrackIds } from './get/ids.ts'

const dedupe = <T>(values: readonly T[]): readonly T[] => {
	if (values.length < 2) {
		return values
	}

	return [...new Set(values)]
}

const dbRemoveTracksFromPlayHistoryWithTx = async (
	tx: LibraryTransaction,
	trackIds: readonly number[],
): Promise<DatabaseChangeDetails | undefined> => {
	const store = tx.objectStore('playHistory')
	const trackIdIndex = store.index('trackId')

	let removedAny = false
	for (const trackId of trackIds) {
		const historyId = await trackIdIndex.getKey(trackId)
		if (historyId === undefined) {
			continue
		}

		await store.delete(historyId)
		removedAny = true
	}

	if (!removedAny) {
		return
	}

	return { storeName: 'playHistory' }
}

const dbRemoveTracksFromAllPlaylistsWithTx = async (
	tx: LibraryTransaction,
	trackIds: readonly number[],
) => {
	const store = tx.objectStore('playlistEntries')
	const trackIdIndex = store.index('trackId')

	const changes: DatabaseChangeDetails[] = []
	for (const trackId of trackIds) {
		const entries = await trackIdIndex.getAll(trackId)
		await Promise.all(entries.map((entry) => store.delete(entry.id)))

		changes.push(
			...entries.map(
				(entry): DatabaseChangeDetails => ({
					operation: 'delete',
					storeName: 'playlistEntries',
					key: entry.id,
					value: entry,
				}),
			),
		)
	}

	return changes
}

/**
 * Also used by the scanner, whose worker cannot delete files. Everyone else passes the result
 * to `deleteNativeDownloads`.
 * @returns the files of the removed tracks.
 */
export const dbRemoveTracks = async (trackIds: readonly number[]): Promise<FileEntity[]> => {
	if (trackIds.length === 0) {
		return []
	}

	const db = await getDatabase()
	const tx = db.transaction(LIBRARY_STORES, 'readwrite')

	const tracksStore = tx.objectStore('tracks')
	const existingTracks = (
		await Promise.all(dedupe(trackIds).map((trackId) => tracksStore.get(trackId)))
	).filter((track) => track !== undefined)

	if (existingTracks.length === 0) {
		await tx.done
		return []
	}

	const existingTrackIds = await Promise.all(
		existingTracks.map((track) => tracksStore.delete(track.id).then(() => track.id)),
	)

	const [playlistChanges, historyChange] = await Promise.all([
		dbRemoveTracksFromAllPlaylistsWithTx(tx, existingTrackIds),
		dbRemoveTracksFromPlayHistoryWithTx(tx, existingTrackIds),
	])
	const linkChanges = await dbUpdateTrackLinksWithTx(tx, existingTrackIds)
	const imageGcChanges = await dbRemoveUnusedImagesWithTx(
		tx,
		existingTracks.map((track) => track.imageHash),
	)

	const changes = [
		...existingTrackIds.map(
			(trackId): DatabaseChangeDetails => ({
				storeName: 'tracks',
				operation: 'delete',
				key: trackId,
			}),
		),
		historyChange,
		...linkChanges,
		...playlistChanges,
		...imageGcChanges,
	]
	await recordLibraryChanges(tx, changes)

	await tx.done

	dispatchDatabaseChangedEvent(changes)

	return existingTracks.map(({ file }) => file)
}

/** An album is removed together with the last of its tracks. */
export const dbRemoveAlbum = async (albumId: number): Promise<FileEntity[]> =>
	dbRemoveTracks(await dbGetAlbumTrackIds(albumId))

/** Removes every track the artist takes part in, other artists of these tracks may remain. */
export const dbRemoveArtist = async (artistId: number): Promise<FileEntity[]> =>
	dbRemoveTracks(await dbGetArtistTrackIds(artistId))
