import type { DBSchema, IDBPDatabase, IDBPObjectStore, IndexNames, StoreNames } from 'idb'
import { openDB } from 'idb'
import type {
	Album,
	Artist,
	Directory,
	ImageRecord,
	PlayHistoryEntry,
	Playlist,
	PlaylistEntry,
	SongSignal,
	Track,
	TrackLink,
} from './entities.ts'
import type { DbBaseChange, DbStandardChange } from './events.ts'

export interface AppDB extends DBSchema {
	animatedArtworks: {
		key: string
		/** The url is empty when there is none. */
		value: { key: string; url: string; urlTall?: string | null; fetchedAt: number }
		indexes: Record<string, never>
		meta: { operations: DbStandardChange<'animatedArtworks'> }
	}
	tracks: {
		key: number
		value: Track
		indexes: Pick<
			Track,
			| 'uuid'
			| 'name'
			| 'album'
			| 'year'
			| 'duration'
			| 'artists'
			| 'directory'
			| 'fileName'
			| 'scannedAt'
			| 'imageHash'
		> & {
			path: [directoryId: number, fileName: string]
			byAlbumSorted: [album: string, discNo: number, trackNo: number, name: string]
		}
		meta: {
			operations: DbStandardChange<'tracks'>
		}
	}
	albums: {
		key: number
		value: Album
		indexes: Pick<Album, 'uuid' | 'name' | 'artists' | 'year' | 'imageHash' | 'key'>
		meta: {
			operations: DbStandardChange<'albums'>
		}
	}
	images: {
		key: string
		value: ImageRecord
		indexes: Record<string, never>
		meta: {
			operations: DbStandardChange<'images'>
		}
	}
	/**
	 * Smaller versions of covers that were saved without one. They are not added to the image
	 * itself, because WebKit deletes the files of a record that is replaced, although the
	 * covers read from it are still shown.
	 */
	scaledImages: {
		key: string
		value: { hash: string; medium: Blob }
		indexes: Record<string, never>
		meta: { operations: never }
	}
	artists: {
		key: number
		value: Artist
		indexes: Pick<Artist, 'uuid' | 'name' | 'key'>
		meta: {
			operations: DbStandardChange<'artists'>
		}
	}
	/** Which album and artists a track belongs to, see `library/links.ts`. */
	trackLinks: {
		key: number
		value: TrackLink
		indexes: Pick<TrackLink, 'albumId' | 'artistIds'>
		meta: {
			operations: DbStandardChange<'trackLinks'>
		}
	}
	playlists: {
		key: number
		value: Playlist
		indexes: Pick<Playlist, 'uuid' | 'name' | 'createdAt'>
		meta: {
			operations: DbStandardChange<'playlists'>
		}
	}
	playlistEntries: {
		key: number
		value: PlaylistEntry
		indexes: Pick<PlaylistEntry, 'playlistId' | 'trackId' | 'addedAt'> & {
			playlistTrack: [playlistId: number, trackId: number]
		}
		meta: {
			operations:
				| DbBaseChange<'playlistEntries', 'add', true>
				| DbBaseChange<'playlistEntries', 'delete', true>
		}
	}
	directories: {
		key: number
		value: Directory
		indexes: Pick<Directory, 'id'>
		meta: {
			operations: DbStandardChange<'directories'>
		}
	}
	playHistory: {
		key: number
		value: PlayHistoryEntry
		indexes: Pick<PlayHistoryEntry, 'trackId' | 'playedAt'>
		meta: {
			operations: {
				storeName: 'playHistory'
			}
		}
	}
	/** Responses of the online catalog, by request. */
	discoveryCache: {
		key: string
		value: { key: string; value: unknown; fetchedAt: number }
		indexes: { fetchedAt: number }
		meta: { operations: { storeName: 'discoveryCache' } }
	}
	/**
	 * Lyrics that were found before, by song. They are kept apart from `discoveryCache`, so that
	 * searches do not push out what should be available offline.
	 */
	lyrics: {
		key: string
		value: {
			key: string
			/** Described by `Lyrics` in `discovery/lyrics`, which this layer does not know. */
			lyrics: unknown
			/** Ids of the providers that could be asked at the time. */
			providers: string[]
			fetchedAt: number
			usedAt: number
			/** Missing when the lyrics may be kept for any time. */
			discardAt?: number
		}
		indexes: { usedAt: number; discardAt: number }
		meta: { operations: never }
	}
	songSignals: {
		key: string
		value: SongSignal
		indexes: { updatedAt: number }
		meta: { operations: { storeName: 'songSignals' } }
	}
	/** What lists sort and filter by, one record per store. See `library-index.ts`. */
	libraryIndex: {
		/** `links` only holds the version of the rules that `trackLinks` was created with. */
		key: 'tracks' | 'albums' | 'artists' | 'links'
		value: { version: number; entries: unknown[] }
		indexes: Record<string, never>
		meta: { operations: never }
	}
	/** Records that changed since the snapshot in `libraryIndex` was taken. */
	libraryIndexChanges: {
		key: [storeName: 'tracks' | 'albums' | 'artists', id: number]
		value: 1
		indexes: Record<string, never>
		meta: { operations: never }
	}
}

