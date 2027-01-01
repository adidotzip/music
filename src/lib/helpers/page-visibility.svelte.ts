import { createSubscriber } from 'svelte/reactivity'

const subscribe = createSubscriber((update) => {
	document.addEventListener('visibilitychange', update)

	return () => document.removeEventListener('visibilitychange', update)
})

/** False while the window is minimized or the tab is in the background. Reactive. */
export const isPageVisible = (): boolean => {
	subscribe()

	return document.visibilityState === 'visible'
}
