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

it('keeps the newer value when an older request fails late', async () => {
	const older = Promise.withResolvers<string>()
	let key = $state('older')
	let query: QueryResult<string> | undefined
	const dispose = $effect.root(() => {
		query = createQuery({
			key: () => key,
			fetcher: (id: string) => (id === 'older' ? older.promise : Promise.resolve(id)),
		})
	})
	flushSync()
	key = 'newer'
	flushSync()
	await wait(5)
	older.reject(new Error('too late'))
	await wait(5)

	expect(query?.status).toBe('loaded')
	expect(query?.value).toBe('newer')
	dispose()
})

it('accepts a value as well as an updater', () => {
	let query: QueryResult<number> | undefined
	const dispose = $effect.root(() => {
		query = createQuery({
			key: 'mutate',
			fetcher: () => 1,
			onDatabaseChange: (_, { mutate }) => mutate(7),
		})
	})
	flushSync()
	dispatchDatabaseChangedEvent({ storeName: 'tracks', key: 1, operation: 'add' })

	expect(query?.value).toBe(7)
	dispose()
})
