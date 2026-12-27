const UPDATE_CHECK_INTERVAL = 30 * 60 * 1000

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

/** @public */
export const registerServiceWorker = async (options: RegisterSwOptions = {}) => {
	if (import.meta.env.DEV || !('serviceWorker' in navigator)) {
		return
	}

	await waitForPageToLoad()

	const { serviceWorker } = navigator
	const hadController = Boolean(serviceWorker.controller)
	const registration = await serviceWorker.register('/service-worker.js', {
		scope: '/',
		type: 'module',
		updateViaCache: 'none',
	})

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
				registration¶»§q«^