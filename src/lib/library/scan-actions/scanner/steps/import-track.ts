import { getDatabase } from '#lib/db/database.ts'
import type { ImageRecord, Track, UnknownTrack } from '#lib/db/entities.ts'
import { type DatabaseChangeDetails, dispatchDatabaseChangedEvent } from '#lib/db/events.ts'
import { recordLibraryChanges } from '#lib/library/get/library-index.ts'
import {
	dbRemoveUnusedImagesWithTx,
	dbUpdateTrackLinksWithTx,
	LIBRARY_STORES,
	type LibraryTransaction,
} from '#lib/library/links.ts'

const dbPutImageIfAbsentWithTx = async (
	tx: LibraryTransaction,
	imageRecord: ImageRecord,
): Promise<DatabaseChangeDetails | undefined> => {
	const store = tx.objectStore('images')

	// If the image already exists, we can skip writing it again.
	if (await store.getKey(imageRecord.hash)) {
		return undefined
	}

	await store.put(imageRecord)

	return {
		storeName: 'images',
		key: imageRecord.hash,
		operation: 'add',
	}
}

/** @public */
export const dbImportTrack = async (
	metadata: UnknownTrack,
	existingTrackId: number | undefined,
	imageRecord?: ImageRecord,
): Promise<number> => {
	const db = await getDatabase()
	const tx = db.transaction(LIBRARY_STORES, 'readwrite')

	const tracksStore = tx.objectStore('tracks')

	// Captured before overwriting, so that a cover only the old tags referred to can be removed.
	const previousTrack =
		existingTrackId === undefined ? undefined : await tracksStore.get(existingTrackId)

	const record =
		existingTrackId === undefined
			? metadata
			: ({ ...metadata, id: existingTrackId } satisfies Track)

	const imageChange = imageRecord ? await dbPutImageIfAbsentWithTx(tx, imageRecord) : undefined

	const trackId = await tracksStore.put(record as Track)
	const linkChanges = await dbUpdateTrackLinksWithTx(tx, [trackId])
	const removedImages =
		previousTrack && previousTrack.imageHash !== metadata.imageHash
			? await dbRemoveUnusedImagesWithTx(tx, [previousTrack.imageHash])
			: []

	const changes = [
		{
			storeName: 'tracks',
			key: trackId,
			operation: existingTrackId === undefined ? 'add' : 'update',
		} as const,
		...linkChanges,
		imageChange,
		...removedImages,
	]
	await recordLibraryChanges(tx, changes)

	await tx.done

	dispatchDatabaseChangedEvent(changes)

	return trackId
}
