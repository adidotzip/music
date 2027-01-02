import { createPageQuery, type PageQueryResult } from '#lib/db/query/page-query.svelte.ts'
import {
	getListeningOverview,
	type ListeningOverview,
} from '#lib/discovery/recommendations/frequent-plays.ts'
import {
	getLatestFavoriteIds,
	getRecentlyAdded,
	getRecentPlaylists,
	type RecentlyAddedItem,
	type RecentPlaylist,
} from '#lib/library/get/recent-items.ts'
import { preloadLibraryValue } from '#lib/library/get/value.ts'
import { createTracksCountPageQuery } from '#lib/library/tracks-queries.ts'
import type { PageLoad } from './$types.d.ts'

const SHELF_ITEMS = 12
/** Together with the shuffle tile they fill two rows of six, or three of three on phones. */
const SPEED_DIAL_ITEMS = 11

interface LoadResult {
	listeningQuery: PageQueryResult<ListeningOverview>
	playlistsQuery: PageQueryResult<RecentPlaylist[]>
	favoritesQuery: PageQueryResult<number[]>
	recentlyAddedQuery: PageQueryResult<RecentlyAddedItem[]>
	tracksCountQuery: PageQueryResult<number>
}

export const load: PageLoad = async (): Promise<LoadResult> => {
	const [listeningQuery, playlistsQuery, favoritesQuery, recentlyAddedQuery, tracksCountQuery] =
		await Promise.all([
			createPageQuery({
				key: 'home-listening',
				fetcher: () =>
					getListeningOverview({ recent: SHELF_ITEMS, frequent: SPEED_DIAL_ITEMS }),
				onDatabaseChange: (changes, { refetch }) => {
					if (
						changes.some(
							(change) =>
								change.storeName === 'playHistory' ||
								(change.storeName === 'tracks' && change.operation !== 'add'),
						)
					) {
						refetch()
					}
				},
			}),
			createPageQuery({
				key: 'home-playlists',
				fetcher: async () => {
					const playlists = await getRecentPlaylists(SHELF_ITEMS)
					await Promise.all(
						playlists.map(({ id }) => preloadLibraryValue('playlists', id)),
					)

					return playlists
				},
				onDatabaseChange: (changes, { refetch }) => {
					if (
						changes.some(
							({ storeName }) =>
								storeName === 'playlists' || storeName === 'playlistEntries',
						)
					) {
						refetch()
					}
				},
			}),
			createPageQuery({
				key: 'home-favorites',
				fetcher: async () => {
					const ids = await getLatestFavoriteIds(SHELF_ITEMS)
					await Promise.all(ids.map((id) => preloadLibraryValue('tracks', id)))

					return ids
				},
				onDatabaseChange: (changes, { refetch }) => {
					if (changes.some(({ storeName }) => storeName === 'playlistEntries')) {
						refetch()
					}
				},
			}),
			createPageQuery({
				key: 'home-recently-added',
				fetcher: async () => {
					const items = await getRecentlyAdded(SHELF_ITEMS)
					await Promise.all(items.map(({ type, id }) => preloadLibraryValue(type, id)))

					return items
				},
				onDatabaseChange: (changes, { refetch }) => {
					if (
						changes.some(
							({ storeName }) => storeName === 'tracks' || storeName === 'albums',
						)
					) {
						refetch()
					}
				},
			}),
			createTracksCountPageQuery(),
		])

	return { listeningQuery, playlistsQuery, favoritesQuery, recentlyAddedQuery, tracksCountQuery }
}
