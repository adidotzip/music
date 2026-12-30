import { DAY_MS } from '../remote-cache.ts'
import { type DiscoverySong, getSongKey, normalizeSongArtist } from '../song.ts'
import { getArtistAffinity, isAvoided, type TasteProfile } from './taste-profile.ts'

/** Songs from one origin, best first. */
export interface CandidatePool {
	songs: readonly DiscoverySong[]
	/** How much the origin says about the listener, from 0 to 1. */
	relevance: number
}

export interface RankingOptions {
	profile: TasteProfile
	now: number
	/** Varies the order. The same seed always leads to the same one. */
	seed: string
	limit: number
	/** Songs shown elsewhere, which should not appear twice. */
	excludedKeys?: ReadonlySet<string>
	maxPerArtist?: number
	/** Leaves out artists the listener already knows. */
	onlyNewArtists?: boolean
	/** Leaves out songs that already are in the library. */
	onlyNewSongs?: boolean
}

const RECENT_PLAY_MS = 3 * DAY_MS
const MAX_IMPRESSION_PENALTY = 0.4

/** FNV-1a, mapped to the range from 0 to 1. */
export const hashToUnit = (value: string): number => {
	let hash = 0x81_1c_9d_c5
	for (let i = 0; i < value.length; i += 1) {
		hash = Math.imul(hash ^ value.charCodeAt(i), 0x01_00_01_93)
	}

	return (hash >>> 0) / 0xff_ff_ff_ff
}

export const getDiscoverySongKey = (song: DiscoverySong): string =>
	getSongKey(song.title, song.artist)

const scoreCandidate = (
	song: DiscoverySong,
	key: string,
	relevance: number,
	rank: number,
	{ profile, now, seed }: RankingOptions,
): number => {
	const signal = profile.signals.get(key)
	const affinity = getArtistAffinity(profile, song)
	const genreAffinity = song.genre ? (profile.genres.get(song.genre.toLowerCase()) ?? 0) : 0
	const wasPlayedRecently =
		signal?.lastPlayedAt !== undefined && now - signal.lastPlayedAt < RECENT_PLAY_MS

	return (
		affinity * 0.4 +
		genreAffinity * 0.1 +
		relevance * 0.35 +
		0.15 / (1 + rank * 0.25) +
		// Room for artists the listener has not met yet.
		(affinity === 0 ? 0.15 : 0) +
		hashToUnit(`${seed}:${key}`) * 0.2 -
		(wasPlayedRecently ? 0.5 : 0) -
		(signal ? Math.min(MAX_IMPRESSION_PENALTY, signal.impressions * 0.08) : 0) -
		(signal && signal.skips > 0 ? 0.15 * Math.min(signal.skips, 3) : 0)
	)
}

/**
 * Orders the songs of all pools by how well they fit the listener. Avoided songs never
 * appear, and no artist takes over the list.
 */
export const rankSongs = (
	pools: readonly CandidatePool[],
	options: RankingOptions,
): DiscoverySong[] => {
	const { profile, excludedKeys, limit, maxPerArtist = 2, onlyNewArtists, onlyNewSongs } = options
	const candidates = new Map<string, { song: DiscoverySong; score: number }>()
	for (const { songs, relevance } of pools) {
		for (const [rank, song] of songs.entries()) {
			const key = getDiscoverySongKey(song)
			const isExcluded =
				!song.videoId ||
				song.isUnavailable ||
				excludedKeys?.has(key) ||
				isAvoided(profile.signals.get(key)) ||
				(onlyNewSongs && profile.knownSongs.has(key)) ||
				(onlyNewArtists && getArtistAffinity(profile, song) > 0)
			if (isExcluded) {
				continue
			}

			const score = scoreCandidate(song, key, relevance, rank, options)
			const previous = candidates.get(key)
			// Songs several origins agree on are the safest choice.
			candidates.set(key, {
				song: previous?.song ?? song,
				score: previous ? Math.max(previous.score, score) + 0.08 : score,
			})
		}
	}

	const picked: DiscoverySong[] = []
	const countByArtist = new Map<string, number>()
	for (const { song } of [...candidates.values()].sort((a, b) => b.score - a.score)) {
		if (picked.length === limit) {
			break
		}

		const artist = normalizeSongArtist(song.artists?.[0] ?? song.artist)
		const count = countByArtist.get(artist) ?? 0
		if (count < maxPerArtist) {
			countByArtist.set(artist, count + 1)
			picked.push(song)
		}
	}

	return picked
}

/** Alternates between familiar and new songs, so that a mix neither bores nor alienates. */
export const interleave = (
	familiar: readonly DiscoverySong[],
	fresh: readonly DiscoverySong[],
	limit: number,
): DiscoverySong[] => {
	const mixed = new Map<string, DiscoverySong>()
	for (let i = 0; i < Math.max(familiar.length, fresh.length) && mixed.size < limit; i += 1) {
		for (const song of [familiar[i], fresh[i]]) {
			if (song && mixed.size < limit) {
				const key = getDiscoverySongKey(song)
				mixed.set(key, mixed.get(key) ?? song)
			}
		}
	}

	return [...mixed.values()]
}
