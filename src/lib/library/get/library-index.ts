import type { IDBPTransaction } from 'idb'
import { type AppDB, getDatabase } from '#lib/db/database.ts'
import type { Album, Artist, Track } from '#lib/db/entities.ts'
import { type DatabaseChangeDetails, onDatabaseChange } from '#lib/db/events.ts'
import { keyRangeAfter, keyRangeIndexChanges } from '#lib/db/key-range.ts'
import { isMetadataOnlyTrack } from '#lib/library/discovery-tracks.ts'

/**
 * WebKit looks up the files of every record it reads, which takes longer the more files the
 * database holds. Walking 10 000 songs, even just an index of them, keeps it busy for seconds.
 *
 * What lists need to sort and filter is therefore also kept in a single record per store,
 * the snapshot, which loads in milliseconds. Whoever changes a store also notes the changed
 * ids in the same transaction (`recordLibraryChanges`), so the snapshot together with these
 * notes always describes the current state.
 */

export type IndexedStoreName = 'tracks' | 'albums' | 'artists'

export interface TrackIndexEntry
	extends Pick<
		Track,
		'id' | 'name' | 'album' | 'artists' | 'year' | 'duration' | 'discNo' | 'trackNo'
	> {
	isMetadataOnly: boolean
}

export interface LibraryIndexEntries {
	tracks: TrackIndexEntry
	albums: Pick<Album, 'id' | 'name' | 'artists'>
	artists: Pick<Artist, 'id' | 'name'>
}

type Entries<Store extends IndexedStoreName> = Map<number, LibraryIndexEntries[Store]>

/** Increase it whenever the shape of the entries changes, old snapshots are then discarded. */
const SNAPSHOT_VERSION = 1
/** Limits how much is read at once, records can be large. */
const READ_BATCH_SIZE = 1000
/** Reading a changed record is slow, so a snapshot must not fall behind too far. */
const MAX_NOTED_CHANGES = 500

const toEntry: {
	[Store in IndexedStoreName]: (value: AppDB[Store]['value']) => LibraryIndexEntries[Store]
} = {
	tracks: (track) => ({
		id: track.id,
		name: track.name,
		album: track.album,
		artists: track.artists,
		year: track.year,
		duration: track.duration,
		discNo: track.discNo,
		trackNo: track.trackNo,
		isMetadataOnly: isMetadataOnlyTrack(track),
	}),
	albums: ({ id, name, artists }) => ({ id, name, artists }),
	artists: ({ id, name }) => ({ id, name }),
}

const isIndexedStore = (storeName: string): storeName is IndexedStoreName =>
	storeName === 'tracks' || storeName === 'albums' || storeName === 'artists'

type WriteTransaction = IDBPTransaction<AppDB, 'libraryIndexChanges'[], 'readwrite'>

/**
 * Must be called before the end of every transaction that writes tracks, albums or artists.
 * The transaction needs access to the `libraryIndexChanges` store.
 */
export const recordLibraryChanges = async (
	// Transactions are not assignable to those with fewer stores, although they can do more.
	tx: unknown,
	changes: readonly (DatabaseChangeDetails | undefined)[],
): Promise<void> => {
	const store = (tx as WriteTransaction).objectStore('libraryIndexChanges')
	const writes: Promise<unknown>[] = []
	for (const change of changes) {
		if (change && isIndexedStore(change.storeName) && 'key' in change) {
			writes.push(store.put(1, [change.storeName, change.key as number]))
		}
	}
	await Promise.all(writes)
}

type IndexTransaction<Mode extends IDBTransactionMode> = IDBPTransaction<
	AppDB,
	('libraryIndex' | 'libraryIndexChanges' | IndexedStoreName)[],
	Mode
>

const openTransaction = async <Mode extends 'readonly' | 'readwrite'>(
	storeName: IndexedStoreName,
	mode: Mode,
): Promise<IndexTransaction<Mode>> => {
	const db = await getDatabase()

	return db.transaction(['libraryIndex', 'libraryIndexChanges', storeName], mode)
}

const readRecords = async <Store extends IndexedStoreName>(
	tx: IndexTransaction<'readonly' | 'readwrite'>,
	storeName: Store,
	ids: readonly number[],
	entries: Entries<Store>,
): Promise<void> => {
	const store = tx.objectStore(storeName)
	const values = await Promise.all(ids.map((id) => store.get(id)))
	for (const [index, value] of values.entries()) {
		const id = ids[index] as number
		if (value) {
			entries.set(id, toEntry[storeName](value as AppDB[Store]['value']))
		} else {
			entries.delete(id)
		}
	}
}

