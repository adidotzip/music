import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDatabase } from '#lib/db/database.ts'
import type { ImageRecord } from '#lib/db/entities.ts'
import { clearDatabaseStores } from '#lib/db/test-helpers.ts'
import { getLargeArtwork, getMediumArtwork } from '../images.ts'
import { createLargeArtwork, createMediumArtwork } from '../scale-image.ts'

vi.mock('../scale-image.ts', () => ({
	createMediumArtwork: vi.fn(),
	createLargeArtwork: vi.fn(),
}))

const full = new Blob(['full'])
const medium = new Blob(['medium'])

const saveImage = async (hash: string): Promise<ImageRecord> => {
	const record = { hash, optimized: true, full, small: new Blob(['small']) }
	const db = await getDatabase()
	await db.put('images', record)

	return record
}

beforeEach(clearDatabaseStores)
afterEach(() => {
	vi.clearAllMocks()
})

describe('getMediumArtwork', () => {
	it('uses the version that was saved with the cover', async () => {
		expect(await getMediumArtwork({ ...(await saveImage('new')), medium })).toBe(medium)
		expect(createMediumArtwork).not.toHaveBeenCalled()
	})

	it('scales older covers once, without touching their record', async () => {
		vi.mocked(createMediumArtwork).mockResolvedValue(medium)
		const record = await saveImage('old')
		const db = await getDatabase()
		const put = vi.spyOn(IDBObjectStore.prototype, 'put')

		expect(await getMediumArtwork(record)).toBe(full)
		await vi.waitFor(async () => expect(await db.count('scaledImages')).toBe(1))
		expect(await getMediumArtwork(record)).not.toBe(full)

		expect(createMediumArtwork).toHaveBeenCalledOnce()
		expect(put.mock.contexts.map((store) => (store as IDBObjectStore).name)).toEqual([
			'scaledImages',
		])
		put.mockRestore()
	})

	it('saves nothing for a cover that was removed in the meantime', async () => {
		vi.mocked(createMediumArtwork).mockResolvedValue(medium)
		const record = await saveImage('removed')
		const db = await getDatabase()
		await db.delete('images', 'removed')

		await getMediumArtwork(record)
		await vi.waitFor(() => expect(createMediumArtwork).toHaveBeenCalled())
		await new Promise((resolve) => setTimeout(resolve, 20))

		expect(await db.count('scaledImages')).toBe(0)
	})
})

describe('getLargeArtwork', () => {
	const large = new Blob(['large'])

	it('scales the cover for the player without storing it', async () => {
		vi.mocked(createLargeArtwork).mockResolvedValue(large)
		const db = await getDatabase()

		expect(await getLargeArtwork(await saveImage('large'))).toBe(large)
		expect(await db.count('scaledImages')).toBe(0)
	})

	it('uses the original when it is small enough', async () => {
		vi.mocked(createLargeArtwork).mockResolvedValue(undefined)

		expect(await getLargeArtwork(await saveImage('small'))).toBe(full)
	})

	it('decodes one cover at a time, also after one failed', async () => {
		let running = 0
		let most = 0
		vi.mocked(createLargeArtwork).mockImplementation(async () => {
			running += 1
			most = Math.max(most, running)
			await new Promise((resolve) => setTimeout(resolve, 5))
			running -= 1

			return large
		})
		vi.mocked(createLargeArtwork).mockRejectedValueOnce(new Error('broken'))
		const record = await saveImage('queued')
		vi.spyOn(console, 'warn').mockImplementationOnce(() => {})

		expect(await Promise.all([1, 2, 3].map(() => getLargeArtwork(record)))).toEqual([
			full,
			large,
			large,
		])
		expect(most).toBe(1)
	})
})
