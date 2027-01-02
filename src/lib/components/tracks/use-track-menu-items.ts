import { goto } from '$app/navigation'
import { resolve } from '$app/paths'
import { songFromSavedTrack } from '#lib/discovery/song.ts'
import { hasStoredAudio } from '#lib/library/discovery-tracks.ts'
import { knownOrUndefined } from '#lib/library/format.ts'
import { dbFindAlbumUuid, dbFindArtistUuid } from '#lib/library/get/ids.ts'
import type { TrackData } from '#lib/library/get/value.ts'
import { toggleFavoriteTrack } from '#lib/library/playlists-actions.ts'
import { hasOnlineCatalog } from '#lib/platform/desktop.ts'
import { openOnlineAlbum, openOnlineArtist } from '../discovery/catalog-navigation.ts'
import { downloadSongWithFeedback } from '../discovery/song-download.ts'
import type { MenuActionItem, MenuItem } from '../menu/types.ts'
import type { SelectionSnapshot } from './selection.ts'

/**
 * The row a callback fires on: its index and identity. `entryId` equals the
 * track id on `items` lists, the real row entry id elsewhere.
 */
export interface TrackRowLocator {
	index: number
	entryId: number
}

/** Whether each predefined item shows when the consumer says nothing about it. */
const DEFAULT_VISIBILITY = {
	playNext: true,
	addToQueue: true,
	download: true,
	addToPlaylist: true,
	removeFromLibrary: true,
	addToFavorites: true,
	viewAlbum: true,
	viewArtist: true,
	// Multi-select only: the single-row menu folds both directions into `addToFavorites`.
	removeFromFavorites: false,
} as const

export type PredefinedTrackMenuItemKey = keyof typeof DEFAULT_VISIBILITY

/** Which predefined items to show, overriding `DEFAULT_VISIBILITY` per key. */
export type PredefinedTrackMenuItemVisibility = Partial<Record<PredefinedTrackMenuItemKey, boolean>>

interface PredefinedMenuItem extends MenuActionItem {
	key: PredefinedTrackMenuItemKey
}

/** Absent when the row lacks what the item acts on, e.g. a track with no album. */
type UnfilteredPredefinedMenuItem = PredefinedMenuItem | undefined

/** Songs that no playlist contains have no album and artist in the library, they are online. */
const viewRelated = async (
	slug: 'albums' | 'artists',
	name: string,
	findUuid: () => Promise<string | undefined>,
	openOnline: () => Promise<void>,
) => {
	try {
		const uuid = await findUuid()
		if (uuid !== undefined) {
			await goto(resolve('/(app)/library/[[slug=libraryEntities]]/[uuid]', { slug, uuid }))
		} else if (hasOnlineCatalog()) {
			await openOnline()
		} else {
			snackbar({ id: 'catalog-not-found', message: m.catalogNotFound({ name }) })
		}
	} catch (error) {
		snackbar.unexpectedError(error)
	}
}

