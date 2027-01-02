import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { clearDatabaseStores } from '#lib/db/test-helpers.ts'
import { getAnimatedArtwork } from '../animated-artwork.ts'

const fetchMock = vi.fn<typeof fetch>()

beforeEach(async () => {
	await clearDatabaseStores()
	vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
	vi.unstubAllGlobals()
	vi.restoreAllMocks()
	vi.clearAllMocks()
})

it('remembers that an album has none', async () => {
	fetchMock.mockResolvedValue(new Response(null, { status: 404 }))

	expect(await getAnimatedArtwork('Ada', 'Tides')).toBeUndefined()
	expect(await getAnimatedArtwork('ada', 'TIDES')).toBeUndefined()
	expect(fetchMock).toHaveBeenCalledTimes(1)
})

it('uses what was found before without a connection, and asks for nothing else', async () => {
	fetchMock.mockResolvedValue(Response.json({ url: 'https://x.test/a.m3u8' }))
	await getAnimatedArtwork('Ada', 'Tides')
	vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)

	expect(await getAnimatedArtwork('Ada', 'Tides')).toEqual({ url: 'https://x.test/a.m3u8' })
	expect(await getAnimatedArtwork('Ada', 'Other')).toBeUndefined()
	expect(fetchMock).toHaveBeenCalledTimes(1)
})
