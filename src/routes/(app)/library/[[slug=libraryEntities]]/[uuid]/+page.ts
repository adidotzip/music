import { error, redirect } from '@sveltejs/kit'
import { goto } from '$app/navigation'
import { resolve as resolveTyped } from '$app/paths'

const resolve = resolveTyped as unknown as (...args: unknown[]) => string

import { type DbValue, getDatabase } from '#lib/db/database.ts'
import { keyRangeOnly } from '#lib/db/key-range.ts'
import { createPageQuery, type PageQueryResult } from '#lib/db/query/page-query.svelte.ts'
import { dbGetAlbumTracksIdsByName } from '#lib/library/get/ids.ts'
import { getLibraryValue } from '#lib/library/get/value.ts'
import {
	FAVORITE_PLAYLIST_ID,
	FAVORITE_PLAYLIST_UUID,
	type LibraryStoreName,
	type PlaylistEntry,
} from '#lib/library/types.ts'
import type { PageLoad } from './$types.d.ts'

type DetailsSlug = Exclude<LibraryStoreName, 'tracks'>

const createDetailsPageQuery = <T extends DetailsSlug>(
	storeName: T,
	id: number,
): Promise<PageQueryResult<DbValue<T>>> => {
	const query = createPageQuery({
		key: () => [storeName, id],
		fetcher: () => getLibraryValue(storeName, id),
		onDatabaseChange: (changes, actions) => {
			for (const change of changes) {
				if (change.storeName === storeName && change.key === id) {
					if (change.operation === 'delete') {
						void goto(resolve(`library/${storeName}`), { replace: true })
						return
					}

					// We always refetch because in most cases we would just hit Library Value Cache
					actions.refetch()
					break
				}
			}
		},
	})

	return query
}

export interface TracksQueryRegularResult¶»§q«^