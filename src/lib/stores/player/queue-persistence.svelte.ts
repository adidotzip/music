import type { DiscoverySong } from '#lib/discovery/song.ts'
import { getPersistedValue } from '#lib/helpers/persist.svelte.ts'
import type { ExternalTrackRegistry } from './external-tracks.ts'
import type { QueueOrigin, QueuePosition, QueueStore } from './queue.svelte.ts'
import type { QueueItem } from './queue-entry.ts'

const ROWS_KEY = 'queueRows'
const POSITION_KEY = 'queuePosition'

/** Long queues are stored often, so a row is only a pair of numbers. */
type StoredRow = [entryId: number, trackId: number]

interface StoredRows {
	source: StoredRow[]
	/** Ids of the source rows in their order before shuffle. */
	orderBeforeShuffle: number[] | null
	origin: QueueOrigin | null
	manual: StoredRow[]
	/** Streamed songs, which the database does not know. */
	streamed?: [id: number, song: DiscoverySong][]
}

const store = (key: string, value: StoredRows | QueuePosition): void => {
	try {
		localStorage.setItem(`snaeplayer-player.${key}`, JSON.stringify(value))
	} catch (error) {
		// The queue still works, it will only be gone after a restart.
		console.warn('The queue could not be stored', error)
	}
}

const toStoredRow = ({ entryId, trackId }: QueueItem): StoredRow => [entryId, trackId]
const toRow = ([entryId, trackId]: StoredRow): QueueItem => ({ entryId, trackId })

const restoreQueue = (queue: QueueStore, externalTracks: ExternalTrackRegistry): void => {
	const rows = getPersistedValue<StoredRows>('player', ROWS_KEY)
	const position = getPersistedValue<QueuePosition>('player', POSITION_KEY)
	if (!(rows && position)) {
		return
	}

	const source = rows.source.map(toRow)
	const sourceById = new Map(source.map((row) => [row.entryId, row]))
	const order = rows.orderBeforeShuffle?.map((entryId) => sourceById.get(entryId))
	const { current, nextIndex } = position
	// Both are stored one after the other, so the app can have been closed in between.
	const isConsistent =
		current !== null &&
		(current.layer === 'manual' || source[nextIndex - 1]?.entryId === current.entryId)
	if (!isConsistent) {
		return
	}

	externalTracks.restore(rows.streamed ?? [])
	queue.restore(
		{
			source,
			sourceBeforeShuffle: order?.filter((row) => row !== undefined) ?? null,
			origin: rows.origin,
			manual: rows.manual.map(toRow),
		},
		position,
	)
}

/** Brings the queue of the last session back and keeps it for the next one. */
export const persistQueue = (queue: QueueStore, externalTracks: ExternalTrackRegistry): void => {
	restoreQueue(queue, externalTracks)

	$effect(() => {
		const { source, sourceBeforeShuffle, origin, manual } = queue.getRows()
		store(ROWS_KEY, {
			source: source.map(toStoredRow),
			orderBeforeShuffle: sourceBeforeShuffle?.map(({ entryId }) => entryId) ?? null,
			origin,
			manual: manual.map(toStoredRow),
			streamed: externalTracks.getSongs(queue.getReachableTrackIds()),
		})
	})
	$effect(() => {
		store(POSITION_KEY, queue.getPosition())
	})
}
