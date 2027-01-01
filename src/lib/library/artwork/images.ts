/** biome-ignore-all lint/style/noRestrictedGlobals: structural typing of IDB store views */
import { getDatabase } from '#lib/db/database.ts'
import type { ImageRecord } from '#lib/db/entities.ts'
import type { DatabaseChangeDetails } from '#lib/db/events.ts'
import { keyRangeOnly } from '#lib/db/key-range.ts'
import { SerialQueue } from '#lib/helpers/serial-queue.ts'
import { createLargeArtwork, createMediumArtwork } from './scale-image.ts'

interface CountableImageIndex {
	count: (query: IDBKeyRange) => Promise<number>
}

interface DeletableImagesStore {
	delete: (key: string) => Promise<void>
}

export interface ImageGcStores {
	tracksByImage: CountableImageIndex
	albumsByImage: CountableImageIndex
	imagesStore: DeletableImagesStore
	scaledImagesStore: DeletableImagesStore
}

/**
 * Deletes any image records in `imageHashes`
 * that are no longer referenced by a track or album.
 */
export const dbDeleteOrphanedImagesWithTx = async (
	{ tracksByImage, albumsByImage, imagesStore, scaledImagesStore }: ImageGcStores,
	imageHashes: readonly (string | undefined)[],
): Promise<DatabaseChangeDetails[]> => {
	const candidates = [...new Set(imageHashes.filter((hash) => hash !== undefined))]
	if (candidates.length === 0) {
		return []
	}

	const changes: DatabaseChangeDetails[] = []
	for (const imageHash of candidates) {
		const [trackRefs, albumRefs] = await Promise.all([
			tracksByImage.count(keyRangeOnly<'tracks', 'imageHash'>(imageHash)),
			albumsByImage.count(keyRangeOnly<'albums', 'imageHash'>(imageHash)),
		])

		if (trackRefs > 0 || albumRefs > 0) {
			continue
		}

		await Promise.all([imagesStore.delete(imageHash), scaledImagesStore.delete(imageHash)])
		changes.push({
			storeName: 'images',
			key: imageHash,
			operation: 'delete',
		})
	}

	return changes
}

/** @public */
export const dbGetImageRecord = async (imageHash: string) => {
	const db = await getDatabase()
	const record = await db.get('images', imageHash)

	return record
}

/** Decoding large covers takes a lot of memory, so only one is scaled at a time. */
const scaleQueue = new SerialQueue()
/** Covers that need no smaller version or failed, so that they are not decoded again. */
const settledHashes = new Set<string>()
const MAX_SETTLED_HASHES = 5000

const saveMediumArtwork = async ({ hash, full }: ImageRecord): Promise<void> => {
	if (settledHashes.has(hash)) {
		return
	}

	if (settledHashes.size >= MAX_SETTLED_HASHES) {
		settledHashes.clear()
	}
	settledHashes.add(hash)
	const medium = await createMediumArtwork(full)
	if (!medium) {
		return
	}

	const db = await getDatabase()
	const tx = db.transaction(['images', 'scaledImages'], 'readwrite')
	// It can have been removed in the meantime. No query reads this, so nobody is notified.
	if (await tx.objectStore('images').getKey(hash)) {
		await tx.objectStore('scaledImages').put({ hash, medium })
	}
	await tx.done
}

/**
 * Covers saved by earlier versions exist in their original size only. That is shown for now,
 * and the smaller version is ready the next time.
 */
export const getMediumArtwork = async (record: ImageRecord): Promise<Blob> => {
	if (record.medium || !record.optimized) {
		return record.medium ?? record.full
	}

	const db = await getDatabase()
	const scaled = await db.get('scaledImages', record.hash)
	if (scaled) {
		return scaled.medium
	}

	scaleQueue
		.enqueue(() => saveMediumArtwork(record))
		.catch((error: unknown) => {
			console.warn('Could not scale a cover', error)
		})

	return record.full
}

/**
 * For the open player. It is not stored, because only the songs someone looks at need it.
 * Showing the original instead keeps every cover decoded, which takes 36 MB for 3000 pixels.
 */
export const getLargeArtwork = async ({ full, optimized }: ImageRecord): Promise<Blob> => {
	if (!optimized) {
		return full
	}

	try {
		return (await scaleQueue.enqueue(() => createLargeArtwork(full))) ?? full
	} catch (error) {
		console.warn('Could not scale a cover', error)

		return full
	}
}
