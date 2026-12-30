import {
	type ArtistProfile,
	findArtist,
	getArtistProfile,
	getRelatedSongs,
	searchPlaylists,
	searchSongs,
} from '../catalog.ts'
import type { InnerTubeRelease, InnerTubeSearchEntity } from '../innertube.ts'
import {
	type DiscoverySong,
	getSongArtists,
	normalizeSongArtist,
	normalizeSongTitle,
} from '../song.ts'
import { type LibrarySnapshot, readLibrarySnapshot } from './library-snapshot.ts'
import {
	type CandidatePool,
	getDiscoverySongKey,
	hashToUnit,
	interleave,
	type RankingOptions,
	rankSongs,
} from './ranking.ts'
import { getSongSignals } from './signals.ts'
import {
	createTasteProfile,
	isAvoided,
	type LikedSong,
	type TasteArtist,
	type TasteProfile,
} from './taste-profile.ts'

export interface HomeRelease extends InnerTubeRelease {
	artist: string
}

export interface HomeMix {
	/** Position among the mixes of the day, starting at 1. */
	number: number
	/** Artists the mix is built around, most important first. */
	artists: string[]
	songs: DiscoverySong[]
}

/** Every list is empty when there is nothing meaningful to show in it. */
export interface DiscoveryHome {
	madeForYou: DiscoverySong[]
	mixes: HomeMix[]
	basedOnListening: DiscoverySong[]
	similarToFavorites: DiscoverySong[]
	newReleases: HomeRelease[]
	albums: HomeRelease[]
	artists: InnerTubeSearchEntity[]
	somethingNew: DiscoverySong[]
	trending: DiscoverySong[]
	playlists: InnerTubeSearchEntity[]
}

const TRENDING_QUERY = 'top songs'
const CONCURRENT_REQUESTS = 3
const FAVORITE_ARTISTS = 3
/** Artists further down the list that take turns, so that not every day looks the same. */
const ROTATING_ARTISTS = 2
const ROTATION_SIZE = 15
const SEEDS_PER_SECTION = 2
const SONGS_PER_SECTION = 12
const MADE_FOR_YOU_SONGS = 16
const MIX_SONGS = 25
/** Fewer items than this look like a mistake rather than a recommendation. */
const MIN_SECTION_SONGS = 4
const MIN_SECTION_ITEMS = 2
const MAX_SECTION_ITEMS = 12
const RELEASES_PER_ARTIST = 3

interface ArtistSeed extends TasteArtist {
	key: string
	profile: ArtistProfile
}

interface RequestLog {
	succeeded: number
	error?: unknown
}

/** Runs a few requests at a time. Failed ones are left out, the rest stays useful. */
const loadAll = async <T, R>(
	items: readonly T[],
	load: (item: T) => Promise<R>,
	log: RequestLog,
): Promise<(R | undefined)[]> => {
	const results: (R | undefined)[] = items.map(() => undefined)
	const pending = items.entries()
	const worker = async () => {
		for (const [index, item] of pending) {
			try {
				results[index] = await load(item)
				log.succeeded += 1
			} catch (error) {
				console.warn('A recommendation source is not available', error)
				log.error = error
			}
		}
	}
	await Promise.all(Array.from({ length: CONCURRENT_REQUESTS }, worker))

	return results
}

const shuffleBySeed = <T>(items: readonly T[], seed: string, key: (item: T) => string): T[] =>
	items
		.map((item) => ({ item, order: hashToUnit(`${seed}:${key(item)}`) }))
		.sort((a, b) => a.order - b.order)
		.map(({ item }) => item)

const pickArtists = (profile: TasteProfile, seed: string): (TasteArtist & { key: string })[] => {
	const artists = [...profile.artists].map(([key, artist]) => ({ key, ...artist }))
	const rotation = artists.slice(FAVORITE_ARTISTS, ROTATION_SIZE)

	return [
		...artists.slice(0, FAVORITE_ARTISTS),
		...shuffleBySeed(rotation, seed, ({ key }) => key).slice(0, ROTATING_ARTISTS),
	]
}

/** One song per artist, so that the seeds lead into different directions. */
const pickSeeds = (songs: readonly LikedSong[], count: number): DiscoverySong[] => {
	const seeds = new Map<string, DiscoverySong>()
	for (const { song } of songs) {
		const artist = normalizeSongArtist(getSongArtists(song)[0] ?? '')
		if (seeds.size < count && !seeds.has(artist)) {
			seeds.set(artist, song)
		}
	}

	return [...seeds.values()]
}

const isBy = (song: DiscoverySong, artistKey: string): boolean =>
	getSongArtists(song).some((name) => normalizeSongArtist(name) === artistKey)

const orNothing = <T>(items: T[], minimum: number): T[] => (items.length < minimum ? [] : items)

