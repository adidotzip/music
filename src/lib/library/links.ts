import type { IDBPTransaction } from 'idb'
import { type AppDB, type AppStoreNames, getDatabase } from '#lib/db/database.ts'
import {
	type Album,
	type Artist,
	type Track,
	type TrackLink,
	UNKNOWN_ITEM,
} from '#lib/db/entities.ts'
import { type DatabaseChangeDetails, dispatchDatabaseChangedEvent } from '#lib/db/events.ts'
import {
	type ArtistCredit,
	getAlbumKey,
	getArtistCredits,
	getArtistKey,
	getCoverKey,
} from '#lib/db/identity.ts'
import { keyRangeAfter, keyRangeOnly } from '#lib/db/key-range.ts'
import { isYouTubeAlbumArtworkUrl } from '#lib/helpers/utils/youtube-image.ts'
import { dbDeleteOrphanedImagesWithTx } from '#lib/library/artwork/images.ts'
import {
	isDiscoveryTrack,
	isMetadataOnlyTrack,
	UNKNOWN_ALBUM,
	UNKNOWN_ARTIST,
} from '#lib/library/discovery-tracks.ts'
import { recordLibraryChanges } from '#lib/library/get/library-index.ts'

/**
 * Albums and artists exist for as long as a track links to them. A track has links while it is
 * part of the library: because its audio is stored, or because a playlist contains it.
 *
 * Whatever writes tracks or playlist entries calls `dbUpdateTrackLinksWithTx` at the end of the
 * same transaction. Nothing else creates or removes albums and artists.
 */

export const LIBRARY_STORES = [
	'tracks',
	'albums',
	'artists',
	'trackLinks',
	'playlists',
	'playlistEntries',
	'playHistory',
	'images',
	'scaledImages',
	'libraryIndexChanges',
] as const satisfies readonly AppStoreNames[]

export type LibraryTransaction = IDBPTransaction<
	AppDB,
	(typeof LIBRARY_STORES)[number][],
	'readwrite'
>

const READ_BATCH_SIZE = 250

type NewRecord<T> = Omit<T, 'id'> & { id?: number }

const isInLibrary = async (tx: LibraryTransaction, track: Track): Promise<boolean> =>
	!isMetadataOnlyTrack(track) ||
	(await tx.objectStore('playlistEntries').index('trackId').getKey(track.id)) !== undefined

/** Online songs are not listed under "Unknown", what is missing may still be looked up. */
const getCredits = (track: Track): ArtistCredit[] => {
	const isOnline = isDiscoveryTrack(track)
	const credits = getArtistCredits(
		isOnline ? track.artists.filter((name) => name !== UNKNOWN_ARTIST) : track.artists,
	)

	return credits.length === 0 && !isOnline ? [{ key: UNKNOWN_ITEM, name: UNKNOWN_ITEM }] : credits
}

const getAlbumName = (track: Track): string | undefined => {
	if (!isDiscoveryTrack(track)) {
		return track.album || UNKNOWN_ITEM
	}

	return !track.album || track.album === UNKNOWN_ITEM || track.album === UNKNOWN_ALBUM
		? undefined
		: track.album
}

const isSameCover = (album: Album, track: Track): boolean =>
	(track.imageHash !== undefined && album.imageHash === track.imageHash) ||
	(track.artworkUrl !== undefined &&
		album.artworkUrl !== undefined &&
		getCoverKey(album.artworkUrl) === getCoverKey(track.artworkUrl))

/**
 * Names such as "Greatest Hits" say little, so the artist or the cover has to match as well.
 * Tags of files do not tell a compilation apart, their albums go by the name alone.
 */
const isAlbumOf = (album: Album, track: Track, credits: readonly ArtistCredit[]): boolean => {
	const artistKeys = new Set(album.artists.map(getArtistKey))

	return (
		!(isDiscoveryTrack(track) || album.isOnline) ||
		credits.some(({ key }) => artistKeys.has(key)) ||
		isSameCover(album, track)
	)
}

const mergeArtists = (names: readonly string[]): string[] => {
	const byKey = new Map<string, string>()
	for (const name of names) {
		const key = getArtistKey(name)
		if (key && key !== UNKNOWN_ITEM && !byKey.has(key)) {
			byKey.set(key, name)
		}
	}

	return [...byKey.values()]
}

const pickArtworkUrl = (current: string | undefined, next: string | undefined) =>
	current && (isYouTubeAlbumArtworkUrl(current) || !(next && isYouTubeAlbumArtworkUrl(next)))
		? current
		: next

