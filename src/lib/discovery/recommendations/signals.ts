import { getDatabase } from '#lib/db/database.ts'
import type { PlayHistorySnapshot, SongSignal } from '#lib/db/entities.ts'
import { dispatchDatabaseChangedEvent } from '#lib/db/events.ts'
import { getSavedYouTubeVideoId } from '#lib/library/discovery-tracks.ts'
import { knownOrUndefined } from '#lib/library/format.ts'
import {
	type DiscoverySong,
	getSongArtists,
	getSongKey,
	songFromTrack,
	splitArtistCredit,
	UNKNOWN_ALBUM,
} from '../song.ts'

export type ListeningOutcome = 'played' | 'completed' | 'skipped'

type SongDescription = Pick<
	SongSignal,
	| 'title'
	| 'artist'
	| 'artists'
	| 'album'
	| 'artworkUrl'
	| 'duration'
	| 'genre'
	| 'youtubeVideoId'
>

const MAX_SIGNALS = 3000
const PRUNED_SIGNALS = 200

const describeSong = (song: DiscoverySong): SongDescription => ({
	title: song.title,
	artist: song.artist,
	artists: getSongArtists(song),
	album: song.album === UNKNOWN_ALBUM ? '' : song.album,
	artworkUrl: song.artwork,
	duration: song.duration,
	genre: song.genre,
	youtubeVideoId: song.videoId || undefined,
})

const describeTrack = async (trackId: number): Promise<SongDescription | undefined> => {
	const db = await getDatabase()
	const track = await db.get('tracks', trackId)
	const isDescribed = track?.artists.some((artist) => knownOrUndefined(artist) !== undefined)

	return track && isDescribed
		? describeSong(songFromTrack(track, getSavedYouTubeVideoId(track) ?? ''))
		: undefined
}

const describeSnapshot = (snapshot: PlayHistorySnapshot): SongDescription => ({
	title: snapshot.name,
	artist: snapshot.artist,
	artists: splitArtistCredit(snapshot.artist),
	album: snapshot.album,
	artworkUrl: snapshot.artworkUrl,
	duration: snapshot.duration,
	youtubeVideoId: snapshot.youtubeVideoId,
})

/** Applies one change to the signal of every song, creating the missing ones. */
const updateSignals = async (
	songs: readonly SongDescription[],
	update: (signal: SongSignal) => Partial<SongSignal>,
): Promise<void> => {
	const db = await getDatabase()
	const tx = db.transaction('songSignals', 'readwrite')
	const updatedAt = Date.now()
	for (const song of songs) {
		const key = getSongKey(song.title, song.artist)
		const existing = await tx.store.get(key)
		const signal: SongSignal = {
			plays: 0,
			completions: 0,
			skips: 0,
			impressions: 0,
			...existing,
			...song,
			genre: song.genre ?? existing?.genre,
			artworkUrl: song.artworkUrl || (existing?.artworkUrl ?? ''),
			youtubeVideoId: song.youtubeVideoId ?? existing?.youtubeVideoId,
			key,
			updatedAt,
		}
		await tx.store.put({ ...signal, ...update(signal) })
	}

	if ((await tx.store.count()) > MAX_SIGNALS) {
		let cursor = await tx.store.index('updatedAt').openCursor()
		for (let i = 0; cursor && i < PRUNED_SIGNALS; i += 1) {
			await cursor.delete()
			cursor = await cursor.continue()
		}
	}
	await tx.done

	dispatchDatabaseChangedEvent({ storeName: 'songSignals' })
}

/** Remembers how a play ended. A library track is described by its id, a stream by its snapshot. */
export const recordListening = async (
	source: number | PlayHistorySnapshot,
	outcome: ListeningOutcome,
): Promise<void> => {
	const song = typeof source === 'number' ? await describeTrack(source) : describeSnapshot(source)
	if (!song) {
		return
	}

	const now = Date.now()
	await updateSignals([song], (signal) =>
		outcome === 'skipped'
			? { skips: signal.skips + 1, lastSkippedAt: now }
			: {
					plays: signal.plays + 1,
					completions: signal.completions + (outcome === 'completed' ? 1 : 0),
					impressions: 0,
					lastPlayedAt: now,
				},
	)
}

export const recordImpressions = (songs: readonly DiscoverySong[]): Promise<void> =>
	updateSignals(songs.map(describeSong), (signal) => ({ impressions: signal.impressions + 1 }))

export const setSongDismissed = (song: DiscoverySong, isDismissed: boolean): Promise<void> =>
	updateSignals([describeSong(song)], () => ({
		dismissedAt: isDismissed ? Date.now() : undefined,
	}))

export const getSongSignals = async (): Promise<SongSignal[]> => {
	const db = await getDatabase()

	return db.getAll('songSignals')
}
