/** Grids and the player show covers in about half this size, at twice the density. */
const MEDIUM_ARTWORK_IMAGE_WIDTH = 512
/** How wide the open player shows covers at most, and the density it is worth it for. */
const PLAYER_ARTWORK_WIDTH = 360
const MAX_PIXEL_RATIO = 3
/** Covers with less data are used as they are. */
const MIN_SCALED_IMAGE_BYTES = 64 * 1024
const IMAGE_QUALITY = 0.86

/** Not every browser is able to write WebP, and PNG would be larger than the original. */
const encode = async (canvas: OffscreenCanvas): Promise<Blob> => {
	const image = await canvas.convertToBlob({ type: 'image/webp', quality: IMAGE_QUALITY })

	return image.type === 'image/webp'
		? image
		: canvas.convertToBlob({ type: 'image/jpeg', quality: IMAGE_QUALITY })
}

/**
 * Covers embedded in files are often thousands of pixels wide, and decoded they take up
 * tens of megabytes each. Returns nothing if there is no point in a smaller version.
 */
const createScaledArtwork = async (
	full: Blob,
	width: number,
	decoded?: ImageBitmap,
): Promise<Blob | undefined> => {
	if (full.size <= MIN_SCALED_IMAGE_BYTES) {
		return undefined
	}

	const original = decoded ?? (await createImageBitmap(full))
	let scaled: ImageBitmap | undefined
	try {
		scaled = await createImageBitmap(original, {
			resizeWidth: Math.min(original.width, width),
			resizeQuality: 'medium',
		})
		const canvas = new OffscreenCanvas(scaled.width, scaled.height)
		const context = canvas.getContext('2d')
		invariant(context)
		context.drawImage(scaled, 0, 0)
		const result = await encode(canvas)

		return result.size < full.size ? result : undefined
	} finally {
		scaled?.close()
		if (!decoded) {
			original.close()
		}
	}
}

export const createMediumArtwork = (full: Blob, decoded?: ImageBitmap): Promise<Blob | undefined> =>
	createScaledArtwork(full, MEDIUM_ARTWORK_IMAGE_WIDTH, decoded)

export const createLargeArtwork = (full: Blob): Promise<Blob | undefined> =>
	createScaledArtwork(
		full,
		Math.ceil(
			PLAYER_ARTWORK_WIDTH * Math.min(globalThis.devicePixelRatio ?? 1, MAX_PIXEL_RATIO),
		),
	)
