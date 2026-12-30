const MIN_FRAMES_PER_SECOND = 24
const FRAMES_PER_WINDOW = 90
const SLOW_WINDOWS_TO_REPORT = 2
/** Longer gaps come from a hidden page or a one-off task, not from slow rendering. */
const MAX_FRAME_GAP_MS = 1000

/**
 * Tells whether animations keep up on this device. Pass it the timestamp of every
 * animation frame, it returns true once the rate stayed too low for a few seconds.
 */
export const createSlowRenderingDetector = (): ((timestamp: number) => boolean) => {
	let previous: number | undefined
	let frames = 0
	let elapsed = 0
	let slowWindows = 0

	return (timestamp) => {
		const gap = previous === undefined ? undefined : timestamp - previous
		previous = timestamp
		if (gap === undefined || gap > MAX_FRAME_GAP_MS) {
			return false
		}

		frames += 1
		elapsed += gap
		if (frames < FRAMES_PER_WINDOW) {
			return false
		}

		const isSlow = (frames * 1000) / elapsed < MIN_FRAMES_PER_SECOND
		slowWindows = isSlow ? slowWindows + 1 : 0
		frames = 0
		elapsed = 0

		return slowWindows >= SLOW_WINDOWS_TO_REPORT
	}
}
