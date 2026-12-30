/** The renderer shrinks every cover to 128 pixels, twice as many are enough to sample from. */
const COVER_SIZE = 256

const loadImageElement = async (source: string): Promise<HTMLImageElement> => {
	const image = new Image()
	image.crossOrigin = 'anonymous'
	image.src = source
	await image.decode()

	return image
}

/**
 * Loads a cover for the backdrop, scaled down while it is decoded away from the main thread.
 * Rejects once the signal is aborted, so a slow cover never replaces the one of a later song.
 */
export const loadBackdropCover = async (
	source: string,
	signal: AbortSignal,
): Promise<ImageBitmap | HTMLImageElement> => {
	let cover: ImageBitmap | HTMLImageElement | undefined
	try {
		const response = await fetch(source, { signal })
		if (response.ok) {
			cover = await createImageBitmap(await response.blob(), {
				resizeWidth: COVER_SIZE,
				resizeHeight: COVER_SIZE,
				resizeQuality: 'medium',
			})
		}
	} catch {
		// Some hosts only allow images, and vector images have no bitmap.
	}
	signal.throwIfAborted()
	cover ??= await loadImageElement(source)
	signal.throwIfAborted()

	return cover
}
