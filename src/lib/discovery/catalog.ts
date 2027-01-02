import { isYouTubeImageUrl } from '#lib/helpers/utils/youtube-image.ts'
import {
	findInnerTubeArtist,
	getInnerTubeAlbum,
	getInnerTubeArtist,
	getInnerTubeArtistReleases,
	getInnerTubePlaylist,
	getInnerTubeRelatedSongs,
	type InnerTubeAlbum,
	type InnerTubeArtist,
	type InnerTubeBrowseTarget,
	type InnerTubePlaylist,
	type InnerTubeRelease,
	type InnerTubeSearchEntity,
	searchInnerTube,
	searchInnerTubeEntities,
} from './innertube.ts'
import { DAY_MS, fetchCached, HOUR_MS } from './remote-cache.ts'
import { type DiscoverySong, normalizeSongArtist, songFromInnerTube } from './song.ts'

export type ArtistProfile = Omit<InnerTubeArtist, 'songs'> & { songs: DiscoverySong[] }

export type AlbumDetails = Omit<InnerTubeAlbum, 'tracks'> & { songs: DiscoverySong[] }

export type PlaylistPreview = Omit<InnerTubePlaylist, 'tracks'> & { songs: DiscoverySong[] }

const TOPIC_SUFFIX = /\s+-\s+topic$/i

const imageUrl = (url: string): string =>
	url.startsWith('https://') && isYouTubeImageUrl(url) ? url : ''

const withImage = <T extends { thumbnail: string }>(item: T): T => ({
	...item,
	thumbnail: imageUrl(item.thumbnail),
})

export const getArtistProfile = (artistId: string): Promise<ArtistProfile> =>
	fetchCached(`artist:${artistId}`, DAY_MS, async () => {
		const artist = await getInnerTubeArtist(artistId)

		return {
			...withImage(artist),
			banner: imageUrl(artist.banner),
			songs: artist.songs.map(songFromInnerTube),
			albums: { ...artist.albums, items: artist.albums.items.map(withImage) },
			singles: { ...artist.singles, items: artist.singles.items.map(withImage) },
			related: artist.related.map(withImage),
		}
	})

/** Finds the artist with exactly this name, null if there is none. */
export const findArtist = (name: string): Promise<InnerTubeSearchEntity | null> => {
	const key = normalizeSongArtist(name)
	if (!key) {
		return Promise.resolve(null)
	}

	return fetchCached(`find-artist:${key}`, 7 * DAY_MS, async () => {
		const artist = await findInnerTubeArtist(name)

		return artist && withImage(artist)
	})
}

export const getArtistReleases = (target: InnerTubeBrowseTarget): Promise<InnerTubeRelease[]> =>
	fetchCached(`releases:${target.browseId}:${target.params ?? ''}`, DAY_MS, async () =>
		(await getInnerTubeArtistReleases(target)).map(withImage),
	)

export const getAlbumDetails = (albumId: string): Promise<AlbumDetails> =>
	fetchCached(`album:${albumId}`, 7 * DAY_MS, async () => {
		const { tracks, ...album } = await getInnerTubeAlbum(albumId)

		return { ...withImage(album), songs: tracks.map(songFromInnerTube) }
	})

/** The first page of a playlist, importing it is what loads all of it. */
export const getPlaylistPreview = (playlistId: string): Promise<PlaylistPreview> =>
	fetchCached(`playlist:${playlistId}`, HOUR_MS, async () => {
		const { tracks, ...playlist } = await getInnerTubePlaylist(playlistId)
		const songs = new Map(tracks.map((track) => [track.videoId, songFromInnerTube(track)]))

		return { ...withImage(playlist), songs: [...songs.values()] }
	})

export const getRelatedSongs = (videoId: string): Promise<DiscoverySong[]> =>
	fetchCached(`related:${videoId}`, DAY_MS, async () =>
		(await getInnerTubeRelatedSongs(videoId)).map(songFromInnerTube),
	)

export const searchSongs = (query: string): Promise<DiscoverySong[]> =>
	fetchCached(`songs:${query}`, DAY_MS / 2, async () =>
		(await searchInnerTube(query)).map(songFromInnerTube),
	)

export const searchPlaylists = (query: string): Promise<InnerTubeSearchEntity[]> =>
	fetchCached(`playlists:${query}`, DAY_MS, async () =>
		(await searchInnerTubeEntities(query, 'playlists')).map(withImage),
	)

export const searchAlbums = (query: string): Promise<InnerTubeSearchEntity[]> =>
	fetchCached(`albums:${query}`, DAY_MS, async () =>
		(await searchInnerTubeEntities(query, 'albums')).map(withImage),
	)

/**
 * Keeps one profile per artist. Auto-generated "Topic" channels are dropped in favour of
 * the real profile, artists who merely share a name are told apart by their ids.
 */
export const dedupeArtists = (
	artists: readonly InnerTubeSearchEntity[],
): InnerTubeSearchEntity[] => {
	const names = new Set(
		artists
			.filter(({ title }) => !TOPIC_SUFFIX.test(title))
			.map(({ title }) => normalizeSongArtist(title)),
	)
	const byId = new Map<string, InnerTubeSearchEntity>()
	for (const artist of artists) {
		const isTopic = TOPIC_SUFFIX.test(artist.title)
		if (!(byId.has(artist.id) || (isTopic && names.has(normalizeSongArtist(artist.title))))) {
			byId.set(artist.id, artist)
		}
	}

	return [...byId.values()]
}

export const searchArtists = (query: string): Promise<InnerTubeSearchEntity[]> =>
	fetchCached(`artists:${normalizeSongArtist(query) || query}`, DAY_MS / 4, async () =>
		dedupeArtists((await searchInnerTubeEntities(query, 'artists')).map(withImage)),
	)

/** The artist a query names, as opposed to results that are merely related to it. */
export const pickQueriedArtist = (
	query: string,
	artists: readonly InnerTubeSearchEntity[],
): InnerTubeSearchEntity | undefined => {
	const name = normalizeSongArtist(query)

	return name ? artists.find(({ title }) => normalizeSongArtist(title) === name) : undefined
}

const NON_LATIN_LETTER = /(?!\p{Script=Latin})\p{L}/u

/**
 * Finds the artist a query names. Search results contain romanized names, so names in other
 * scripts need the lookup that also knows the native ones.
 */
export const findQueriedArtist = async (
	query: string,
): Promise<InnerTubeSearchEntity | undefined> => {
	const artist = pickQueriedArtist(query, await searchArtists(query))
	if (artist || !NON_LATIN_LETTER.test(query)) {
		return artist
	}

	return (await findArtist(query)) ?? undefined
}
