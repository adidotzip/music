import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordListening } from '#lib/discovery/recommendations/signals.ts'
import { hasOnlineCatalog } from '#lib/platform/desktop.ts'
import { PlayHistoryTracker } from '#lib/stores/player/play-history-tracker.ts'

vi.mock('#lib/discovery/recommendations/signals.ts', () => ({
	recordListening: vi.fn(() => Promise.resolve()),
}))
vi.mock('#lib/library/play-history-actions.ts', () => ({
	dbAddToPlayHistory: vi.fn(() => Promise.resolve()),
}))
vi.mock('#lib/platform/desktop.ts', () => ({ hasOnlineCatalog: vi.fn() }))

const playFor = (seconds: number): void => {
	const tracker = new PlayHistoryTracker()
	tracker.begin(1)
	tracker.update(seconds, 200)
	tracker.begin(2)
}

describe('listening outcomes', () => {
	beforeEach(() => {
		vi.mocked(hasOnlineCatalog).mockReturnValue(true)
	})

	afterEach(() => {
		vi.clearAllMocks()
	})

	it('tells skipped, played and completed songs apart', () => {
		playFor(10)
		playFor(100)
		playFor(195)

		expect(vi.mocked(recordListening).mock.calls).toEqual([
			[1, 'skipped'],
			[1, 'played'],
			[1, 'completed'],
		])
	})

	it('ignores a song that was left right away', () => {
		playFor(1)

		expect(recordListening).not.toHaveBeenCalled()
	})

	it('records a song that ended on its own once', () => {
		const tracker = new PlayHistoryTracker()
		tracker.begin(1)
		tracker.update(5, 200)
		tracker.complete()
		tracker.begin(2)

		expect(recordListening).toHaveBeenCalledExactlyOnceWith(1, 'completed')
	})

	it('collects nothing on the website', () => {
		vi.mocked(hasOnlineCatalog).mockReturnValue(false)
		playFor(195)

		expect(recordListening).not.toHaveBeenCalled()
	})
})
