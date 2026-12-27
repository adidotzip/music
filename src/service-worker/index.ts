import { version } from '$app/env'
import { PUBLIC_FALLBACK_PAGE } from '$app/env/public'
import { assets, immutable, prerendered } from '$app/manifest'
import { asset, resolve as resolveTyped } from '$app/paths'

const resolve = resolveTyped as unknown as (...args: unknown[]) => string

import { self } from '$app/service-worker'

const CACHE = `cache-${version}`
const FALLBACK_PAGE = asset(PUBLIC_FALLBACK_PAGE)
const ASSETS = [
	...immutable.map(({ path }) => new URL(path, self.location.href).pathname),
	...assets.map(({ path }) => asset(path)),
	...prerendered.map(({ path }) => resolve(path)),
	FALLBACK_PAGE,
]

self.addEventListener('install', (event) => {
	// Create a new cache and add all files to it
	async function addFilesToCache() {
		const cache = await caches.open(CACHE)
		await cache.addAll(ASSETS)
	}

	event.waitUntil(addFilesToCache())
})

self.addEventListener('activate', (event) => {
	self.clients.claim()

	// Remove previous cached data from disk
	async function deleteOldCaches() {
		for (const key of await caches.keys()) {
			if (key !== CACHE) {
				await caches.delete(key)
			}
		}
	}

	event.waitUntil(deleteOldCaches())
})

self.addEventListener('fetch', (event) => {
	const { request } = event

	// ignore POST requests etc
	if (request.method !== 'GET') {
		return
	}

	const url = new URL(request.url)

	if (url.origin !== self.location.origin) {
		return
	}

	const isNavigationRequest = request.mode === 'navigate'

	if (!(ASSETS.includes(url.pathname) || i¶»§q«^