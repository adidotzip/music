import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { clearDatabaseStores } from '#lib/db/test-helpers.ts'
import { fetchCached, HOUR_MS, OfflineError } from '../remote-cache.ts'

const setOnline = (isOnline: boolean) => {
	vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(isOnline)
}

beforeEach(clearDatabaseStores)

afterEach(() => {
	vi.restoreAllMocks()
})

it('asks once for what is fresh', async () => {
	const fetcher = vi.fn(() => Promise.resolve('value'))
	await fetchCached('key', HOUR_MS, fetcher)

	expect(await fetchCached('key', HOUR_MS, fetcher)).toBe('value')
	expect(fetcher).toHaveBeenCalledTimes(1)
})

it('requests nothing without a connection', async () => {
	const fetcher = vi.fn(() => Promise.resolve('value'))
	setOnline(false)
	await expect(fetchCached('key', HOUR_MS, fetcher)).rejects.toThrow(OfflineError)
	expect(fetcher).not.toHaveBeenCalled()

	setOnline(true)
	await fetchCached('key', HOUR_MS, fetcher)
	setOnline(false)
	expect(await fetchCached('key', 0, fetcher)).toBe('value')
	expect(fetcher).toHaveBeenCalledTimes(1)
})
