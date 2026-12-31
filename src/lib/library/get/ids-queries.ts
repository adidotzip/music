import type { LibraryStoreName } from '#lib/db/entities.ts'
import type { DatabaseChangeDetailsList } from '#lib/db/events.ts'
import type { DbChangeActions } from '#lib/db/query/base-query.svelte.ts'
import {
	createPageQuery,
	type PageQueryOptions,
	type PageQueryResult,
	type QueryKey,
} from '#lib/db/query/page-query.svelte.ts'
import { preloadLibraryValue } from './value.ts'

export type { PageQueryResult } from '#lib/db/query/page-query.svelte.ts'
/** @public */
export type { QueryResult } from '#lib/db/query/query.ts'

const preloadLimit = 12

const preloadLibraryListValues = async <Store extends LibraryStoreName>(
	storeName: Store,
	keys: number[],
) => {
	const preload = Array.from({ length: Math.min(keys.length, preloadLimit) }, (_, index) => {
		const id = keys[index]
		if (id) {
			return preloadLibraryValue(storeName, id)
		}

		return null
	})
	await Promise.all(preload)
}

const keysListDatabaseChangeHandler = <Store extends LibraryStoreName>(
	storeName: Store,
	changes: DatabaseChangeDetailsList,
	{ mutate, refetch }: DbChangeActions<number[]>,
): void => {
	let needRefetch = false
	const deletedKeys = new Set<number>()
	for (const change of changes) {
		if (change.storeName !== storeName) {
			continue
		}

		if (
			// We have no way of knowing where should the new item be inserted.
			// So we just refetch the whole list.
			change.operation === 'add' ||
			// If playlist name changes, order might change as well.
			(storeName === 'playlists' && change.operation === 'update')
		) {
			needRefetch = true
			break
		}

		if (change.operation === 'delete' && change.key !== undefined) {
			deletedKeys.add(change.key)
		}
	}

	if (needRefetch) {
		refetch()
	} else if (deletedKeys.size > 0) {
		mutate((value) => value?.filter((key) => !deletedKeys.has(key)) ?? [])
	}
}

export type LibraryItemKeysPageQueryOptions<K extends QueryKey> = Omit<
	PageQueryOptions<K, number[]>,
	'onDatabaseChange'
>

export const createLibraryItemKeysPageQuery = <
	Store extends LibraryStoreName,
	const K extends QueryKey,
>(
	storeName: Store,
	options: LibraryItemKeysPageQueryOptions<K>,
): Promise<PageQueryResult<number[]>> =>
	createPageQuery({
		...options,
		fetcher: async (key, signal) => {
			const result = await options.fetcher(key, signal)
			await preloadLibraryListValues(storeName, result)

			return result
		},
		onDatabaseChange: keysListDatabaseChangeHandler.bind(null, storeName),
	})
