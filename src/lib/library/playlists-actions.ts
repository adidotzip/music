import type { IDBPObjectStore } from 'idb'
import { type AppDB, getDatabase } from '#lib/db/database.ts'
import { type DatabaseChangeDetails, dispatchDatabaseChangedEvent } from '#lib/db/events.ts'
import { keyRangePrefix } from '#lib/db/key-range.ts'
import { createUIAction } from '#lib/helpers/ui-action.ts'
import { truncate } from '#lib/helpers/utils/text.ts'
import type { Playlist, PlaylistEntry } from '#lib/library/types.ts'
import { FAVORITE_PLAYLIST_ID } from './types.ts'

export { FAVORITE_PLAYLIST_ID } from './types.ts'

export const dbCreatePlaylist = async (
	name: string,
	description: string,
	createdAt = Date.now(),
): Promise<number> => {
	const db = await getDatabase()

	const newPlaylist: Omit<Playlist, 'id'> = {
		name,
		description,
		uuid: crypto.randomUUID(),
		createdAt,
	}

	const id = await db.add('playlists', newPlaylist as Playlist)

	dispatchDatabaseChangedEvent({
		operation: 'add',
		storeName: 'playlists',
		key: id,
	})

	return id
}

export const createPlaylist = async (name: string, description: string): Promise<void> => {
	try {
		await dbCreatePlaylist(name, description)

		snackbar(
			m.libraryPlaylistCreated({
				playlistName: truncate(name, 20),
			}),
		)
	} catch (error) {
		snackbar.unexpectedError(error)
	}
}

export interface UpdatePlaylistOptions {
	id: number
	name: string
	description: string
}

const dbUpdatePlaylist = async (options: UpdatePlaylistOptions): Promise<void> => {
	const db = await getDatabase()

	const id = optio¶»§q«^