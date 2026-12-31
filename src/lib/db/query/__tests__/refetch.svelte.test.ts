import 'fake-indexeddb/auto'
import { flushSync } from 'svelte'
import { expect, it } from 'vitest'
import { dispatchDatabaseChangedEvent } from '#lib/db/events.ts'
import { createQuery, type QueryResult } from '#lib/db/query/query.ts'
import { wait } from '#lib/helpers/utils/wait.ts'

it('answers a burst of changes with few refetches and ends up current', async () => {
	let stored = 0
	let fetches = 0
	let query: QueryResult<number> | undefined
	const dispose = $effect.root(() => {
		query = createQuery({
			key: 'burst',
			fetcher: async () => {
				fetches += 1
				const value = stored
				await wait(5)

				return value
			},
			onDatabaseChange: (_, { refetch }) => refetch(),
		})
	})
	flushSync()
	await wait(20)

	for (let index = 1; index <= 30; index += 1) {
		stored = index
		dispatchDatabaseChangedEvent({ storeName: 'tracks', key: index, operation: 'add' })
		await wait(1)
	}
	await wait(80)

	expect(query?.value).toBe(30)
	expect(fetches).toBeLessThan(15)
	dispose()
})
