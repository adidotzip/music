import type { SongSignal } from '#lib/db/entities.ts'
import { DAY_MS } from '../remote-cache.ts'
import { type DiscoverySong, getSongArtists, getSongKey, normalizeSongArtist } from '../song.ts'

/** A song the listener has, with the ways it is part of the library. */
export interface LibrarySong {
	title: string
	artist: string
	artists: string[]
	genre?: string
	/** The song itself, when it can be recommended again. */
	song?: DiscoverySong
	isFavorite: boolean
	/** Playlists the listener put it in, imported ones excluded. */
	playlistCount: number
	/** Part of an imported playlist, which says little about each single song. */
	isImported: boolean
	/** Its audio is on this device. */
	isStored: boolean
}

export interface TasteArtist {
	name: string
	/** 1 for the favourite artist, others relative to it. */
	affinity: number
}

export interface LikedSong {
	song: DiscoverySong
	affinity: number
	isFavorite: boolean
	lastPlayedAt?: number
}

export interface TasteProfile {
	/** By normalized name, strongest first. */
	artists: ReadonlyMap<string, TasteArtist>
	/** By normalized genre, 1 for the strongest. */
	genres: ReadonlyMap<string, number>
	/** Streamable songs with a positive affinity, strongest first. */
	likedSongs: readonly LikedSong[]
	signals: ReadonlyMap<string, SongSignal>
	/** Songs that already are in the library in any way. */
	knownSongs: ReadonlySet<string>
}

const LISTENING_HALF_LIFE_MS = 30 * DAY_MS
const FAVORITE_WEIGHT = 3
const PLAYLIST_WEIGHT = 1
const IMPORTED_WEIGHT = 0.15
const STORED_WEIGHT = 0.4
const PLAY_WEIGHT = 0.6
const COMPLETION_WEIGHT = 0.8
const SKIP_WEIGHT = 0.9
const DISMISSED_WEIGHT = 4
/** Guests of a song count less than the artist it belongs to. */
const FEATURED_ARTIST_FACTOR = 0.4
const MIN_SKIPS_TO_AVOID = 2

const getDecay = (timestamp: number | undefined, now: number): number =>
	timestamp === undefined ? 0 : 0.5 ** (Math.max(0, now - timestamp) / LISTENING_HALF_LIFE_MS)

/** Recent listening counts most, and every further play of the same song counts less. */
const getListeningAffinity = (signal: SongSignal, now: number): number => {
	const liked =
		Math.log2(1 + signal.plays * PLAY_WEIGHT + signal.completions * COMPLETION_WEIGHT) *
		getDecay(signal.lastPlayedAt, now)
	const disliked = Math.log2(1 + signal.skips) * SKIP_WEIGHT * getDecay(signal.lastSkippedAt, now)

	return liked - disliked - (signal.dismissedAt === undefined ? 0 : DISMISSED_WEIGHT)
}

const getLibraryAffinity = (song: LibrarySong): number =>
	(song.isFavorite ? FAVORITE_WEIGHT : 0) +
	Math.min(song.playlistCount, 3) * PLAYLIST_WEIGHT +
	(song.isImported ? IMPORTED_WEIGHT : 0) +
	(song.isStored ? STORED_WEIGHT : 0)

/** Skipped more often than played, or explicitly dismissed. */
export const isAvoided = (signal: SongSignal | undefined): boolean =>
	signal !== undefined &&
	(signal.dismissedAt !== undefined ||
		(signal.skips >= MIN_SKIPS_TO_AVOID && signal.skips > signal.plays))

const songFromSignal = (signal: SongSignal): DiscoverySong | undefined =>
	signal.youtubeVideoId
		? {
				trackId: signal.youtubeVideoId,
				videoId: signal.youtubeVideoId,
				title: signal.title,
				artist: signal.artist,
				artists: signal.artists,
				album: signal.album,
				artwork: signal.artworkUrl,
				duration: signal.duration,
				genre: signal.genre,
				isExplicit: false,
			}
		: undefined

