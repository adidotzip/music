import { browser } from '$app/env'
import { discardExpiredLyrics } from '#lib/discovery/lyrics/cache.ts'

const DELAY_MS = 30_000

/** Once per start, when the app is not busy with showing its first page anymore. */
export const scheduleLyricsCleanup = (): void => {
	if (browser) {
		setTimeout(() => {
			discardExpiredLyrics().catch((error: unknown) => {
				console.warn('Failed to discard expired lyrics', error)
			})
		}, DELAY_MS)
	}
}