interface StoredState<Store extends IndexedStoreName> {
	entries: Entries<Store>
	notedChanges: number
}

/** @returns undefined when there is no snapshot that can be relied on. */
const readStoredState = async <Store extends IndexedStoreName>(
	tx: IndexTransaction<'readonly' | 'readwrite'>,
	storeName: Store,
): Promise<StoredState<Store> | undefined> => {
	const [snapshot, changes, count] = await Promise.all([
		tx.objectStore('libraryIndex').get(storeName),
		tx.objectStore('libraryIndexChanges').getAllKeys(keyRangeIndexChanges(storeName)),
		tx.objectStore(storeName).count(),
	])
	if (snapshot?.version !== SNAPSHOT_VERSION) {
		return undefined
	}

	const entries: Entries<Store> = new Map(
		(snapshot.entries as LibraryIndexEntries[Store][]).map((entry) => [entry.id, entry]),
	)
	await readRecords(
		tx,
		storeName,
		changes.map(([, id]) => id),
		entries,
	)

	return entries.size === count ? { entries, notedChanges: changes.length } : undefined
}

const readWholeStore = async <Store extends IndexedStoreName>(
	tx: IndexTransaction<'readwrite'>,
	storeName: Store,
): Promise<Entries<Store>> => {
	const store = tx.objectStore(storeName)
	const entries: Entries<Store> = new Map()
	let range: ReturnType<typeof keyRangeAfter> | undefined
	for (;;) {
		const batch = await store.getAll(range, READ_BATCH_SIZE)
		for (const value of batch) {
			entries.set(value.id, toEntry[storeName](value as AppDB[Store]['value']))
		}
		const last = batch.at(-1)
		if (!last || batch.length < READ_BATCH_SIZE) {
			return entries
		}

		range = keyRangeAfter(last.id)
	}
}

/** Works from what is stored rather than from memory, which can be behind other tabs. */
const writeSnapshot = async <Store extends IndexedStoreName>(
	storeName: Store,
): Promise<Entries<Store>> => {
	const tx = await openTransaction(storeName, 'readwrite')
	const stored = await readStoredState(tx, storeName)
	const entries = stored?.entries ?? (await readWholeStore(tx, storeName))
	await Promise.all([
		tx
			.objectStore('libraryIndex')
			.put({ version: SNAPSHOT_VERSION, entries: [...entries.values()] }, storeName),
		tx.objectStore('libraryIndexChanges').delete(keyRangeIndexChanges(storeName)),
		tx.done,
	])

	return entries
}

const load = async <Store extends IndexedStoreName>(
	storeName: Store,
): Promise<StoredState<Store>> => {
	const tx = await openTransaction(storeName, 'readonly')
	const stored = await readStoredState(tx, storeName)
	await tx.done

	return stored ?? { entries: await writeSnapshot(storeName), notedChanges: 0 }
}

type SortableKey = number | string | readonly SortableKey[]

const compareKeys = (a: SortableKey, b: SortableKey): number => {
	if (Array.isArray(a) && Array.isArray(b)) {
		for (let index = 0; index < Math.min(a.length, b.length); index += 1) {
			const result = compareKeys(a[index] as SortableKey, b[index] as SortableKey)
			if (result !== 0) {
				return result
			}
		}

		return a.length - b.length
	}

	if (typeof a !== typeof b) {
		return typeof a === 'number' ? -1 : 1
	}

	if (a === b) {
		return 0
	}

	return a < b ? -1 : 1
}

const isSortable = (key: unknown): key is SortableKey =>
	typeof key === 'string' ||
	(typeof key === 'number' && !Number.isNaN(key)) ||
	(Array.isArray(key) && key.every(isSortable))

const getSortKey = (
	entry: LibraryIndexEntries[IndexedStoreName],
	sort: string,
): SortableKey | undefined => {
	let key: unknown
	if (sort === 'byAlbumSorted') {
		const { album, discNo, trackNo, name } = entry as TrackIndexEntry
		key = [album, discNo, trackNo, name]
	} else if (sort === 'artists') {
		// An index with an entry for each artist lists a song by the first of them.
		const artists = 'artists' in entry ? entry.artists.toSorted(compareKeys) : []
		key = artists[0]
	} else {
		key = entry[sort as keyof typeof entry]
	}

	return isSortable(key) ? key : undefined
}