export type AppStoreNames = StoreNames<AppDB>
export type AppIndexNames<Store extends AppStoreNames> = IndexNames<AppDB, Store>

const createIndexes = <Name extends AppStoreNames>(
	store: IDBPObjectStore<AppDB, ArrayLike<AppStoreNames>, Name, 'versionchange'>,
	indexes: readonly AppIndexNames<Name>[],
	options: IDBIndexParameters = {},
) => {
	for (const name of indexes) {
		store.createIndex(name, name, options)
	}
}

const createStore = <DBTypes extends DBSchema | unknown, Name extends StoreNames<DBTypes>>(
	db: IDBPDatabase<DBTypes>,
	storeName: Name,
) =>
	db.createObjectStore(storeName, {
		keyPath: 'id',
		autoIncrement: true,
	})

const openAppDatabase = () =>
	openDB<AppDB>('snae-app-data', 9, {
		blocked() {
			console.warn('Database upgrade is waiting for other tabs to close their connection')
		},
		// Another tab wants to upgrade or delete the database. Holding on to the connection
		// would freeze that tab, the next query reopens it.
		blocking(_currentVersion, _blockedVersion, event) {
			;(event.target as IDBDatabase).close()
			dbPromise = null
		},
		terminated() {
			dbPromise = null
		},
		async upgrade(db, oldVersion, _newVersion, tx) {
			const { objectStoreNames } = db

			if (!objectStoreNames.contains('animatedArtworks')) {
				db.createObjectStore('animatedArtworks', { keyPath: 'key' })
			}

			if (!objectStoreNames.contains('tracks')) {
				const store = createStore(db, 'tracks')

				createIndexes(store, ['uuid'], { unique: true })
				createIndexes(
					store,
					['name', 'album', 'year', 'duration', 'scannedAt', 'directory'],
					{
						unique: false,
					},
				)

				store.createIndex('path', ['directory', 'fileName'], {
					// We keep flat folder structure in the database
					// but in actual FS multiple files with same name
					// can exist in different directories
					unique: false,
				})

				store.createIndex('artists', 'artists', {
					unique: false,
					multiEntry: true,
				})
			}

			const tracksStore = tx.objectStore('tracks')
			if (!tracksStore.indexNames.contains('byAlbumSorted')) {
				tx.objectStore('tracks').createIndex(
					'byAlbumSorted',
					['album', 'discNo', 'trackNo', 'name'],
					{
						unique: false,
					},
				)
			}

			// v4: content-addressed artwork dedup.
			if (!tracksStore.indexNames.contains('imageHash')) {
				tracksStore.createIndex('imageHash', 'imageHash', { unique: false })
			}

			if (oldVersion === 1) {
				// Previous versions didn't have discNo and trackNo fields
				for await (const cursor of tracksStore) {
					const track = cursor.value
					if (track.discNo === undefined || track.trackNo === undefined) {
						await cursor.update({
							...track,
							discNo: track.discNo ?? 0,
							discOf: track.discOf ?? 0,
							trackNo: track.trackNo ?? 0,
							trackOf: track.trackOf ?? 0,
						})
					}
				}
			}

			if (!objectStoreNames.contains('albums')) {
				const store = createStore(db, 'albums')

				createIndexes(store, ['uuid'], { unique: true })
				createIndexes(store, ['year'])

				store.createIndex('artists', 'artists', {
					unique: false,
					multiEntry: true,
				})
			}

			// v4: content-addressed artwork dedup (see tracks `imageHash` index above).
			const albumsStore = tx.objectStore('albums')
			if (!albumsStore.indexNames.contains('imageHash')) {
				albumsStore.createIndex('imageHash', 'imageHash', { unique: false })
			}

			// v9: albums of different artists can share a name.
			if (!albumsStore.indexNames.contains('key')) {
				if (albumsStore.indexNames.contains('name')) {
					albumsStore.deleteIndex('name')
				}
				createIndexes(albumsStore, ['name', 'key'])
			}

			if (!objectStoreNames.contains('images')) {
				db.createObjectStore('images', { keyPath: 'hash' })
			}

			if (!objectStoreNames.contains('artists')) {
				const store = createStore(db, 'artists')
				createIndexes(store, ['name', 'uuid'], { unique: true })
			}

			const artistsStore = tx.objectStore('artists')
			if (!artistsStore.indexNames.contains('key')) {
				createIndexes(artistsStore, ['key'])
			}

			// Filled by `ensureLibraryLinks`, which takes too long for an upgrade.
			if (!objectStoreNames.contains('trackLinks')) {
				const store = db.createObjectStore('trackLinks', { keyPath: 'trackId' })
				createIndexes(store, ['albumId'])
				store.createIndex('artistIds', 'artistIds', { multiEntry: true })
			}

			if (!objectStoreNames.contains('playlists')) {
				const store = createStore(db, 'playlists')
				createIndexes(store, ['uuid'], { unique: true })
				createIndexes(store, ['name', 'createdAt'])
			}

			if (!objectStoreNames.contains('playlistEntries')) {
				const store = db.createObjectStore('playlistEntries', {
					keyPath: 'id',
					autoIncrement: true,
				})

				createIndexes(store, ['playlistId', 'trackId', 'addedAt'])

				store.createIndex('playlistTrack', ['playlistId', 'trackId'])
			}

			if (!objectStoreNames.contains('directories')) {
				createStore(db, 'directories')
			}

			if (!objectStoreNames.contains('playHistory')) {
				const store = createStore(db, 'playHistory')
				createIndexes(store, ['trackId'], { unique: true })
				createIndexes(store, ['playedAt'])
			}

			if (!objectStoreNames.contains('discoveryCache')) {
				const store = db.createObjectStore('discoveryCache', { keyPath: 'key' })
				store.createIndex('fetchedAt', 'fetchedAt')
			}

			if (!objectStoreNames.contains('lyrics')) {
				const store = db.createObjectStore('lyrics', { keyPath: 'key' })
				store.createIndex('usedAt', 'usedAt')
				store.createIndex('discardAt', 'discardAt')
			}

			if (!objectStoreNames.contains('songSignals')) {
				const store = db.createObjectStore('songSignals', { keyPath: 'key' })
				store.createIndex('updatedAt', 'updatedAt')
			}

			if (!objectStoreNames.contains('libraryIndex')) {
				db.createObjectStore('libraryIndex')
				db.createObjectStore('libraryIndexChanges')
				db.createObjectStore('scaledImages', { keyPath: 'hash' })
			}
		},
	})

type AppIDBDatabase = IDBPDatabase<AppDB>
let dbPromise: Promise<AppIDBDatabase> | AppIDBDatabase | null = null

export const getDatabase = (): Promise<AppIDBDatabase> | AppIDBDatabase => {
	if (dbPromise !== null) {
		return dbPromise
	}

	dbPromise = openAppDatabase()

	dbPromise
		.then((db) => {
			// Micro optimization to avoid unwrapping the promise
			dbPromise = db
		})
		.catch(() => {
			dbPromise = null
		})

	return dbPromise
}

export type DbKey<Name extends AppStoreNames> = AppDB[Name]['key']
export type DbValue<Name extends AppStoreNames> = AppDB[Name]['value']
