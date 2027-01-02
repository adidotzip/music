import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getAnimatedArtwork } from '#lib/library/artwork/animated-artwork.ts'
import { isSafari } from '#lib/platform/ua.ts'
import AnimatedArtwork from '../AnimatedArtwork.svelte'

vi.mock('#lib/stores/main/use-store.ts', () => ({
	useMainStore: () => ({ animatedArtworkEnabled: true }),
}))
vi.mock('#lib/platform/ua.ts', () => ({ isSafari: vi.fn(() => true) }))
const { Hls } = vi.hoisted(() => {
	class Hls {
		static Events = { ERROR: 'hlsError' }
		static isSupported = () => true
		static loadSource = vi.fn()
		on = vi.fn()
		loadSource = Hls.loadSource
		attachMedia = vi.fn()
		destroy = vi.fn()
	}

	return { Hls }
})
vi.mock('hls.js/light', () => ({ default: Hls }))
vi.mock('#lib/library/artwork/animated-artwork.ts', () => ({ getAnimatedArtwork: vi.fn() }))

const URL = 'https://x.test/a.m3u8'
let setInView: (isIntersecting: boolean) => void
let isHidden = false
let component: ReturnType<typeof mount> | undefined
const play = vi.fn(() => Promise.resolve())
const pause = vi.fn()

const show = (props = {}): HTMLVideoElement => {
	component = mount(AnimatedArtwork, {
		target: document.body,
		props: { artist: 'Ada', album: 'Tides', ...props },
	})
	flushSync()

	return document.querySelector('video') as HTMLVideoElement
}

const scrollTo = async (isIntersecting: boolean) => {
	setInView(isIntersecting)
	flushSync()
	await vi.advanceTimersByTimeAsync(500)
	flushSync()
}

beforeEach(() => {
	vi.useFakeTimers()
	isHidden = false
	vi.mocked(getAnimatedArtwork).mockResolvedValue({ url: URL })
	vi.stubGlobal(
		'IntersectionObserver',
		class {
			constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
				setInView = (isIntersecting) => callback([{ isIntersecting }])
			}
			observe() {}
			disconnect() {}
		},
	)
	vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() =>
		isHidden ? 'hidden' : 'visible',
	)
	vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('maybe')
	vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
	vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play)
	vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(pause)
	vi.spyOn(HTMLMediaElement.prototype, 'currentSrc', 'get').mockReturnValue(URL)
})

afterEach(async () => {
	if (component) {
		await unmount(component)
		component = undefined
	}
	vi.useRealTimers()
	vi.unstubAllGlobals()
	vi.restoreAllMocks()
	vi.clearAllMocks()
})

it('loads only what is looked at, and lets go of it afterwards', async () => {
	const video = show()
	await vi.advanceTimersByTimeAsync(1000)
	expect(getAnimatedArtwork).not.toHaveBeenCalled()

	await scrollTo(true)
	expect(video.src).toBe(URL)
	await scrollTo(false)
	expect(video.hasAttribute('src')).toBe(false)
})

it('asks for nothing that is only scrolled past', async () => {
	show()
	setInView(true)
	flushSync()
	await vi.advanceTimersByTimeAsync(100)
	await scrollTo(false)

	expect(getAnimatedArtwork).not.toHaveBeenCalled()
})

it('does not load while the music is paused', async () => {
	show({ isPaused: true })
	await scrollTo(true)

	expect(getAnimatedArtwork).not.toHaveBeenCalled()
})

it('stands still while the window is hidden and goes on without loading again', async () => {
	const video = show()
	await scrollTo(true)
	pause.mockClear()
	play.mockClear()
	for (const hidden of [true, false]) {
		isHidden = hidden
		document.dispatchEvent(new Event('visibilitychange'))
		flushSync()
		expect(video.autoplay).toBe(!hidden)
	}

	expect(pause).toHaveBeenCalledTimes(1)
	expect(play).toHaveBeenCalledTimes(1)
	expect(getAnimatedArtwork).toHaveBeenCalledTimes(1)
})

it('does not rely on the player of Chromium, which fails on Android', async () => {
	vi.mocked(isSafari).mockReturnValueOnce(false)
	const video = show()
	await scrollTo(true)
	await vi.waitFor(() => expect(Hls.loadSource).toHaveBeenCalledWith(URL))

	expect(video.hasAttribute('src')).toBe(false)
})
