import { assign } from '#lib/helpers/utils/assign.ts'
import { wait } from '#lib/helpers/utils/wait.ts'
import { type DatabaseChangeDetailsList, onDatabaseChange } from '../events.ts'

export type QueryStatus = 'loading' | 'loaded' | 'error'

interface QueryBaseResult {
	status: QueryStatus
}

interface QueryLoadedResult<Result> {
	status: 'loaded'
	loading: false
	value: Result
	error: undefined
}

interface QueryLoadingResult<Result> {
	status: 'loading'
	loading: true
	value: Result | undefined
	error: undefined
}

interface QueryErrorResult<Result> {
	status: 'error'
	loading: false
	value: Result | undefined
	error: unknown
}

export type QueryResult<Result> = QueryBaseResult &
	(QueryLoadedResult<Result> | QueryLoadingResult<Result> | QueryErrorResult<Result>)

export type QueryMutate<Result> = (value: Result | ((prev: Result | undefined) => Result)) => void

export interface DbChangeActions<Result> {
	mutate: QueryMutate<Result>
	refetch: () => void
}

export type DatabaseChangeHandler<Result> = (
	changes: DatabaseChangeDetailsList,
	actions: DbChangeActions<Result>,
) => void

export type QueryKeyPrimitiveValue = number | string | boolean
export type QueryKey = QueryKeyPrimitiveValue | QueryKeyPrimitiveValue[]

const normalizeKey = <const K extends QueryKey>(key: K): QueryKeyPrimitiveValue =>
	Array.isArray(key) ? key.join(',') : key

export interface QueryBaseOptions<K extends QueryKey, Result> {
	key: K | (() => K)
	fetcher: (key: K, signal: AbortSignal) => Promise<Result> | Result
	onDatabaseChange?: DatabaseChangeHandler<Result>
}

export type QueryStateInternal<Result> = Omit<QueryResult<Result>, 'loading'>

/** Results are replaced, never modified. Tracking every item of a long list would be costly. */
class QueryState<Result> {
	status: QueryStatus = $state.raw('loading')
	error: unknown = $state.raw()
	value: Result | undefined = $state.raw()
}

/** Pause after a refetch, relative to how long it took, while changes keep coming in. */
const REFETCH_PAUSE_FACTOR = 2

export class QueryImpl<K extends QueryKey, Result> {
	state = new QueryState<Result>() as QueryStateInternal<Result>

	resolvedKey: QueryKeyPrimitiveValue | undefined = undefined

	#abortController: AbortController | undefined = undefined

	options: QueryBaseOptions<K, Result>

	constructor(options: QueryBaseOptions<K, Result>) {
		this.options = options
	}

	#getKey() {
		const key = this.options.key

		return typeof key === 'function' ? key() : key
	}

	#setErrorState = (e: unknown, normalizedKey: QueryKeyPrimitiveValue) => {
		this.resolvedKey = normalizedKey
		assign(this.state, {
			status: 'error',
			value: undefined,
			error: e,
		})
	}

	#setLoadedState = (value: Result, normalizedKey: QueryKeyPrimitiveValue) => {
		this.resolvedKey = normalizedKey
		assign(this.state, {
			status: 'loaded',
			value,
			error: undefined,
		})
	}

	#loadWithKey = async (key: K, normalizedKey: QueryKeyPrimitiveValue) => {
		this.#abortController?.abort()
		const controller = new AbortController()
		this.#abortController = controller

		try {
			const result = this.options.fetcher(key, controller.signal)

			if (result instanceof Promise) {
				// We only need to set loading state if it is async
				assign(this.state, {
					status: 'loading',
					error: undefined,
				})

				const resultValue = await result
				if (controller.signal.aborted) {
					return
				}

				this.#setLoadedState(resultValue, normalizedKey)
			} else {
				this.#setLoadedState(result, normalizedKey)
			}
		} catch (e) {
			// A newer request has taken over, the failure of this one says nothing about it.
			if (controller.signal.aborted) {
				return
			}

			this.#setErrorState(e, normalizedKey)
		}
	}

	load = (): Promise<void> => {
		const key = this.#getKey()
		const normalizedKey = normalizeKey(key)

		return this.#loadWithKey(key, normalizedKey)
	}

	#isRefetching = false
	#isRefetchNeeded = false
	#isStopped = false

	/**
	 * A scan announces every song it adds. Starting over for each of them would never finish on
	 * a large library, so whatever changes during a refetch is covered by a single one after it.
	 */
	#refetch = async (): Promise<void> => {
		this.#isRefetchNeeded = true
		if (this.#isRefetching) {
			return
		}

		this.#isRefetching = true
		while (this.#isRefetchNeeded && !this.#isStopped) {
			this.#isRefetchNeeded = false
			const startedAt = performance.now()
			await this.load()
			await wait((performance.now() - startedAt) * REFETCH_PAUSE_FACTOR)
		}
		this.#isRefetching = false
	}

	setupListeners = (): void => {
		$effect(() => {
			const key = this.#getKey()
			const normalizedKey = normalizeKey(key)

			untrack(() => {
				if (this.resolvedKey === normalizedKey) {
					return
				}

				void this.#loadWithKey(key, normalizedKey)
			})
		})

		$effect(() => {
			const stopListening = untrack(() =>
				onDatabaseChange((changes) => {
					this.options.onDatabaseChange?.(changes, {
						mutate: (v) => {
							const value =
								typeof v === 'function'
									? (v as (prev: Result | undefined) => Result)(this.state.value)
									: v

							this.#setLoadedState(value, normalizeKey(this.#getKey()))
						},
						refetch: this.#refetch,
					})
				}),
			)
			this.#isStopped = false

			return () => {
				this.#isStopped = true
				stopListening()
			}
		})
	}
}

export class QueryResultBox<Result> {
	#state: QueryStateInternal<Result>

	constructor(state: QueryStateInternal<Result>) {
		this.#state = state
	}

	get value() {
		return this.#state.value
	}

	get error() {
		return this.#state.error
	}

	get status() {
		return this.#state.status
	}

	get loading() {
		return this.#state.status === 'loading'
	}
}
