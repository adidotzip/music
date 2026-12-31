import type { RouteId } from '$app/types'

export type MobileDestination = 'search' | 'home' | 'discovery' | 'library' | 'settings'

/** Opens the songs with the focus on their search field. */
export const SEARCH_HASH = '#search'

const LIBRARY_ROUTE: RouteId = '/(app)/library/[[slug=libraryEntities]]'
const SETTINGS_ROUTES: readonly RouteId[] = ['/(app)/settings', '/(app)/about']

interface CurrentPage {
	routeId: string | null
	slug: string | undefined
	hash: string
}

/**
 * The songs are what the app opens with and therefore its home, the library holds the
 * collections made of them. Nothing for pages without the navigation, such as the player.
 */
export const getMobileDestination = ({
	routeId,
	slug,
	hash,
}: CurrentPage): MobileDestination | undefined => {
	if (routeId === null) {
		return undefined
	}

	if (SETTINGS_ROUTES.some((route) => route === routeId)) {
		return 'settings'
	}

	if (routeId.startsWith(LIBRARY_ROUTE)) {
		if (slug === undefined || slug === 'tracks') {
			return hash === SEARCH_HASH ? 'search' : 'home'
		}

		return 'library'
	}

	return routeId.startsWith('/(app)/discovery') ? 'discovery' : undefined
}

export const focusLibrarySearch = (): void => {
	document.querySelector<HTMLInputElement>('[data-library-search]')?.focus()
}
