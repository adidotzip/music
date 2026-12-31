/** Grids and the player show covers in about half this size, at twice the density. */
const MEDIUM_ARTWORK_IMAGE_WIDTH = 512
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
export const createMediumArtwork = async (
	full: Blob,
	decoded?: ImageBitmap,
): Promise<Blob | undefined> => {
	if (full.size <= MIN_SCALED_IMAGE_BYTES) {
		return undefined
	}

	const original = decoded ?? (await createImageBitmap(full))
	let scaled: ImageBitmap | undefined
	try {
		scaled = await createImageBitmap(original, {
			resizeWidth: Math.min(original.width, MEDIUM_ARTWORK_IMAGE_WIDTH),
			resizeQuality: 'medium',
		})
		const canvas = new OffscreenCanvas(scaled.width, scaled.height)
		const context = canvas.getContext('2d')
		invariant(context)
		context.drawImage(scaled, 0, 0)
		const medium = await encode(canvas)

		return medium.size < full.size ? medium : undefined
	} finally {
		scaled?.close()
		if (!decoded) {
			original.close()
		}
	}
}