const hasSameItems = (a: readonly unknown[], b: readonly unknown[]): boolean =>
	a.length === b.length && a.every((item, index) => item === b[index])

/** Keeps what was read and written during a transaction, songs of a playlist share most of it. */
class TrackLinker {
	readonly #tx: LibraryTransaction
	readonly #artistIds = new Map<string, number>()
	readonly #albums = new Map<string, Album[]>()
	/** Written once at the end. */
	readonly #changedAlbums = new Map<number, Album>()
	readonly #leftAlbumIds = new Set<number>()
	readonly #leftArtistIds = new Set<number>()
	readonly #changes: DatabaseChangeDetails[] = []
	/** Later requests of the transaction see them, so nothing has to wait until they are done. */
	readonly #writes: Promise<unknown>[] = []

	constructor(tx: LibraryTransaction) {
		this.#tx = tx
	}

	async update(trackIds: readonly number[]): Promise<DatabaseChangeDetails[]> {
		const ids = [...new Set(trackIds)]
		for (let start = 0; start < ids.length; start += READ_BATCH_SIZE) {
			// Requested at once, waiting for each record would take several times as long.
			const loaded = await Promise.all(
				ids.slice(start, start + READ_BATCH_SIZE).map((id) => this.#load(id)),
			)
			for (const [trackId, track, previous] of loaded) {
				await this.#updateTrack(trackId, track, previous)
			}
			await Promise.all(this.#writes.splice(0))
		}
		for (const album of this.#changedAlbums.values()) {
			await this.#tx.objectStore('albums').put(album)
			this.#changes.push({ storeName: 'albums', key: album.id, operation: 'update' })
		}
		await this.#removeUnused()

		return this.#changes
	}

	/** The track is missing if it was removed or is not part of the library. */
	async #load(
		trackId: number,
	): Promise<[trackId: number, track: Track | undefined, previous: TrackLink | undefined]> {
		const [track, previous] = await Promise.all([
			this.#tx.objectStore('tracks').get(trackId),
			this.#tx.objectStore('trackLinks').get(trackId),
		])
		const isListed = track !== undefined && (await isInLibrary(this.#tx, track))

		return [trackId, isListed ? track : undefined, previous]
	}

	async #updateTrack(
		trackId: number,
		track: Track | undefined,
		previous: TrackLink | undefined,
	): Promise<void> {
		const links = this.#tx.objectStore('trackLinks')
		const next = track && (await this.#link(track, previous))

		if (previous?.albumId !== undefined && previous.albumId !== next?.albumId) {
			this.#leftAlbumIds.add(previous.albumId)
		}
		for (const artistId of previous?.artistIds ?? []) {
			if (!next?.artistIds.includes(artistId)) {
				this.#leftArtistIds.add(artistId)
			}
		}

		if (!next) {
			if (previous) {
				this.#writes.push(links.delete(trackId))
				this.#changes.push({
					storeName: 'trackLinks',
					key: trackId,
					operation: 'delete',
				})
			}

			return
		}

		if (
			previous?.albumId !== next.albumId ||
			!hasSameItems(previous?.artistIds ?? [], next.artistIds)
		) {
			this.#writes.push(links.put(next))
			this.#changes.push({
				storeName: 'trackLinks',
				key: trackId,
				operation: previous ? 'update' : 'add',
			})
		}
	}

	async #link(track: Track, previous: TrackLink | undefined): Promise<TrackLink> {
		const credits = getCredits(track)
		const artistIds: number[] = []
		for (const credit of credits) {
			artistIds.push(await this.#getArtistId(credit))
		}
		const albumName = getAlbumName(track)

		return {
			trackId: track.id,
			...(albumName === undefined
				? {}
				: {
						albumId: await this.#getAlbumId(
							track,
							albumName,
							credits,
							previous?.albumId,
						),
					}),
			artistIds,
		}
	}

	async #getArtistId({ key, name }: ArtistCredit): Promise<number> {
		const known = this.#artistIds.get(key)
		if (known !== undefined) {
			return known
		}

		const store = this.#tx.objectStore('artists')
		let id = await store.index('key').getKey(key)
		if (id === undefined) {
			const unlinked = await store.index('name').get(name)
			const artist: NewRecord<Artist> = unlinked
				? { ...unlinked, key }
				: { name, key, uuid: crypto.randomUUID() }
			id = await store.put(artist as Artist)
			if (!unlinked) {
				this.#changes.push({ storeName: 'artists', key: id, operation: 'add' })
			}
		}
		this.#artistIds.set(key, id)

		return id
	}

	async #getAlbumId(
		track: Track,
		name: string,
		credits: readonly ArtistCredit[],
		previousId: number | undefined,
	): Promise<number> {
		const key = getAlbumKey(name)
		const store = this.#tx.objectStore('albums')
		let albums = this.#albums.get(key)
		if (!albums) {
			albums = await store.index('key').getAll(key)
			const unlinked = (await store.index('name').getAll(name)).filter((album) => !album.key)
			albums.push(...unlinked)
			this.#albums.set(key, albums)
		}

		const matching = albums.filter(
			(album) => key === UNKNOWN_ITEM || isAlbumOf(album, track, credits),
		)
		const album = matching.find(({ id }) => id === previousId) ?? matching[0]
		if (album) {
			await this.#completeAlbum(album, track, key)

			return album.id
		}

		const created: NewRecord<Album> = {
			uuid: crypto.randomUUID(),
			name: name === UNKNOWN_ITEM ? name : name.trim(),
			key,
			artists: mergeArtists(credits.map((credit) => credit.name)),
			year: track.year,
			imageHash: track.imageHash,
			artworkUrl: track.artworkUrl,
			...(isDiscoveryTrack(track) ? { isOnline: true } : {}),
		}
		const id = await store.add(created as Album)
		albums.push({ ...created, id })
		this.#changes.push({ storeName: 'albums', key: id, operation: 'add' })

		return id
	}

	async #completeAlbum(album: Album, track: Track, key: string): Promise<void> {
		const isKnown = key !== UNKNOWN_ITEM
		const artists = isKnown
			? mergeArtists([...album.artists, ...getCredits(track).map(({ name }) => name)])
			: album.artists
		const year = !album.year || album.year === UNKNOWN_ITEM ? track.year : album.year
		const imageHash = await this.#getImageHash(album, track)
		const artworkUrl = pickArtworkUrl(album.artworkUrl, track.artworkUrl)
		const isOnline = album.isOnline && isDiscoveryTrack(track)
		if (
			album.key === key &&
			hasSameItems(album.artists, artists) &&
			album.year === year &&
			album.imageHash === imageHash &&
			album.artworkUrl === artworkUrl &&
			Boolean(album.isOnline) === Boolean(isOnline)
		) {
			return
		}

		// Changed in place, so that the following tracks are compared with the new state.
		Object.assign(album, {
			key,
			artists,
			year,
			imageHash,
			artworkUrl,
			isOnline: isOnline || undefined,
			// An inline cover of an earlier version is no longer needed.
			image: imageHash ? undefined : album.image,
		} satisfies Partial<Album>)
		this.#changedAlbums.set(album.id, album)
	}

	/** Keeps the cover of an album until none of its tracks has it anymore. */
	async #getImageHash(album: Album, track: Track): Promise<string | undefined> {
		const { imageHash } = album
		if (!(imageHash && track.imageHash) || imageHash === track.imageHash) {
			return imageHash ?? track.imageHash
		}

		const trackIds = await this.#tx
			.objectStore('tracks')
			.index('imageHash')
			.getAllKeys(imageHash)
		for (const trackId of trackIds) {
			const link = await this.#tx.objectStore('trackLinks').get(trackId)
			if (link?.albumId === album.id) {
				return imageHash
			}
		}

		return track.imageHash
	}

	async #removeUnused(): Promise<void> {
		const links = this.#tx.objectStore('trackLinks')
		for (const artistId of this.#leftArtistIds) {
			if (
				(await links
					.index('artistIds')
					.getKey(keyRangeOnly<'trackLinks', 'artistIds'>(artistId))) === undefined
			) {
				await this.#tx.objectStore('artists').delete(artistId)
				this.#changes.push({ storeName: 'artists', key: artistId, operation: 'delete' })
			}
		}

		const albums = this.#tx.objectStore('albums')
		const imageHashes: string[] = []
		for (const albumId of this.#leftAlbumIds) {
			const album = await albums.get(albumId)
			if (!album) {
				continue
			}

			const trackIds = await links.index('albumId').getAllKeys(albumId)
			if (trackIds.length === 0) {
				await albums.delete(albumId)
				if (album.imageHash) {
					imageHashes.push(album.imageHash)
				}
				this.#changes.push({ storeName: 'albums', key: albumId, operation: 'delete' })
			} else if (album.key !== UNKNOWN_ITEM) {
				await this.#removeFormerArtists(album, trackIds)
			}
		}
		this.#changes.push(...(await dbRemoveUnusedImagesWithTx(this.#tx, imageHashes)))
	}

	async #removeFormerArtists(album: Album, trackIds: readonly number[]): Promise<void> {
		const tracks = await Promise.all(
			trackIds.map((trackId) => this.#tx.objectStore('tracks').get(trackId)),
		)
		const keys = new Set(
			tracks.flatMap((track) => (track ? getCredits(track).map(({ key }) => key) : [])),
		)
		const artists = album.artists.filter((name) => keys.has(getArtistKey(name)))
		if (artists.length !== album.artists.length) {
			await this.#tx.objectStore('albums').put({ ...album, artists })
			this.#changes.push({ storeName: 'albums', key: album.id, operation: 'update' })
		}
	}
}

