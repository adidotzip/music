import { SvelteSet } from 'svelte/reactivity'

let counter = 0
let fallbackLock: Promise<void> = Promise.resolve()
const pendingTasks = new SvelteSet<number>()
/**
 * Returns reactive boolean value stating if database operation is pending.
 */
export const isDatabaseOperationPending = (): boolean => pendingTasks.size > 0

/**
 * Prevents other tasks using this function from running while one is pending.
 * Uses the Web Locks API across tabs, with a same-tab fallback when unavailable.
 */
export const lockDatabase = async <T = void>(action: () => Promise<T>): Promise<T> => {
	const id = counter
	counter += 1
	pendingTasks.add(id)

	try {
		if (navigator.locks?.request) {
			return await navigator.locks.request('database', () => action())
		}

		const previous = fallbackLock
		let release!: () => void
		fallbackLock = new Promise<void>((resolve) => {
			release = resolve
		})
		await previous

		try {
			return await action()
		} finally {
			release()
		}
	} finally {
		pendingTasks.delete(id)
	}
}