export const useTrackMenuItems = (
	getMenuItemsFn: () =>
		| ((track: TrackData, row: TrackRowLocator) => MenuItem[])
		| null
		| undefined,
	predefinedItemsVisibility: () => PredefinedTrackMenuItemVisibility,
	getMultiSelectMenuItemsFn?: () =>
		| ((selection: SelectionSnapshot) => MenuItem[])
		| null
		| undefined,
) => {
	const dialogs = useDialogsStore()
	const player = usePlayer()

	const filterPredefinedItems = (items: UnfilteredPredefinedMenuItem[]): MenuItem[] => {
		const visibility = predefinedItemsVisibility()

		return items.filter(
			(item): item is PredefinedMenuItem =>
				item !== undefined && (visibility[item.key] ?? DEFAULT_VISIBILITY[item.key]),
		)
	}

	const filterMoreItems = (items: UnfilteredPredefinedMenuItem[]): MenuItem[] => {
		const more = filterPredefinedItems(items)

		return more.length > 0 ? [{ label: m.more(), items: more }] : []
	}

	const queueMenuItem = (
		ids: readonly number[],
		position: 'next' | 'last',
	): PredefinedMenuItem =>
		position === 'next'
			? {
					key: 'playNext',
					label: m.playerPlayNext(),
					action: () => player.queue.enqueue(ids, 'next'),
				}
			: {
					key: 'addToQueue',
					label: m.playerAddToQueue(),
					action: () => player.queue.enqueue(ids, 'last'),
				}

	const getMenuItems = (track: TrackData, row: TrackRowLocator) => {
		const albumName = knownOrUndefined(track.album)
		// In a future we should handle ability to view multiple artists
		const artistName = knownOrUndefined(track.artists[0])
		const downloadableSong =
			hasOnlineCatalog() && !hasStoredAudio(track) ? songFromSavedTrack(track) : undefined

		const commonItems: UnfilteredPredefinedMenuItem[] = [
			queueMenuItem([track.id], 'next'),
			{
				key: 'addToPlaylist',
				label: m.libraryAddToPlaylist(),
				action: () => {
					dialogs.openDialog('addToPlaylist', [track.id])
				},
			},
			{
				key: 'addToFavorites',
				label: track.favorite ? m.trackRemoveFromFavorites() : m.trackAddToFavorites(),
				action: () => {
					void toggleFavoriteTrack(track.favorite, track.id)
				},
			},
			downloadableSong
				? {
						key: 'download',
						label: m.youtubeTrackDownload(),
						action: () => {
							void downloadSongWithFeedback(downloadableSong)
						},
					}
				: undefined,
		]
		const otherItems: UnfilteredPredefinedMenuItem[] = [
			queueMenuItem([track.id], 'last'),
			albumName
				? {
						key: 'viewAlbum',
						label: m.trackViewAlbum(),
						action: () => {
							void viewRelated(
								'albums',
								albumName,
								() => dbFindAlbumUuid(track.id, albumName, track.artists),
								() => openOnlineAlbum(albumName, artistName ?? ''),
							)
						},
					}
				: undefined,
			artistName
				? {
						key: 'viewArtist',
						label: m.trackViewArtist(),
						action: () => {
							void viewRelated(
								'artists',
								artistName,
								() => dbFindArtistUuid(artistName),
								() => openOnlineArtist(artistName),
							)
						},
					}
				: undefined,
			{
				key: 'removeFromLibrary',
				label: m.libraryRemoveFromLibrary(),
				action: () => {
					dialogs.openDialog('removeFromLibrary', {
						type: 'single',
						name: track.name,
						id: track.id,
						storeName: 'tracks',
					})
				},
			},
		]

		const menuItems = getMenuItemsFn()

		return [
			...filterPredefinedItems(commonItems),
			...(menuItems ? menuItems(track, row) : []),
			...filterMoreItems(otherItems),
		]
	}

	const getMultiSelectMenuItems = (selection: SelectionSnapshot) => {
		// One row per selected row, so track ids may repeat. Queue and playlist
		// additions act per row; per-track actions de-duplicate.
		const trackIds = selection.rows.map((row) => row.trackId)
		const uniqueTrackIds = [...new Set(trackIds)]

		const predefinedItems: PredefinedMenuItem[] = [
			queueMenuItem(trackIds, 'next'),
			queueMenuItem(trackIds, 'last'),
			{
				key: 'addToPlaylist',
				label: m.libraryAddToPlaylist(),
				action: () => {
					dialogs.openDialog('addToPlaylist', trackIds)
				},
			},
			{
				key: 'addToFavorites',
				label: m.trackAddToFavorites(),
				action: () => {
					uniqueTrackIds.forEach((trackId) => {
						void toggleFavoriteTrack(false, trackId)
					})
				},
			},
			{
				key: 'removeFromFavorites',
				label: m.trackRemoveFromFavorites(),
				action: () => {
					uniqueTrackIds.forEach((trackId) => {
						void toggleFavoriteTrack(true, trackId)
					})
				},
			},
			{
				key: 'removeFromLibrary',
				label: m.libraryRemoveFromLibrary(),
				action: () => {
					dialogs.openDialog('removeFromLibrary', {
						type: 'multiple',
						ids: uniqueTrackIds,
						storeName: 'tracks',
					})
				},
			},
		]

		const consumerItems = getMultiSelectMenuItemsFn?.()

		return [
			...filterPredefinedItems(predefinedItems),
			...(consumerItems ? consumerItems(selection) : []),
		]
	}

	return {
		getMenuItems,
		getMultiSelectMenuItems,
	}
}
