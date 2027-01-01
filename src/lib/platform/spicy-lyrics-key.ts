import { invokeNative } from './desktop.ts'

export interface SpicyLyricsKeyStatus {
	state: 'missing' | 'valid' | 'invalid'
	/** Without a credential store of the system, the key is forgotten when the app is closed. */
	isPersistent: boolean
}

/** Reasons for which a key could not be checked. It is not saved then. */
export type SpicyLyricsKeyError = 'invalid_format' | 'rejected' | 'rate_limited' | 'unavailable'

let status: Promise<SpicyLyricsKeyStatus> | undefined

/** The key itself never returns to the page, it is only used by the native side. */
export const getSpicyLyricsKeyStatus = (): Promise<SpicyLyricsKeyStatus> => {
	status ??= invokeNative<SpicyLyricsKeyStatus>('spicy_lyrics_key_status').catch(
		(error: unknown) => {
			status = undefined
			throw error
		},
	)

	return status
}

/** To be called after the service refused the key. */
export const invalidateSpicyLyricsKeyStatus = (): void => {
	status = undefined
}

/** Checks the key once and keeps it in the credential store. Rejects with a `SpicyLyricsKeyError`. */
export const saveSpicyLyricsKey = async (key: string): Promise<SpicyLyricsKeyStatus> => {
	const saved = await invokeNative<SpicyLyricsKeyStatus>('spicy_lyrics_key_save', { key })
	status = Promise.resolve(saved)

	return saved
}

export const removeSpicyLyricsKey = async (): Promise<void> => {
	await invokeNative('spicy_lyrics_key_remove')
	status = undefined
}