const getReleases = (
	artists: readonly ArtistSeed[],
	isWanted: (release: InnerTubeRelease) => boolean,
	getItems: (profile: ArtistProfile) => readonly InnerTubeRelease[],
): HomeRelease[] => {
	const releases = new Map<string, HomeRelease>()
	const shelves = artists.map(({ profile }) =>
		getItems(profile)
			.filter(isWanted)
			.slice(0, RELEASES_PER_ARTIST)
			.map((release) => ({ ...release, artist: profile.name })),
	)
	// Takes turns between the artists, so that all of them are visible right away.
	for (let i = 0; i < RELEASES_PER_ARTIST; i += 1) {
		for (const shelf of shelves) {
			const release = shelf[i]
			if (release) {
				releases.set(release.id, release)
			}
		}
	}

	return orNothing([...releases.values()].slice(0, MAX_SECTION_ITEMS), MIN_SECTION_ITEMS)
}

/** Artists that several favourites have in common come first. */
const getRelatedArtists = (
	artists: readonly ArtistSeed[],
	profile: TasteProfile,
	seed: string,
): InnerTubeSearchEntity[] => {
	const candidates = new Map<string, { artist: InnerTubeSearchEntity; score: number }>()
	for (const { affinity, profile: artistProfile } of artists) {
		for (const artist of artistProfile.related) {
			const key = normalizeSongArtist(artist.title)
			if (profile.artists.has(key)) {
				continue
			}

			const previous = candidates.get(artist.id)?.score ?? hashToUnit(`${seed}:${key}`) * 0.3
			candidates.set(artist.id, { artist, score: previous + affinity })
		}
	}

	return orNothing(
		[...candidates.values()]
			.sort((a, b) => b.score - a.score)
			.slice(0, MAX_SECTION_ITEMS)
			.map(({ artist }) => artist),
		MIN_SECTION_ITEMS,
	)
}

const loadArtist = async (
	artist: TasteArtist & { key: string },
): Promise<ArtistSeed | undefined> => {
	const entity = await findArtist(artist.name)

	return entity ? { ...artist, profile: await getArtistProfile(entity.id) } : undefined
}

const getPlaylistQueries = (profile: TasteProfile): string[] => {
	const [artist] = profile.artists.values()
	const [genre] = profile.genres.keys()
	const queries = [artist?.name, genre && `${genre} mix`].filter((query) => query !== undefined)

	return queries.length > 0 ? queries : ['top hits']
}

const createMixes = (
	artists: readonly ArtistSeed[],
	relatedByArtist: ReadonlyMap<string, readonly DiscoverySong[]>,
	profile: TasteProfile,
	ranking: Omit<RankingOptions, 'limit'>,
): HomeMix[] =>
	artists
		.flatMap((artist) => {
			const related = relatedByArtist.get(artist.key) ?? []
			const relatedArtists = new Set(
				related.map((song) => normalizeSongArtist(getSongArtists(song)[0] ?? '')),
			)
			const familiar = profile.likedSongs
				.map(({ song }) => song)
				.filter(
					(song) =>
						isBy(song, artist.key) ||
						[...relatedArtists].some((key) => key !== '' && isBy(song, key)),
				)
				.slice(0, MIX_SONGS)
			const fresh = rankSongs(
				[
					{ songs: related, relevance: 1 },
					{ songs: artist.profile.songs, relevance: 0.8 },
				],
				{
					...ranking,
					seed: `${ranking.seed}:${artist.key}`,
					limit: MIX_SONGS,
					maxPerArtist: 4,
				},
			)
			const songs = interleave(familiar, fresh, MIX_SONGS)
			const names = [
				artist.profile.name,
				...songs
					.map((song) => getSongArtists(song)[0])
					.filter((name) => name !== undefined && name !== artist.profile.name),
			]

			return songs.length < MIN_SECTION_SONGS * 2
				? []
				: [{ artists: [...new Set(names)].slice(0, 3) as string[], songs }]
		})
		.map((mix, index) => ({ number: index + 1, ...mix }))

const collectPlaylists = (
	results: readonly (readonly InnerTubeSearchEntity[] | undefined)[],
	library: LibrarySnapshot,
): InnerTubeSearchEntity[] => {
	const playlists = new Map(
		results
			.flatMap((entities) => entities?.slice(0, MAX_SECTION_ITEMS / 2) ?? [])
			.filter(({ id }) => !library.importedPlaylistIds.has(id))
			.map((entity) => [entity.id, entity]),
	)

	return orNothing([...playlists.values()], MIN_SECTION_ITEMS)
}

/** Early in the year most recent music still carries the previous one. */
const getNewReleaseYear = (now: Date): number =>
	now.getMonth() < 3 ? now.getFullYear() - 1 : now.getFullYear()

/** Charts keep their order, only songs the listener rejected are left out. */
const rankTrending = (songs: readonly DiscoverySong[], profile: TasteProfile): DiscoverySong[] =>
	orNothing(
		songs
			.filter((song) => !isAvoided(profile.signals.get(getDiscoverySongKey(song))))
			.slice(0, SONGS_PER_SECTION),
		MIN_SECTION_SONGS,
	)

export interface HomeOptions {
	now: Date
	/** Changes what is picked and in which order. Constant during a day. */
	seed: string
}

/**
 * Builds the personal part of Discovery. The library, the history and everything derived
 * from them stay on the device: YouTube Music is only asked for artists and songs, the same
 * way opening their pages does. Its responses are cached, so rebuilding is cheap.
 */
