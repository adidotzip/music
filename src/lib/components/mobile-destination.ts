import type { RouteId } from '$app/types'

export type MobileDestination = 'search' | 'home' | 'discovery' | 'library' | 'settings'

/** Opens the songs with the focus on their search field. */
export const SEARCH_HASH = '#search'

const HOME_ROUTE: RouteId = '/(app)/home'
/** Mixes are listed on Home, not among the music to discover. */
const MIX_ROUTE: RouteId = '/(app)/discovery/mix/[number]'
const LIBRARY_ROUTE: RouteId = '/(app)/library/[[slug=libraryEntities]]'
const SETTINGS_ROUTES: readonly RouteId[] = ['/(app)/settings', '/(app)/about']

interface CurrentPage {
	routeId: string | null
	slug: string | undefined
	hash: string
}

/** Nothing for pages without the navigation, such as the player. */
export const getMobileDestination = ({
	routeId,
	slug,
	hash,
}: CurrentPage): MobileDestination | undefined => {
	if (routeId === null) {
		return undefined
	}

	if (routeId === HOME_ROUTE || routeId === MIX_ROUTE) {
		return 'home'
	}

	if (SETTINGS_ROUTES.some((route) => route === routeId)) {
		return 'settings'
	}

	if (routeId.startsWith(LIBRARY_ROUTE)) {
		const isSearch = slug === 'tracks' && hash === SEARCH_HASH

		return isSearch ? 'search' : 'library'
	}

	return routeId.startsWith('/(app)/discovery') ? 'discovery' : undefined
}

export const focusLibrarySearch = (): void => {
	document.querySelector<HTMLInputElement>('[data-library-search]')?.focus()
}
