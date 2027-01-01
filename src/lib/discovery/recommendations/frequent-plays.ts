import { dbGetRecentPlays, type RecentPlay } from '#lib/library/play-history-actions.ts'
import { getSongKey, songFromTrack } from '../song.ts'
import { getSongSignals } from './signals.ts'

const HISTORY_SIZE = 100

export interface ListeningOverview {
	/** Newest first. */
	recent: RecentPlay[]
	/** Most played first, songs played equally often from the newest to the oldest. */
	frequent: RecentPlay[]
}

const getPlayKey = ({ track, entry }: RecentPlay): string => {
	const { title, artist } = track
		? songFromTrack(track, '')
		: { title: entry.snapshot?.name ?? '', artist: entry.snapshot?.artist ?? '' }

	return getSongKey(title, artist)
}

/** Both come from the history, the counts of plays only decide about the order. */
export const getListeningOverview = async (limits: {
	recent: number
	frequent: number
}): Promise<ListeningOverview> => {
	const [history, signals] = await Promise.all([dbGetRecentPlays(HISTORY_SIZE), getSongSignals()])
	const playCounts = new Map(signals.map(({ key, plays }) => [key, plays]))

	// The same song can be played from the library and as a stream.
	const songs = new Map<string, RecentPlay>()
	for (const play of history) {
		const key = getPlayKey(play)
		if (!songs.has(key)) {
			songs.set(key, play)
		}
	}
	const frequent = [...songs]
		.sort(([a], [b]) => (playCounts.get(b) ?? 0) - (playCounts.get(a) ?? 0))
		.slice(0, limits.frequent)
		.map(([, play]) => play)

	return { recent: history.slice(0, limits.recent), frequent }
}
