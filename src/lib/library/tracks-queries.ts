import { createPageQuery, type PageQueryResult } from '#lib/db/query/page-query.svelte.ts'
import { getVisibleTracksCount } from './get/ids.ts'

export const createTracksCountPageQuery = (): Promise<PageQueryResult<number>> =>
	createPageQuery({
		key: [],
		fetcher: getVisibleTracksCount,
		onDatabaseChange: (changes, { refetch }) => {
			if (changes.some((change) => change.storeName === 'tracks')) {
				void refetch()
			}
		},
	})