export const createDiscoveryHome = async ({ now, seed }: HomeOptions): Promise<DiscoveryHome> => {
	const [library, signals] = await Promise.all([readLibrarySnapshot(), getSongSignals()])
	const profile = createTasteProfile(library.songs, signals, now.getTime())
	const log: RequestLog = { succeeded: 0 }

	const artists = (await loadAll(pickArtists(profile, seed), loadArtist, log)).filter(
		(artist) => artist !== undefined,
	)

	const mixArtists = artists.slice(0, FAVORITE_ARTISTS)
	const artistSeeds = mixArtists.map(({ key, profile: { songs } }) => {
		const liked = profile.likedSongs.find(({ song }) => isBy(song, key))

		return liked?.song ?? songs.find((song) => !song.isUnavailable)
	})
	const listeningSeeds = pickSeeds(
		profile.likedSongs
			.filter(({ lastPlayedAt }) => lastPlayedAt !== undefined)
			.sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0)),
		SEEDS_PER_SECTION,
	)
	const favoriteSeeds = pickSeeds(
		shuffleBySeed(
			profile.likedSongs.filter(({ isFavorite }) => isFavorite),
			seed,
			({ song }) => song.videoId,
		),
		SEEDS_PER_SECTION,
	)

	const videoIds = [
		...new Set(
			[...artistSeeds, ...listeningSeeds, ...favoriteSeeds].flatMap((song) =>
				song ? [song.videoId] : [],
			),
		),
	]
	const [relatedLists, [trendingSongs], playlistResults] = await Promise.all([
		loadAll(videoIds, getRelatedSongs, log),
		loadAll([TRENDING_QUERY], searchSongs, log),
		loadAll(getPlaylistQueries(profile), searchPlaylists, log),
	])
	if (log.succeeded === 0) {
		throw log.error
	}

	const relatedByVideo = new Map(videoIds.map((id, index) => [id, relatedLists[index] ?? []]))
	const toPools = (seeds: readonly (DiscoverySong | undefined)[]): CandidatePool[] =>
		seeds.map((song) => ({
			songs: (song && relatedByVideo.get(song.videoId)) ?? [],
			relevance: 1,
		}))

	const shownKeys = new Set<string>()
	const ranking = { profile, now: now.getTime(), seed, excludedKeys: shownKeys }
	const pickSection = (
		pools: readonly CandidatePool[],
		options: Partial<RankingOptions> = {},
	): DiscoverySong[] => {
		const songs = orNothing(
			rankSongs(pools, { ...ranking, limit: SONGS_PER_SECTION, ...options }),
			MIN_SECTION_SONGS,
		)
		for (const song of songs) {
			shownKeys.add(getDiscoverySongKey(song))
		}

		return songs
	}

	const personalPools: CandidatePool[] = [
		...toPools(listeningSeeds),
		...toPools(favoriteSeeds),
		...toPools(artistSeeds),
		...artists.map(({ affinity, profile: { songs } }) => ({
			songs,
			relevance: affinity * 0.8,
		})),
	]

	// Seeds are songs the listener just heard or already loves.
	for (const song of [...listeningSeeds, ...favoriteSeeds]) {
		shownKeys.add(getDiscoverySongKey(song))
	}
	const mixes = createMixes(
		mixArtists,
		new Map(
			mixArtists.map(({ key }, index) => {
				const artistSeed = artistSeeds[index]

				return [key, (artistSeed && relatedByVideo.get(artistSeed.videoId)) ?? []]
			}),
		),
		profile,
		{ ...ranking, excludedKeys: undefined },
	)
	const madeForYou = pickSection(personalPools, { limit: MADE_FOR_YOU_SONGS })
	const basedOnListening = pickSection(toPools(listeningSeeds))
	const similarToFavorites = pickSection(toPools(favoriteSeeds))
	const somethingNew = pickSection(
		[...personalPools, { songs: trendingSongs ?? [], relevance: 0.2 }],
		{ onlyNewArtists: true, onlyNewSongs: true, maxPerArtist: 1 },
	)

	const newReleaseYear = getNewReleaseYear(now)
	const isNew = ({ year }: InnerTubeRelease) => Number(year) >= newReleaseYear
	const newReleases = getReleases(artists, isNew, ({ albums, singles }) => [
		...albums.items,
		...singles.items,
	])
	const newReleaseIds = new Set(newReleases.map(({ id }) => id))
	const albums = getReleases(
		artists,
		({ id, title }) =>
			!(newReleaseIds.has(id) || library.albums.has(normalizeSongTitle(title))),
		({ albums: { items } }) => shuffleBySeed(items, seed, ({ id }) => id),
	)

	return {
		madeForYou,
		mixes,
		basedOnListening,
		similarToFavorites,
		newReleases,
		albums,
		artists: getRelatedArtists(artists, profile, seed),
		// Without any taste to go by, everything would be new and nothing personal.
		somethingNew: profile.artists.size > 0 ? somethingNew : [],
		trending: rankTrending(trendingSongs ?? [], profile),
		playlists: collectPlaylists(playlistResults, library),
	}
}
