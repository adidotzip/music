import { goto } from '$app/navigation'
import { resolve } from '$app/paths'
import { findArtist } from '#lib/discovery/catalog.ts'
import { searchInnerTubeEntities } from '#lib/discovery/innertube.ts'
import { normalizeSongArtist, normalizeSongTitle } from '#lib/discovery/song.ts'

export const getArtistHref = (id: string): string => resolve('/(app)/discovery/artist/[id]', { id })

export const getAlbumHref = (id: string): string => resolve('/(app)/discovery/album/[id]', { id })

export const getPlaylistHref = (id: string): string =>
	resolve('/(app)/discovery/playlist/[id]', { id })

const showNotFound = (name: string): void => {
	snackbar({ id: 'catalog-not-found', message: m.catalogNotFound({ name }) })
}

const openFound = async (
	name: string,
	findHref: () => Promise<string | undefined>,
): Promise<void> => {
	try {
		const href = await findHref()
		if (href) {
			await goto(href)
		} else {
			showNotFound(name)
		}
	} catch (error) {
		console.warn(`Failed to look up "${name}"`, error)
		snackbar({ id: 'catalog-not-found', message: m.discoveryErrorSearch() })
	}
}

/** Opens the online profile of an artist that is known by name only. */
export const openOnlineArtist = (name: string): Promise<void> =>
	openFound(name, async () => {
		const artist = await findArtist(name)

		return artist ? getArtistHref(artist.id) : undefined
	})

/** Opens the online page of an album. Other albums with the same title are not guessed. */
export const openOnlineAlbum = (title: string, artist: string): Promise<void> =>
	openFound(title, async () => {
		const albums = await searchInnerTubeEntities(`${title} ${artist}`, 'albums')
		const artistName = normalizeSongArtist(artist)
		const album = albums.find(
			(candidate) =>
				normalizeSongTitle(candidate.title) === normalizeSongTitle(title) &&
				normalizeSongArtist(candidate.subtitle).includes(artistName),
		)

		return album && getAlbumHref(album.id)
	})
