import { findArtist } from '#lib/discovery/catalog.ts'
import { OfflineError } from '#lib/discovery/remote-cache.ts'
import { hasOnlineCatalog } from '#lib/platform/desktop.ts'

const CONCURRENT_LOOKUPS = 2
/** Artists that are only scrolled past are not worth a request. */
const VISIBLE_DELAY_MS = 400

let activeLookups = 0
const waiting = new Set<() => void>()

const runNext = (): void => {
	const [next] = waiting
	if (next && activeLookups < CONCURRENT_LOOKUPS) {
		waiting.delete(next)
		next()
	}
}

/**
 * Looks up the picture of an artist for as long as the component shows it. The website
 * asks nobody and shows the placeholder.
 */
export const createArtistImage = (
	getName: () => string | undefined,
): (() => string | undefined) => {
	let image = $state<string>()

	$effect(() => {
		const name = getName()
		image = undefined
		if (!(name && hasOnlineCatalog())) {
			return
		}

		let isCurrent = true
		const lookUp = () => {
			activeLookups += 1
			findArtist(name)
				.then((artist) => {
					if (isCurrent) {
						image = artist?.thumbnail || undefined
					}
				})
				.catch((error: unknown) => {
					if (!(error instanceof OfflineError)) {
						console.warn('Could not load the picture of an artist', error)
					}
				})
				.finally(() => {
					activeLookups -= 1
					runNext()
				})
		}
		const timeout = setTimeout(() => {
			waiting.add(lookUp)
			runNext()
		}, VISIBLE_DELAY_MS)

		return () => {
			isCurrent = false
			clearTimeout(timeout)
			waiting.delete(lookUp)
		}
	})

	return () => image
}
