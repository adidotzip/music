import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { YouTubeAudioEngine } from '../engine-youtube.svelte.ts'

vi.mock('#lib/platform/desktop.ts', () => ({
	invokeNative: () => new Promise(() => {}),
	isDesktopApp: () => true,
}))

describe('YouTubeAudioEngine', () => {
	const post = vi.fn()
	let frameWindow: { postMessage: typeof post }
	let controller: AbortController
	let engine: YouTubeAudioEngine

	beforeEach(() => {
		frameWindow = { postMessage: post }
		vi.spyOn(HTMLIFrameElement.prototype, 'contentWindow', 'get').mockReturnValue(
			frameWindow as unknown as Window,
		)
		controller = new AbortController()
		engine = new YouTubeAudioEngine('video', controller.signal, 180)
	})

	afterEach(() => {
		engine.ready().catch(() => {})
		controller.abort()
		vi.restoreAllMocks()
		vi.clearAllMocks()
	})

	const receive = (data: Record<string, unknown>) => {
		const event = new MessageEvent('message', { data })
		Object.defineProperty(event, 'source', { value: frameWindow })
		window.dispatchEvent(event)
	}
	const getCommands = () => post.mock.calls.map(([message]) => message.type)

	it('stops a video that starts on its own while the listener has paused', () => {
		receive({ type: 'ready', duration: 200 })
		receive({ type: 'state', state: 1 })

		expect(getCommands()).toContain('pause')
	})

	it('lets a video play that was asked for', async () => {
		receive({ type: 'ready', duration: 200 })
		await engine.play()
		receive({ type: 'state', state: 1 })

		expect(getCommands()).toContain('play')
		expect(getCommands()).not.toContain('pause')
	})
})
