const MAX_REMEMBERED = 30
/** Going back to a page should not even ask the database. */
const REMEMBERED_MS = 10 * 60_000

interface RememberedValue {
	value: unknown
	loadedAt: number
}

type LoadResource<T> = (key: string) => Promise<T>

const rememberedByLoader = new WeakMap<object, Map<string, RememberedValue>>()

const recall = <T>(load: LoadResource<T>, key: string): RememberedValue | undefined => {
	const found = rememberedByLoader.get(load)?.get(key)

	return found && Date.now() - found.loadedAt < REMEMBERED_MS ? found : undefined
}

const remember = <T>(load: LoadResource<T>, key: string, value: T): void => {
	const values = rememberedByLoader.get(load) ?? new Map<string, RememberedValue>()
	rememberedByLoader.set(load, values)
	values.delete(key)
	values.set(key, { value, loadedAt: Date.now() })
	const [oldest] = values.keys()
	if (values.size > MAX_REMEMBERED && oldest !== undefined) {
		values.delete(oldest)
	}
}

/**
 * Loads the online data of the current key. Responses of an earlier key are discarded, so
 * moving quickly between pages never shows the data of the wrong one. What was loaded a moment
 * ago is there right away, so a page that is opened again neither flickers nor loses its place.
 * Must be created while a component initializes.
 */
export class RemoteResource<T> {
	#attempt = $state(0)
	#loadedKey: string | undefined

	value: T | undefined = $state.raw()
	error: unknown = $state.raw()
	loading = $state(false)

	/**
	 * @param getKey Nothing is loaded while it returns undefined.
	 * @param load Responses are remembered by this function, so it must not be created anew for
	 * every component.
	 */
	constructor(getKey: () => string | undefined, load: LoadResource<T>) {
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

	#start(key: string | undefined, load: LoadResource<T>): () => void {
		if (key !== this.#loadedKey) {
			this.value = undefined
		}
		this.#loadedKey = key
		this.error = undefined
		this.loading = key !== undefined
		if (key === undefined) {
			return () => {}
		}

		const remembered = recall(load, key)
		if (remembered) {
			this.value = remembered.value as T
			this.loading = false

			return () => {}
		}

		let isCurrent = true
		load(key)
			.then((value) => {
				remember(load, key, value)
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
