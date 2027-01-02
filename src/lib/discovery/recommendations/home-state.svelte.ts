import { onDatabaseChange } from '#lib/db/events.ts'
import { HOUR_MS } from '../remote-cache.ts'
import type { DiscoverySong } from '../song.ts'
import { createDiscoveryHome, type DiscoveryHome } from './home.ts'
import { getDiscoverySongKey } from './ranking.ts'
import { getSongSignals, recordImpressions } from './signals.ts'

const MAX_AGE_MS = 6 * HOUR_MS

const getDay = (date: Date): string =>
	`${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`

const withoutSongs = (songs: DiscoverySong[], keys: ReadonlySet<string>): DiscoverySong[] =>
	songs.filter((song) => !keys.has(getDiscoverySongKey(song)))

/**
 * The recommendations of the current session. They stay the same while the listener looks
 * around and are renewed on request, on a new day, or once they are outdated.
 */
class DiscoveryHomeState {
	home: DiscoveryHome | undefined = $state.raw()
	loading = $state(false)
	error: unknown = $state.raw()

	#builtAt = 0
	#day = ''
	/** Raised by every manual refresh, so that it leads to a different selection. */
	#refreshCount = 0
	/** Changes with every build, an outdated one is discarded. */
	#buildId = 0

	/** Builds the recommendations unless current ones exist. Returns a cleanup. */
	mount = (): (() => void) => {
		const unsubscribe = onDatabaseChange((changes) => {
			if (changes.some(({ storeName }) => storeName === 'discoveryCache')) {
				// Listening data was erased, and with it everything that was derived from it.
				void this.#build()
			} else if (changes.some(({ storeName }) => storeName === 'songSignals')) {
				void this.#removeDismissed()
			}
		})

		// What could not be built is tried again once there is a connection.
		if (this.error !== undefined && !navigator.onLine) {
			return unsubscribe
		}

		const now = new Date()
		if (
			!(this.home || this.loading) ||
			this.#day !== getDay(now) ||
			now.getTime() - this.#builtAt > MAX_AGE_MS
		) {
			void this.#build()
		}

		return unsubscribe
	}

	refresh = (): void => {
		this.#refreshCount += 1
		void this.#build()
	}

	#build = async (): Promise<void> => {
		this.#buildId += 1
		const buildId = this.#buildId
		const now = new Date()
		const day = getDay(now)
		this.#day = day
		this.#builtAt = now.getTime()
		this.loading = true
		this.error = undefined
		try {
			const home = await createDiscoveryHome({ now, seed: `${day}:${this.#refreshCount}` })
			if (buildId !== this.#buildId) {
				return
			}

			this.home = home
			void this.#rememberShown(home)
		} catch (error) {
			if (buildId === this.#buildId) {
				console.warn('Failed to build recommendations', error)
				this.error = error
			}
		} finally {
			if (buildId === this.#buildId) {
				this.loading = false
			}
		}
	}

	/** Songs that keep being shown without being played make room for others. */
	#rememberShown = async (home: DiscoveryHome): Promise<void> => {
		try {
			await recordImpressions([
				...home.madeForYou,
				...home.basedOnListening,
				...home.similarToFavorites,
				...home.somethingNew,
			])
		} catch (error) {
			console.warn('Failed to remember the shown recommendations', error)
		}
	}

	#removeDismissed = async (): Promise<void> => {
		const dismissed = new Set(
			(await getSongSignals())
				.filter(({ dismissedAt }) => dismissedAt !== undefined)
				.map(({ key }) => key),
		)
		const { home } = this
		if (!home || dismissed.size === 0) {
			return
		}

		this.home = {
			...home,
			madeForYou: withoutSongs(home.madeForYou, dismissed),
			basedOnListening: withoutSongs(home.basedOnListening, dismissed),
			similarToFavorites: withoutSongs(home.similarToFavorites, dismissed),
			somethingNew: withoutSongs(home.somethingNew, dismissed),
			trending: withoutSongs(home.trending, dismissed),
			mixes: home.mixes.map((mix) => ({ ...mix, songs: withoutSongs(mix.songs, dismissed) })),
		}
	}
}

export const discoveryHome = new DiscoveryHomeState()
