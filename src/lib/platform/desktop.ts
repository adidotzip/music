import { isAndroid } from './ua.ts'

/** Lets native code send messages to the page. */
export interface NativeChannel<T> {
	onmessage: (message: T) => void
}

interface TauriBridge {
	core?: {
		Channel?: new <T>(onmessage: (message: T) => void) => NativeChannel<T>
		invoke?: <T>(command: string, args?: Record<string, unknown>) => Promise<T>
	}
	event?: {
		listen?: <T>(event: string, handler: (event: { payload: T }) => void) => Promise<() => void>
	}
}

const getBridge = (): TauriBridge | undefined =>
	typeof window === 'undefined'
		? undefined
		: (window as Window & { __TAURI__?: TauriBridge }).__TAURI__

/** Whether this is one of the installed apps instead of the website. */
const isNativeApp = (): boolean => Boolean(getBridge()?.core?.invoke)

/** @public */
export const isAndroidApp = (): boolean => isNativeApp() && isAndroid()

/**
 * The app for macOS, Windows and Linux. The only one that streams and downloads songs.
 * @public
 */
export const isDesktopApp = (): boolean => isNativeApp() && !isAndroid()

/**
 * Whether songs, artists, albums and playlists can be looked up online. This is about their
 * details only, playing them online is up to {@link isDesktopApp}.
 */
export const hasOnlineCatalog = (): boolean => isNativeApp()

/**
 * Calls a native command. Rejects outside of the installed apps.
 * @public
 */
export const invokeNative = <T = void>(
	command: string,
	args?: Record<string, unknown>,
): Promise<T> => {
	const invoke = getBridge()?.core?.invoke
	if (!invoke) {
		return Promise.reject(new Error(m.desktopAppRequired()))
	}

	return invoke<T>(command, args)
}

/**
 * Subscribes to a native event. Outside of the installed apps this is a no-op.
 * @public
 */
export const listenNative = async <T>(
	event: string,
	handler: (payload: T) => void,
): Promise<() => void> => {
	const listen = getBridge()?.event?.listen
	if (!listen) {
		return () => {}
	}

	const unlisten = await listen<T>(event, ({ payload }) => handler(payload))

	return unlisten
}

/** Creates an argument for native commands that report back more than once. */
export const createNativeChannel = <T>(onmessage: (message: T) => void): NativeChannel<T> => {
	const Channel = getBridge()?.core?.Channel
	if (!Channel) {
		throw new Error(m.desktopAppRequired())
	}

	return new Channel<T>(onmessage)
}
