import type { AudioEngineImpl } from './engine.ts'

type YouTubePlayerState = -1 | 0 | 1 | 2 | 3 | 5

interface YouTubePlayer {
	playVideo(): void
	pauseVideo(): void
	seekTo(seconds: number, allowSeekAhead: boolean): void
	setVolume(volume: number): void
	setPlaybackRate(rate: number): void
	getCurrentTime(): number
	getDuration(): number
	getPlayerState(): YouTubePlayerState
	destroy(): void
}

interface YouTubeApi {
	Player: new (
		element: HTMLElement,
		options: {
			width?: number
			height?: number
			videoId: string
			playerVars?: Record<string, string | number>
			events: {
				onReady: (event: { target: YouTubePlayer }) => void
				onStateChange: (event: { data: YouTubePlayerState }) => void
				onError: (event: { data: number }) => void
			}
		},
	) => YouTubePlayer
}

declare global {
	interface Window {
		YT?: YouTubeApi
		onYouTubeIframeAPIReady?: () => void
	}
}

let apiPromise: Promise<YouTubeApi> | null = null

const loadYouTubeApi = (): Promise<YouTubeApi> => {
	if (typeof window === 'undefined') return Promise.reject(new Error('YouTube playback is only available in the browser.'))
	if (window.YT?.Player) return Promise.resolve(window.YT)
	if (apiPromise) return apiPromise

	apiPromise = new Promise<YouTubeApi>((resolve, reject) => {
		const previousCallback = window.onYouTubeIframeAPIReady
		window.onYouTubeIframeAPIReady = () => {
			previousCallback?.()
			if (window.YT?.Player) resolve(window.YT)
			else reject(new Error('YouTube player API did not initialize.'))
		}
		const existing = document.querySelector<HTMLScriptElement>('script[src="https://www.youtube.com/iframe_api"]')
		if (!existing) {
			const script = document.createElement('script')
			script.src = 'https://www.youtube.com/iframe_api'
			script.async = true
			script.onerror = () => {
				apiPromise = null
				reject(new Error('Could not load the YouTube player.'))
			}
			document.head.append(script)
		}
	})
	return apiPromise
}

export class YouTubeAudioEngine implements AudioEngineImpl {
	#player: YouTubePlayer | null = null
	#host: HTMLDivElement
	#timer: number
	#currentTime = $state(0)
	#duration: number
	#buffering = $state(true)
	#ended = false
	#disposed = false
	#ready: Promise<void>

	onEnded: (() => void) | null = null
	onError: (() => void) | null = null

	get currentTime() { return this.#currentTime }
	get duration() {
		const duration = this.#player?.getDuration()
		return duration && Number.isFinite(duration) && duration > 0 ? duration : this.#duration
	}
	get buffering() { return this.#buffering }
	get ended() { return this.#ended }

	constructor(videoId: string, signal: AbortSignal, fallbackDuration: number) {
		this.#duration = fallbackDuration
		this.#host = document.createElement('div')
		this.#host.setAttribute('aria-hidden', 'true')
		Object.assign(this.#host.style, {
			position: 'fixed',
			left: '-10000px',
			top: '0',
			width: '200px',
			height: '200px',
			pointerEvents: 'none',
		})
		document.body.append(this.#host)
		this.#ready = this.#createPlayer(videoId, signal)
		this.#timer = window.setInterval(() => this.#sync(), 500)
		signal.addEventListener('abort', () => this.#dispose(), { once: true })
	}

	async #createPlayer(videoId: string, signal: AbortSignal): Promise<void> {
		const api = await loadYouTubeApi()
		signal.throwIfAborted()
		await new Promise<void>((resolve, reject) => {
			const timeout = window.setTimeout(() => reject(new Error('YouTube player connection timed out. Check your network or content blocker.')), 20000)
			const abort = () => { window.clearTimeout(timeout); reject(new DOMException('Playback was cancelled.', 'AbortError')) }
			signal.addEventListener('abort', abort, { once: true })
			const ready = () => {
				signal.removeEventListener('abort', abort)
				window.clearTimeout(timeout)
				this.#buffering = false
				resolve()
			}
			const iframe = document.createElement('iframe')
			iframe.referrerPolicy = 'strict-origin-when-cross-origin'
			iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'
			iframe.title = 'YouTube audio player'
			iframe.width = '200'
			iframe.height = '200'
			this.#host.append(iframe)
			this.#player = new api.Player(iframe, {
				videoId,
				width: 200,
				height: 200,
				playerVars: {
					autoplay: 0,
					controls: 0,
					disablekb: 1,
					playsinline: 1,
					enablejsapi: 1,
					origin: window.location.origin,
					rel: 0,
				},
				events: {
					onReady: () => {
						const iframe = this.#host.querySelector('iframe')
						if (iframe) {
							iframe.referrerPolicy = 'strict-origin-when-cross-origin'
							iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'
						}
						ready()
					},
					onStateChange: ({ data }) => {
						this.#buffering = data === 3
						if (data === 0) {
							this.#ended = true
							this.onEnded?.()
						}
						if (data === 1) this.#ended = false
					},
					onError: ({ data }) => {
						signal.removeEventListener('abort', abort)
						window.clearTimeout(timeout)
						this.#buffering = false
						this.onError?.()
						this.#dispose()
						const reasons: Record<number, string> = {
							2: 'YouTube rejected the video ID.',
							5: 'This video cannot be played in the embedded player.',
							100: 'This YouTube video is unavailable or private.',
							101: 'The video owner does not allow embedded playback.',
							150: 'The video owner does not allow embedded playback.',
							153: 'YouTube could not verify the player request. Check browser privacy or network settings.',
						}
						reject(new Error(reasons[data] || `YouTube player error (${data}).`))
					},
				},
			})
		})
	}

	async ready(): Promise<void> { await this.#ready }

	async play(): Promise<void> {
		await this.#ready
		if (this.#disposed) return
		this.#player?.playVideo()
	}

	pause(): void {
		this.#player?.pauseVideo()
	}

	seek(time: number): void {
		this.#currentTime = Math.max(0, time)
		this.#player?.seekTo(this.#currentTime, true)
	}

	setPlaybackRate(rate: number): void {
		this.#player?.setPlaybackRate(rate)
	}

	setVolume(volume: number): void {
		this.#player?.setVolume(Math.max(0, Math.min(100, volume)))
	}

	#sync(): void {
		if (!this.#player || this.#disposed) return
		const time = this.#player.getCurrentTime()
		if (Number.isFinite(time)) this.#currentTime = time
		const duration = this.#player.getDuration()
		if (Number.isFinite(duration) && duration > 0) this.#duration = duration
	}

	dispose(): void { this.#dispose() }

	#dispose(): void {
		if (this.#disposed) return
		this.#disposed = true
		window.clearInterval(this.#timer)
		this.#player?.destroy()
		this.#player = null
		this.#host.remove()
	}
}

export const createYouTubeAudioEngine = async (
	videoId: string,
	signal: AbortSignal,
	duration: number,
): Promise<YouTubeAudioEngine> => {
	const engine = new YouTubeAudioEngine(videoId, signal, duration)
	try {
		await engine.ready()
		return engine
	} catch (error) {
		engine.dispose()
		throw error
	}
}
