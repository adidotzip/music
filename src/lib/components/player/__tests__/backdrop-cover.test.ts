import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadBackdropCover } from '../backdrop-cover.ts'

const COVER_URL = 'blob:cover'

describe('loadBackdropCover', () => {
	afterEach(() => {
		vi.unstubAllGlobals()
		vi.restoreAllMocks()
	})

	it('decodes the cover at the small size the renderer needs', async () => {
		const bitmap = {}
		const createImageBitmap = vi.fn().mockResolvedValue(bitmap)
		vi.stubGlobal('createImageBitmap', createImageBitmap)
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('image')))

		await expect(loadBackdropCover(COVER_URL, new AbortController().signal)).resolves.toBe(
			bitmap,
		)
		expect(createImageBitmap).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({ resizeWidth: 256, resizeHeight: 256 }),
		)
	})

	it('rejects a cover that loaded after the song changed', async () => {
		const controller = new AbortController()
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('image')))
		vi.stubGlobal(
			'createImageBitmap',
			vi.fn().mockImplementation(() => {
				controller.abort()

				return Promise.resolve({})
			}),
		)

		await expect(loadBackdropCover(COVER_URL, controller.signal)).rejects.toThrow()
	})

	it('falls back to an image element where the cover cannot be fetched', async () => {
		vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('blocked')))
		vi.spyOn(HTMLImageElement.prototype, 'decode').mockResolvedValue(undefined)

		const cover = await loadBackdropCover(COVER_URL, new AbortController().signal)
		expect(cover).toBeInstanceOf(HTMLImageElement)
	})
})