class StoreIndex<Store extends IndexedStoreName> {
	readonly #storeName: Store
	#loading: Promise<Entries<Store>> | undefined
	#entries: Entries<Store> | undefined
	/** Changed since they were read. */
	readonly #outdated = new Set<number>()
	readonly #sorted = new Map<string, LibraryIndexEntries[Store][]>()
	#notedChanges = 0

	constructor(storeName: Store) {
		this.#storeName = storeName
	}

	invalidate(id: number): void {
		// Before the first use there is nothing to keep up to date.
		if (this.#loading || this.#entries) {
			this.#outdated.add(id)
		}
	}

	reset(): void {
		this.#loading = undefined
		this.#entries = undefined
		this.#outdated.clear()
		this.#sorted.clear()
		this.#notedChanges = 0
	}

	getEntries(): Promise<Entries<Store>> {
		// While a read is going on nothing is marked as outdated, but the entries still are.
		if (this.#entries && this.#outdated.size === 0 && !this.#loading) {
			return Promise.resolve(this.#entries)
		}

		this.#loading ??= this.#update().finally(() => {
			this.#loading = undefined
		})

		return this.#loading
	}

	/** Ordered like the index of the same name in the database. */
	async getSorted(sort: string): Promise<readonly LibraryIndexEntries[Store][]> {
		const entries = await this.getEntries()
		const existing = this.#sorted.get(sort)
		if (existing) {
			return existing
		}

		const keyed: { key: SortableKey; entry: LibraryIndexEntries[Store] }[] = []
		for (const entry of entries.values()) {
			const key = getSortKey(entry, sort)
			if (key !== undefined) {
				keyed.push({ key, entry })
			}
		}
		keyed.sort((a, b) => compareKeys(a.key, b.key) || a.entry.id - b.entry.id)
		const sorted = keyed.map(({ entry }) => entry)
		this.#sorted.set(sort, sorted)

		return sorted
	}

	async #update(): Promise<Entries<Store>> {
		if (!this.#entries) {
			const { entries, notedChanges } = await load(this.#storeName)
			this.#entries = entries
			this.#notedChanges = notedChanges
		}

		const entries = this.#entries
		while (this.#outdated.size > 0) {
			const ids = [...this.#outdated]
			this.#outdated.clear()
			this.#notedChanges += ids.length
			try {
				const tx = await openTransaction(this.#storeName, 'readonly')
				await readRecords(tx, this.#storeName, ids, entries)
			} catch (error) {
				for (const id of ids) {
					this.#outdated.add(id)
				}
				throw error
			} finally {
				this.#sorted.clear()
			}
		}

		if (this.#notedChanges > MAX_NOTED_CHANGES) {
			this.#notedChanges = 0
			writeSnapshot(this.#storeName).catch((error: unknown) => {
				console.warn('Could not save the library index', error)
			})
		}

		return entries
	}
}

const indexes = {
	tracks: new StoreIndex('tracks'),
	albums: new StoreIndex('albums'),
	artists: new StoreIndex('artists'),
}

if (!import.meta.env.SSR) {
	onDatabaseChange((changes) => {
		for (const change of changes) {
			if (isIndexedStore(change.storeName) && 'key' in change) {
				indexes[change.storeName].invalidate(change.key as number)
			}
		}
	})
}

/** The result is shared and must not be modified. */
export const getLibraryIndex = <Store extends IndexedStoreName>(
	storeName: Store,
): Promise<ReadonlyMap<number, LibraryIndexEntries[Store]>> =>
	(indexes[storeName] as unknown as StoreIndex<Store>).getEntries()

/** The result is shared and must not be modified. */
export const getSortedLibraryIndex = <Store extends IndexedStoreName>(
	storeName: Store,
	sort: string,
): Promise<readonly LibraryIndexEntries[Store][]> =>
	(indexes[storeName] as unknown as StoreIndex<Store>).getSorted(sort)

/**
 * Used for testing only.
 * @public
 */
export const clearLibraryIndexMemory = (): void => {
	for (const index of Object.values(indexes)) {
		index.reset()
	}
}
