import { resolve } from '$app/paths'
import { isAndroidApp, isDesktopApp } from './desktop.ts'

const UPDATE_CHECK_INTERVAL = 30 * 60 * 1000
/** Switching between windows must not turn into a request each time. */
const MIN_UPDATE_CHECK_INTERVAL = 10 * 60 * 1000

const waitForPageToLoad = () => {
	const { promise, resolve } = Promise.withResolvers<void>()

	if (document.readyState === 'loading') {
		window.addEventListener('load', () => resolve(), { once: true })
	} else {
		resolve()
	}

	return promise
}

/** @public */
export interface RegisterSwOptions {
	onNeedRefresh?: (updateSw: () => void) => void
}

/** The desktop app brings its own files. A copy of them would only use up space and get outdated. */
const removeServiceWorker = async (): Promise<void> => {
	const registrations = await navigator.serviceWorker.getRegistrations()
	if (registrations.length === 0) {
		return
	}

	await Promise.all(registrations.map((registration) => registration.unregister()))
	await Promise.all((await caches.keys()).map((key) => caches.delete(key)))
}

/** @public */
export const registerServiceWorker = async (options: RegisterSwOptions = {}) => {
	// The Android app contains all files itself, its web view keeps service workers away from them.
	if (import.meta.env.DEV || isAndroidApp() || !('serviceWorker' in navigator)) {
		return
	}

	await waitForPageToLoad()
	if (isDesktopApp()) {
		await removeServiceWorker().catch((error: unknown) => {
			console.warn('[Adi Music] Could not remove the offline copy:', error)
		})

		return
	}

	const { serviceWorker } = navigator
	const hadController = Boolean(serviceWorker.controller)
	const registration = await serviceWorker.register(
		`${resolve('/(marketing)')}service-worker.js`,
		{
			scope: resolve('/(marketing)'),
			type: 'module',
			updateViaCache: 'none',
		},
	)

	let refreshing = false
	let hasController = hadController

	const activateUpdate = (reg: ServiceWorkerRegistration) => {
		const updateSw = () => reg.waiting?.postMessage('skip-waiting')

		if (options.onNeedRefresh) {
			options.onNeedRefresh(updateSw)
		} else {
			updateSw()
		}
	}

	// Apply an update that was downloaded during a previous visit.
	if (registration.waiting) {
		activateUpdate(registration)
	}

	registration.addEventListener('updatefound', () => {
		const installing = registration.installing
		if (!installing) {
			return
		}

		installing.addEventListener('statechange', () => {
			if (
				installing.state === 'installed' &&
				registration.waiting &&
				serviceWorker.controller
			) {
				activateUpdate(registration)
			}
		})
	})

	serviceWorker.addEventListener('controllerchange', () => {
		if (!hasController) {
			// First install: take control without reloading the page.
			hasController = true
			return
		}

		if (!refreshing) {
			refreshing = true
			window.location.reload()
		}
	})

	let checkedAt = 0
	const checkForUpdates = () => {
		const isDue = Date.now() - checkedAt > MIN_UPDATE_CHECK_INTERVAL
		if (!(isDue && navigator.onLine) || document.visibilityState === 'hidden') {
			return
		}

		checkedAt = Date.now()
		void registration.update().catch((error: unknown) => {
			console.warn('[Adi Music] Could not check for web app updates:', error)
		})
	}

	// Check now, when the user returns to the app, and periodically while it is open.
	checkForUpdates()
	window.addEventListener('focus', checkForUpdates)
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'visible') {
			checkForUpdates()
		}
	})
	window.setInterval(checkForUpdates, UPDATE_CHECK_INTERVAL)
}
