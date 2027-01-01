import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '@uimaxbai/am-lyrics/am-lyrics.js'

interface TestAmLyrics extends HTMLElement {
	ttml: string
	ttmlSource: string
	currentTime: number
	playbackRate: number
	paused: boolean
	interpolate: boolean
	lyrics?: unknown[]
	updateComplete: Promise<boolean>
	estimatedPlaybackTime: () => number
	_onTimeChanged: (oldTime: number, newTime: number, isSeek: boolean) => void
	downloadLyrics: () => void
}

const LINES = Array.from({ length: 30 }, (_, index) => {
	const start = index * 2

	return `<p begin="${start}" end="${start + 2}"><span begin="${start}" end="${start + 1}">one</span> <span begin="${start + 1}" end="${start + 2}">two</span></p>`
})
const TTML = `<tt xmlns="http://www.w3.org/ns/ttml"><body><div>${LINES.join('')}</div></body></tt>`

const mount = async (ttml = TTML, source = 'Unison'): Promise<TestAmLyrics> => {
	const element = document.createElement('am-lyrics') as TestAmLyrics
	element.ttml = ttml
	element.ttmlSource = source
	element.interpolate = true
	element.paused = false
	document.body.append(element)
	await element.updateComplete
	await vi.advanceTimersByTimeAsync(50)

	return element
}

/** Reports the position four times a second, like the audio engines do. */
const play = async (element: TestAmLyrics, seconds: number, rate: number, from = 0) => {
	for (let step = 0; step <= seconds * 4; step += 1) {
		element.currentTime = (from + (step / 4) * rate) * 1000
		await vi.advanceTimersByTimeAsync(250)
	}
}

const { animate } = Element.prototype

beforeEach(() => {
	// Browsers do not report cancelled animations as unhandled errors, unlike happy-dom.
	vi.spyOn(Element.prototype, 'animate').mockImplementation(function (this: Element, ...args) {
		const animation = animate.apply(this, args)
		animation.finished.catch(() => {})

		return animation
	})
	vi.useFakeTimers()
	vi.stubGlobal(
		'fetch',
		vi.fn(() => Promise.reject(new Error('offline'))),
	)
})

afterEach(() => {
	document.body.replaceChildren()
	vi.useRealTimers()
	vi.unstubAllGlobals()
	vi.restoreAllMocks()
})

describe('the clock of the lyrics', () => {
	it.each([0.5, 1, 2])('keeps up with the song at a speed of %f', async (rate) => {
		const element = await mount()
		element.playbackRate = rate
		const onTimeChanged = vi.spyOn(element, '_onTimeChanged')
		await play(element, 4, rate)

		// A quarter of a second has passed since the position was reported last.
		expect(element.estimatedPlaybackTime()).toBeCloseTo(4.25 * rate * 1000, -1)
		// Only the first position may count as a jump.
		expect(
			onTimeChanged.mock.calls.filter(([, , isSeek]) => isSeek).length,
		).toBeLessThanOrEqual(1)
	})

	it('goes on from the same place when the speed changes', async () => {
		const element = await mount()
		await play(element, 2, 1)
		const before = element.estimatedPlaybackTime()
		element.playbackRate = 2
		expect(element.estimatedPlaybackTime()).toBeCloseTo(before, 0)
		await vi.advanceTimersByTimeAsync(100)

		expect(element.estimatedPlaybackTime()).toBeCloseTo(before + 200, 0)
	})

	it('only works when a word or line begins or ends', async () => {
		const element = await mount()
		await play(element, 1, 1)
		const onTimeChanged = vi.spyOn(element, '_onTimeChanged')
		// Sixty positions per second for four seconds, in which two lines of two words pass.
		for (let frame = 0; frame < 240; frame += 1) {
			element.currentTime = 1250 + (frame * 1000) / 60
			await vi.advanceTimersByTimeAsync(1000 / 60)
		}

		expect(onTimeChanged.mock.calls.length).toBeGreaterThan(0)
		expect(onTimeChanged.mock.calls.length).toBeLessThan(40)
	})

	it('follows jumps in both directions, and stands still while paused', async () => {
		const element = await mount()
		await play(element, 1, 1)
		for (const seconds of [40, 5]) {
			element.currentTime = seconds * 1000
			expect(element.currentTime).toBe(seconds * 1000)
		}
		element.paused = true
		await element.updateComplete
		await vi.advanceTimersByTimeAsync(3000)
		expect(element.estimatedPlaybackTime()).toBe(5000)

		element.paused = false
		await element.updateComplete
		await play(element, 1, 1, 5)
		expect(element.estimatedPlaybackTime()).toBeCloseTo(6250, -1)
	})
})

describe('the lyrics component', () => {
	it('never looks for lyrics itself', async () => {
		const element = await mount('<html>')
		await vi.advanceTimersByTimeAsync(20_000)

		expect(element.lyrics).toBeUndefined()
		expect(fetch).not.toHaveBeenCalled()
	})

	it('does not export lyrics of Spicy Lyrics, whose terms forbid it', async () => {
		const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x')
		vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
		const element = await mount(TTML, 'Spicy Lyrics (Apple Music)')
		element.downloadLyrics()
		expect(createUrl).not.toHaveBeenCalled()
		expect(element.shadowRoot?.querySelector('.download-controls')).toBeNull()

		const other = await mount()
		other.downloadLyrics()
		expect(createUrl).toHaveBeenCalledTimes(1)
	})
})
