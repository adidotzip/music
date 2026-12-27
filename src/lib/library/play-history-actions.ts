import { getDatabase } from '#lib/db/database.ts'
import { dispatchDatabaseChangedEvent } from '#lib/db/events.ts'
import { createUIAction } from '#lib/helpers/ui-action.ts'
import type { PlayHistoryEntry } from './types.ts'

const PLAY_HISTORY_LIMIT = 100

const notifyPlayHistoryChange = () => {
	dispatchDatabaseChangedEvent({
		storeName: 'playHistory',
	})
}

export const dbAddToPlayHistory = async (
	trackId: number,
	snapshot?: PlayHistoryEntry['snapshot'],
): Promise<void> => {
	const db = await getDatabase()
	const tx = db.transaction(['tracks', 'playHistory'], 'readwrite')
	const tracksStore = tx.objectStore('tracks')
	const store = tx.objectStore('playHistory')

	// Local tracks must still exist. External tracks carry their own history snapshot
	// and deliberately do not become library entries just because they were played.
	const trackExists = trackId > 0 && (await tracksStore.count(trackId)) > 0
	if (!(trackExists || snapshot)) {
		await tx.done
		return
	}

	const newEntry: Omit<PlayHistoryEntry, 'id'> = {
		trackId,
		playedAt: Date.now(),
		...(snapshot ? { snapshot } : {}),
	}

	// External YouTube plays get a fresh runtime id each time. Reuse the
	// existing history row for the same video so repeat listens do not crowd out
	// other songs in the 100-entry history.
	const existingExternal = snapshot?.youtubeVideoId
		? (await store.getAll()).find(
				(entry) => entry.snapshot?.youtubeVideoId === snapshot.youtubeVideoId,
			)
		: undefined
	const existingKey ¶»§q«^