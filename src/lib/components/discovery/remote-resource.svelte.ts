/**
 * Loads the online data of the current key. Responses of an earlier key are discarded, so
 * moving quickly between pages never shows the data of the wrong one.
 * Must be created while a component initializes.
 */
export class RemoteResource<T> {
	#attempt = $state(0)
	#loadedKey: string | undefined

	value: T | undefined = $state.raw()
	error: unknown = $state.raw()
	loading = $state(false)

	/** @param getKey Nothing is loaded while it returns undefined. */
	constructor(getKey: () => string | undefined, load: (key: string) => Promise<T>) {
		$effect.pre(() => {
			void this.#attempt
			const key = getKey()

			return untrack(() => this.#start(key, load))
		})

		$effect(() => {
			const retryFailed = () => {
				if (this.error !== undefined) {
					this.retry()
				}
			}
			window.addEventListener('online', retryFailed)

			return () => window.removeEventListener('online', retryFailed)
		})
	}

	retry = (): void => {
		this.#attempt += 1
	}

	#start(key: string | undefined, load: (key: string) => Promise<T>): () => void {
		if (key !== this.#loadedKey) {
			this.value = undefined
		}
		this.#loadedKey = key
		this.error = undefined
		this.loading = key !== undefined
		if (key === undefined) {
			return () => {}
		}

		let isCurrent = true
		load(key)
			.then((value) => {
				if (isCurrent) {
					this.value = value
				}
			})
			.catch((error: unknown) => {
				if (isCurrent) {
					console.warn(`Failed to load "${key}"`, error)
					this.error = error
				}
			})
			.finally(() => {
				if (isCurrent) {
					this.loading = false
				}
			})

		return () => {
			isCurrent = false
		}
	}
}
