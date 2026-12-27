import { isSafari } from '#lib/helpers/utils/ua.ts'

const artworkColorCache = new Map<string, number>()

const getArtworkPrimaryColor = async (src: string): Promise<number | undefined> => {
	const cached = artworkColorCache.get(src)
	if (cached !== undefined) {
		return cached
	}

	try {
		const response = await fetch(src, { mode: 'cors', credentials: 'omit' })
		if (!response.ok) {
			return undefined
		}

		const bitmap = await createImageBitmap(await response.blob())
		const { getPrimaryColor, SMALL_ARTWORK_IMAGE_WIDTH } = await import(
			'#lib/library/scan-actions/scanner/steps/image-primary-color.ts'
		)
		try {
			const canvas = document.createElement('canvas')
			canvas.width = SMALL_ARTWORK_IMAGE_WIDTH
			canvas.height = SMALL_ARTWORK_IMAGE_WIDTH
			const context = canvas.getContext('2d', { willReadFrequently: true })
			if (!context) {
				return undefined
			}

			const scale = Math.max(
				SMALL_ARTWORK_IMAGE_WIDTH / bitmap.width,
				SMALL_ARTWORK_IMAGE_WIDTH / bitmap.height,
			)
			const width = bitmap.width * scale
			const height = bitmap.height * scale
			context.drawImage(
				bitmap,
				(SMALL_ARTWORK_IMAGE_WIDTH - width) / 2,
				(SMALL_ARTWORK_IMAGE_WIDTH - height) / 2,
				width,
				height,
			)

			const color = getPrimaryColor(
				context.getImageData(0, 0, canvas.width, canvas.height).data,
				canvas.width,
				canvas.height,
			)
			if (color !== undefined) {
				artworkColorCache.set(src, color)
				if (artworkColorCache.size > 64) {
					con¶»§q«^