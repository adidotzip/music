import { page } from '$app/state'
import { isAndroidApp, isDesktopApp } from '#lib/platform/desktop.ts'
import type { PlayerStore } from '#lib/stores/player/player.svelte.ts'

/** Groups and parameters of a route. */
const NAMELESS_SEGMENT = /^[([]/

const getPlatform = (): string => {
	if (isAndroidApp()) {
		return 'android'
	}

	return isDesktopApp() ? 'desktop' : 'web'
}

/** `/(app)/discovery/artist/[id]` becomes `discovery-artist`. */
export const getPageName = (routeId: string | null): string =>
	(routeId ?? '')
		.split('/')
		.filter((segment) => segment !== '' && !NAMELESS_SEGMENT.test(segment))
		.join('-')

/** Tells custom CSS what the app shows, documented in CUSTOM_CSS.md. */
export const describeDocument = (player: PlayerStore): void => {
	$effect(() => {
		const { dataset } = document.documentElement
		dataset.platform = getPlatform()
		dataset.page = getPageName(page.route.id)
		dataset.collection = page.params.slug ?? ''
		document.documentElement.toggleAttribute('data-details', page.params.uuid !== undefined)
	})
	$effect(() => {
		document.documentElement.toggleAttribute('data-playing', player.playing)
	})
}
