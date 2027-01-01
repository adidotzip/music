import { LyricsRequestError } from './request.ts'

const MAX_FAILURES = 3
const PAUSE_MS = 5 * 60_000
const RATE_LIMIT_PAUSE_MS = 60_000
/** A refused key does not get better by itself. Saving another one ends the pause. */
const UNAUTHORIZED_PAUSE_MS = 60 * 60_000

interface ProviderHealth {
	failures: number
	pausedUntil: number
}

const health = new Map<string, ProviderHealth>()

/** A provider that keeps failing is left alone for a while. Nothing polls it meanwhile. */
export const isProviderPaused = (id: string): boolean =>
	(health.get(id)?.pausedUntil ?? 0) > Date.now()

export const recordProviderSuccess = (id: string): void => {
	health.delete(id)
}

export const recordProviderFailure = (id: string, error: unknown): void => {
	const failures = (health.get(id)?.failures ?? 0) + 1
	let pause = failures >= MAX_FAILURES ? PAUSE_MS : 0
	if (error instanceof LyricsRequestError && error.kind === 'rate-limited') {
		pause = Math.max(pause, (error.retryAfterSeconds ?? 0) * 1000 || RATE_LIMIT_PAUSE_MS)
	}
	if (error instanceof LyricsRequestError && error.kind === 'unauthorized') {
		pause = UNAUTHORIZED_PAUSE_MS
	}

	health.set(id, { failures, pausedUntil: Date.now() + pause })
}

export const resetProviderHealth = (id?: string): void => {
	if (id === undefined) {
		health.clear()
	} else {
		health.delete(id)
	}
}
