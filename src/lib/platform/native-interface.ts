import { createNativeChannel, invokeNative, isAndroidApp } from './desktop.ts'

interface Insets {
	top: number
	right: number
	bottom: number
	left: number
}

/**
 * Makes the sizes of the system bars available as `--native-inset-*`. Older versions of the
 * Android web view do not report them as safe areas.
 */
export const watchNativeInsets = (): void => {
	if (!isAndroidApp()) {
		return
	}

	const applyInsets = (insets: Insets) => {
		const { style } = document.documentElement
		for (const [side, size] of Object.entries(insets)) {
			style.setProperty(`--native-inset-${side}`, `${size}px`)
		}
	}
	invokeNative('plugin:adi-android|watch_insets', {
		channel: createNativeChannel(applyInsets),
	}).catch((error: unknown) => console.warn('The system bars are unknown', error))
}

const closeHandlers: (() => void)[] = []

const updateBackHandler = (): void => {
	const channel =
		closeHandlers.length > 0 ? createNativeChannel(() => closeHandlers.at(-1)?.()) : null
	invokeNative('plugin:adi-android|set_back_handler', { channel }).catch((error: unknown) =>
		console.warn('The back button cannot be handled', error),
	)
}

/**
 * Lets the back button of Android close what is open instead of leaving the page below it.
 * What opened last closes first. Returns a function that ends this.
 */
export const closeOnBackButton = (close: () => void): (() => void) => {
	if (!isAndroidApp()) {
		return () => {}
	}

	closeHandlers.push(close)
	if (closeHandlers.length === 1) {
		updateBackHandler()
	}

	return () => {
		const index = closeHandlers.lastIndexOf(close)
		if (index === -1) {
			return
		}

		closeHandlers.splice(index, 1)
		if (closeHandlers.length === 0) {
			updateBackHandler()
		}
	}
}