export const dbRemoveUnusedImagesWithTx = (
	tx: LibraryTransaction,
	imageHashes: readonly (string | undefined)[],
): Promise<DatabaseChangeDetails[]> =>
	dbDeleteOrphanedImagesWithTx(
		{
			tracksByImage: tx.objectStore('tracks').index('imageHash'),
			albumsByImage: tx.objectStore('albums').index('imageHash'),
			imagesStore: tx.objectStore('images'),
			scaledImagesStore: tx.objectStore('scaledImages'),
		},
		imageHashes,
	)

/**
 * Brings the albums and artists of the tracks in line with what is stored about them. Ids of
 * tracks that no longer exist are fine, whatever only they belonged to is removed.
 * @returns what changed, for `recordLibraryChanges` and the change event.
 */
export const dbUpdateTrackLinksWithTx = (
	tx: LibraryTransaction,
	trackIds: readonly number[],
): Promise<DatabaseChangeDetails[]> => new TrackLinker(tx).update(trackIds)

/** Increase it when the rules change, the links of all tracks are then created anew. */
const LINKS_VERSION = 1
/** Short transactions leave room for whatever else needs the database in the meantime. */
const BATCH_SIZE = 1000

const linkAllTracks = async (): Promise<void> => {
	const db = await getDatabase()
	let range: ReturnType<typeof keyRangeAfter> | undefined
	for (;;) {
		const trackIds = await db.getAllKeys('tracks', range, BATCH_SIZE)
		const last = trackIds.at(-1)
		if (last === undefined) {
			return
		}

		const tx = db.transaction(LIBRARY_STORES, 'readwrite')
		const changes = await dbUpdateTrackLinksWithTx(tx, trackIds)
		await recordLibraryChanges(tx, changes)
		await tx.done
		dispatchDatabaseChangedEvent(changes)
		range = keyRangeAfter(last)
	}
}

