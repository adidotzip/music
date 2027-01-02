import type { PlayHistorySnapshot } from '#lib/db/entities.ts'
import { type ListeningOutcome, recordListening } from '#lib/discovery/recommendations/signals.ts'
import { dbAddToPlayHistory } from '#lib/library/play-history-actions.ts'
import { hasOnlineCatalog } from '#lib/platform/desktop.ts'

const TIME_THRESHOLD_SECONDS = 30
const PERCENT_THRESHOLD = 0.5
/** Leaving a song sooner is a misclick, not an opinion about it. */
const MIN_SKIP_SECONDS = 2
/** Leaving a song this late counts as having heard all of it. */
const COMPLETED_PERCENT = 0.9

export class PlayHistoryTracker {
	#trackId: number | null = null
	#duration = 0
	#maxPlayedTime = 0
	#recorded = false
	#snapshot: PlayHistorySnapshot | undefined

	begin(trackId: number | null, snapshot?: PlayHistorySnapshot): void {
		this.#finalize()
		this.#trackId = trackId
		this.#duration = 0
		this.#maxPlayedTime = 0
		this.#recorded = false
		this.#snapshot = snapshot
	}

	/** Called on every time tick during playback. */
	update(currentTime: number, duration: number): void {
		if (duration > 0) {
			this.#duration = duration
		}
		this.#maxPlayedTime = Math.max(this.#maxPlayedTime, currentTime)
		this.#maybeRecord()
	}

	complete(): void {
		this.#maxPlayedTime = this.#duration
		this.#maybeRecord()
		this.#recordOutcome()
		this.#maxPlayedTime = 0
		this.#recorded = false
		this.#trackId = null
		this.#duration = 0
		this.#snapshot = undefined
	}

	#maybeRecord(): void {
		if (this.#recorded || this.#trackId === null || this.#duration <= 0) {
			return
		}

		const threshold = Math.min(TIME_THRESHOLD_SECONDS, this.#duration * PERCENT_THRESHOLD)
		if (this.#maxPlayedTime >= threshold) {
			this.#recorded = true
			dbAddToPlayHistory(this.#trackId, this.#snapshot).catch((error: unknown) => {
				console.warn('Could not add a song to the history', error)
			})
		}
	}

	#finalize(): void {
		this.#maybeRecord()
		this.#recordOutcome()
		this.#trackId = null
	}

	/** Recommendations exist in the installed apps only, so nothing else collects data for them. */
	#recordOutcome(): void {
		const trackId = this.#trackId
		if (trackId === null || this.#duration <= 0 || !hasOnlineCatalog()) {
			return
		}

		let outcome: ListeningOutcome
		if (this.#maxPlayedTime >= this.#duration * COMPLETED_PERCENT) {
			outcome = 'completed'
		} else if (this.#recorded) {
			outcome = 'played'
		} else if (this.#maxPlayedTime >= MIN_SKIP_SECONDS) {
			outcome = 'skipped'
		} else {
			return
		}

		recordListening(this.#snapshot ?? trackId, outcome).catch((error: unknown) => {
			console.warn('Failed to remember how a song was received', error)
		})
	}
}
