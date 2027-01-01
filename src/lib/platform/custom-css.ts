const CSS_KEY = 'adi-music-custom-css'
const ENABLED_KEY = 'adi-music-custom-css-enabled'
const STYLE_ELEMENT_ID = 'adi-music-custom-css'

const listeners = new Set<() => void>()

export interface CustomCssSettings {
	enabled: boolean
	css: string
}

export const getCustomCssSettings = (): CustomCssSettings => ({
	enabled: localStorage.getItem(ENABLED_KEY) !== 'false',
	css: localStorage.getItem(CSS_KEY) ?? '',
})

export const saveCustomCssSettings = ({ enabled, css }: CustomCssSettings): void => {
	localStorage.setItem(ENABLED_KEY, String(enabled))
	localStorage.setItem(CSS_KEY, css)
	for (const listener of listeners) {
		listener()
	}
}

const getActiveCustomCss = (): string => {
	const { enabled, css } = getCustomCssSettings()

	return enabled ? css : ''
}

/** Calls `apply` with the active CSS now and after every change. */
export const watchCustomCss = (apply: (css: string) => void): (() => void) => {
	const listener = () => apply(getActiveCustomCss())
	listener()
	listeners.add(listener)

	return () => {
		listeners.delete(listener)
	}
}

/** A way out when custom CSS hides the settings: `?safe-css`, or Ctrl/Cmd + Alt + C. */
const SAFE_PARAMETER = 'safe-css'

const disableCustomCss = (): void => {
	saveCustomCssSettings({ ...getCustomCssSettings(), enabled: false })
}

const handleRescueShortcut = (event: KeyboardEvent): void => {
	if (event.code === 'KeyC' && event.altKey && (event.ctrlKey || event.metaKey)) {
		event.preventDefault()
		disableCustomCss()
	}
}

/** Keeps the user's CSS applied to the document. */
export const applyCustomCssToDocument = (): (() => void) => {
	const style = document.createElement('style')
	style.id = STYLE_ELEMENT_ID
	// Styles of pages are added to the head while they load, this one has to stay the last.
	document.body.append(style)

	if (new URLSearchParams(location.search).has(SAFE_PARAMETER)) {
		disableCustomCss()
	}
	window.addEventListener('keydown', handleRescueShortcut, { capture: true })

	const unwatch = watchCustomCss((css) => {
		style.textContent = css
	})

	return () => {
		unwatch()
		window.removeEventListener('keydown', handleRescueShortcut, { capture: true })
		style.remove()
	}
}
