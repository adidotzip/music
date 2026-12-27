import { goto } from '$app/navigation'
import { resolve as resolveTyped } from '$app/paths'

const resolve = resolveTyped as unknown as (...args: unknown[]) => string

import { getDatabase } from '#lib/db/database.ts'
import type { TrackData } from '#lib/library/get/value.ts'
import { toggleFavoriteTrack } from '#lib/library/playlists-actions.ts'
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

/** Absent when the row lacks what the item acts on, e.g. a track with no album.¶»§q«^