interface Evidence {
	song?: DiscoverySong
	artists: string[]
	genre?: string
	affinity: number
	isFavorite: boolean
	signal?: SongSignal
}

const collectEvidence = (
	library: readonly LibrarySong[],
	signals: ReadonlyMap<string, SongSignal>,
	now: number,
): Map<string, Evidence> => {
	const evidence = new Map<string, Evidence>()
	for (const item of library) {
		const key = getSongKey(item.title, item.artist)
		const previous = evidence.get(key)
		evidence.set(key, {
			song: previous?.song ?? item.song,
			artists: item.artists,
			genre: item.genre ?? previous?.genre,
			affinity: Math.max(getLibraryAffinity(item), previous?.affinity ?? 0),
			isFavorite: item.isFavorite || previous?.isFavorite === true,
		})
	}

	for (const [key, signal] of signals) {
		const previous = evidence.get(key)
		evidence.set(key, {
			song: previous?.song ?? songFromSignal(signal),
			artists: previous?.artists ?? signal.artists,
			genre: previous?.genre ?? signal.genre,
			affinity: (previous?.affinity ?? 0) + getListeningAffinity(signal, now),
			isFavorite: previous?.isFavorite ?? false,
			signal,
		})
	}

	return evidence
}

const addTo = (scores: Map<string, number>, key: string, value: number): void => {
	scores.set(key, (scores.get(key) ?? 0) + value)
}

/** Dampened, so that owning a whole discography does not drown everything else. */
const toRelative = (scores: ReadonlyMap<string, number>): [string, number][] => {
	const positive = [...scores]
		.filter(([, score]) => score > 0)
		.map(([key, score]): [string, number] => [key, Math.sqrt(score)])
		.sort(([, a], [, b]) => b - a)
	const strongest = positive[0]?.[1] ?? 1

	return positive.map(([key, score]) => [key, score / strongest])
}

/** Condenses the library and the listening history into what the listener likes. */
export const createTasteProfile = (
	library: readonly LibrarySong[],
	songSignals: readonly SongSignal[],
	now: number,
): TasteProfile => {
	const signals = new Map(songSignals.map((signal) => [signal.key, signal]))
	const evidence = collectEvidence(library, signals, now)
	const artistNames = new Map<string, string>()
	const artistScores = new Map<string, number>()
	const genreScores = new Map<string, number>()
	const likedSongs: LikedSong[] = []

	for (const { artists, genre, affinity, song, isFavorite, signal } of evidence.values()) {
		for (const [index, name] of artists.entries()) {
			const key = normalizeSongArtist(name)
			if (key) {
				artistNames.set(key, artistNames.get(key) ?? name)
				addTo(artistScores, key, index === 0 ? affinity : affinity * FEATURED_ARTIST_FACTOR)
			}
		}
		if (genre) {
			addTo(genreScores, genre.toLowerCase(), affinity)
		}
		if (song && affinity > 0 && !isAvoided(signal)) {
			likedSongs.push({ song, affinity, isFavorite, lastPlayedAt: signal?.lastPlayedAt })
		}
	}

	return {
		artists: new Map(
			toRelative(artistScores).map(([key, affinity]) => [
				key,
				{ name: artistNames.get(key) ?? key, affinity },
			]),
		),
		genres: new Map(toRelative(genreScores)),
		likedSongs: likedSongs.sort((a, b) => b.affinity - a.affinity),
		signals,
		knownSongs: new Set(library.map((item) => getSongKey(item.title, item.artist))),
	}
}

/** Affinity of the strongest credited artist, 0 for artists the listener does not know. */
export const getArtistAffinity = (
	profile: TasteProfile,
	song: Pick<DiscoverySong, 'artist' | 'artists'>,
): number =>
	Math.max(
		0,
		...getSongArtists(song).map(
			(name) => profile.artists.get(normalizeSongArtist(name))?.affinity ?? 0,
		),
	)
