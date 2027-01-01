import { invokeNative } from './desktop.ts'

/**
 * Calls the Spicy Lyrics SDK in the web view that the installed apps open for it. Rejects with one
 * of the error codes of the SDK. The message is shown above its check for bots.
 */
export const requestSpicyLyricsPage = <T>(
	method: 'getLyrics' | 'search',
	argument: unknown,
	checkMessage: string,
): Promise<T> => invokeNative<T>('spicy_lyrics_page_request', { method, argument, checkMessage })
