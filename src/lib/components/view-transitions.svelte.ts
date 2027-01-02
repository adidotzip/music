import { browser } from '$app/env'
import { type AfterNavigate, type OnNavigate, onNavigate } from '$app/navigation'
import type { RouteId } from '$app/types'

export type AppViewTransitionType = 'regular' | 'player' | 'library' | 'disabled'

export type AppViewTransitionTypeMatcherResult = {
	view: AppViewTransitionType
	backwards?: boolean
} | null

export type AppViewTransitionTypeMatcher = (
	to: RouteId,
	from: RouteId,
) => AppViewTransitionTypeMatcherResult

const matchers: (AppViewTransitionTypeMatcher | undefined)[] = []

export const defineViewTransitionMatcher = (callback: AppViewTransitionTypeMatcher): void => {
	matchers.unshift(callback)
	// We only care about last and current matcher,
	// matches from previous routes are not relevant.
	matchers.length = 2
}

type ViewTransitionReadyListener = (
	state: 'before-nav' | 'after-nav',
	match: Exclude<AppViewTransitionTypeMatcherResult, null>,
) => void

const listeners = new Set<ViewTransitionReadyListener>()

const notifyListeners: ViewTransitionReadyListener = (state, match) => {
	for (const listener of listeners) {
		listener(state, match)
	}
}

export const onViewTransitionPrepare = (listener: ViewTransitionReadyListener) => {
	$effect.pre(() => {
		listeners.add(listener)

		return () => {
			queueMicrotask(() => {
				listeners.delete(listener)
			})
		}
	})
}

const viewTransitionsUnsupported = !(
	browser &&
	!!document.startViewTransition &&
	globalThis.ViewTransitionTypeSet
)

/** What the navigation of the app leads to. None of them is above or below another. */
const DESTINATIONS: readonly RouteId[] = [
	'/(app)/home',
	'/(app)/discovery',
	'/(app)/library/[[slug=libraryEntities]]',
	'/(app)/settings',
]

const isBetweenDestinations = ({ from, to }: OnNavigate): boolean =>
	[from, to].every((target) => DESTINATIONS.some((route) => route === target?.route.id))

const resolveView = (nav: OnNavigate | AfterNavigate) => {
	const to = nav.to?.route.id
	const from = nav.from?.route.id

	let customMatch: AppViewTransitionTypeMatcherResult | undefined
	if (to && from) {
		for (const matcher of matchers) {
			const match = matcher?.(to as RouteId, from as RouteId)

			if (match) {
				customMatch = match
				break
			}
		}
	}

	const goingBackwards = 'delta' in nav && nav.delta !== undefined && nav.delta < 0
	const isBackwards = customMatch?.backwards ?? goingBackwards
	const view = customMatch?.view ?? 'regular'

	return { view, isBackwards }
}

export const setupAppViewTransitions = (disabled: () => boolean): void => {
	onNavigate((nav) => {
		if (disabled() || viewTransitionsUnsupported) {
			return
		}

		const { promise, resolve } = Promise.withResolvers<void>()

		const { view, isBackwards } = resolveView(nav)

		if (view === 'disabled') {
			return
		}

		const transition = document.startViewTransition({
			update: () => {
				notifyListeners('before-nav', {
					view,
					backwards: isBackwards,
				})
				resolve()
				return nav.complete.then(() => {
					notifyListeners('after-nav', {
						view,
						backwards: isBackwards,
					})
				})
			},
			types: [
				view,
				isBackwards ? 'backwards' : 'forwards',
				...(isBetweenDestinations(nav) ? ['destination'] : []),
			],
		})
		// The next navigation ends a transition that is still running, which is not an error.
		transition.ready.catch(() => {})
		transition.finished.catch(() => {})

		return promise
	})
}