/** Earlier versions could leave these behind, and duplicates whose names differ slightly. */
const removeUnlinkedItems = async (): Promise<void> => {
	const db = await getDatabase()
	const tx = db.transaction(LIBRARY_STORES, 'readwrite')
	const links = tx.objectStore('trackLinks')
	const changes: DatabaseChangeDetails[] = []
	const imageHashes: (string | undefined)[] = []
	for (const artistId of await tx.objectStore('artists').getAllKeys()) {
		if (
			(await links
				.index('artistIds')
				.getKey(keyRangeOnly<'trackLinks', 'artistIds'>(artistId))) === undefined
		) {
			await tx.objectStore('artists').delete(artistId)
			changes.push({ storeName: 'artists', key: artistId, operation: 'delete' })
		}
	}
	for (const albumId of await tx.objectStore('albums').getAllKeys()) {
		if ((await links.index('albumId').getKey(albumId)) === undefined) {
			imageHashes.push((await tx.objectStore('albums').get(albumId))?.imageHash)
			await tx.objectStore('albums').delete(albumId)
			changes.push({ storeName: 'albums', key: albumId, operation: 'delete' })
		}
	}
	changes.push(...(await dbRemoveUnusedImagesWithTx(tx, imageHashes)))
	await recordLibraryChanges(tx, changes)
	await tx.done
	dispatchDatabaseChangedEvent(changes)
}

const createMissingLinks = async (): Promise<void> => {
	const db = await getDatabase()
	const state = await db.get('libraryIndex', 'links')
	if (state?.version === LINKS_VERSION) {
		return
	}

	await linkAllTracks()
	await removeUnlinkedItems()
	await db.put('libraryIndex', { version: LINKS_VERSION, entries: [] }, 'links')
}

let linking: Promise<void> | undefined

/** Links the tracks of libraries from before links existed. Later calls return right away. */
export const ensureLibraryLinks = (): Promise<void> => {
	linking ??= createMissingLinks().catch((error: unknown) => {
		linking = undefined
		throw error
	})

	return linking
}

/**
 * Used for testing only.
 * @public
 */
export const resetLibraryLinksState = (): void => {
	linking = undefined
}
