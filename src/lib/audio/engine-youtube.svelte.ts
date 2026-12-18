import { tick } from 'svelte'
import type { AudioEngineImpl, AudioEngineOptions } from './engine.ts'

interface YouTubePlayer {
	playVideo: () => void
	pauseVideo: () => void
	seekTo: (seconds: number, allowSeekAhead: boolean) => void
	getCurrentTime: () => number
	getDuration: () => number
	getPlayerState: () => number
	setPlaybackRate: (rate: number) => void
	setVolume: (volume: number) => void
	destroy: () => void
}
interface YouTubeNamespace {
	Player: new (element: HTMLElement, options: Record<string, unknown>) => YouTubePlayer
	PlayerState: { ENDED: number; PLAYING: number; PAUSED: number; BUFFERING: number }
}
declare global {
	interface Window {
		YT?: YouTubeNamespace
		onYouTubeIframeAPIReady?: () => void
	}
}

let apiPromise: Promise<YouTubeNamespace> | undefined

const loadYouTubeAPI = (): Promise<YouTubeNamespace> => {
	if (window.YT?.Player) {
		return Promise.resolve(window.YT)
	}
	if (apiPromise !== undefined) {
		return apiPromise
	}

	const request = new Promise<YouTubeNamespace>((resolve, reject) => {
		const previousReady = window.onYouTubeIframeAPIReady
		window.onYouTubeIframeAPIReady = () => {
			previousReady?.()
			if (window.YT?.Player) {
				resolve(window.YT)
			} else {
				reject(new Error('YouTube player API did not initialize.'))
			}
		}
		const existing = document.querySelector<HTMLScriptElement>(
			'script[src="https://www.youtube.com/iframe_api"]',
		)
		if (existing) {
			existing.addEventListener(
				'error',
				() => reject(new Error('Could not load YouTube player API.')),
				{ once: true },
			)
			return
		}
		const script = document.createElement('script')
		script.src = 'https://www.youtube.com/iframe_api'
		script.async = true
		script.onerror = () => reject(new Error('Could not load YouTube player API.'))
		document.head.append(script)
	})
	apiPromise = request.catch((error: unknown) => {
		apiPromise = undefined
		throw error
	})
	return apiPromise
}

export const prepareYouTubeAPI = loadYouTubeAPI

export class YouTubeEngine implements AudioEngineImpl {
	readonly #player: YouTubePlayer
	readonly #signal: AbortSignal
	readonly #fallbackDuration: number
	#ended = false
	#buffering = $state(true)
	#currentTime = $state(0)
	#timer: ReturnType<typeof setInterval>

	get currentTime(): number {
		return this.#currentTime
	}
	get duration(): number {
		return this.#player.getDuration() || this.#fallbackDuration
	}
	get buffering(): boolean {
		return this.#buffering
	}
	get ended(): boolean {
		return this.#ended
	}

	onEnded: (() => void) | null = null
	onError: (() => void) | null = null

	constructor(player: YouTubePlayer, signal: AbortSignal, duration: number) {
		this.#player = player
		this.#signal = signal
		this.#fallbackDuration = duration
		this.#timer = setInterval(() => {
			if (this.#signal.aborted) {
				return
			}
			this.#currentTime = this.#player.getCurrentTime() || 0
		}, 250)
		this.#signal.addEventListener('abort', () => this.#dispose(), { once: true })
	}

	play(): Promise<void> {
		this.#ended = false
		this.#player.playVideo()
		return Promise.resolve()
	}

	pause(): void {
		this.#player.pauseVideo()
	}

	seek(time: number): void {
		this.#currentTime = time
		this.#player.seekTo(time, true)
	}

	setPlaybackRate(rate: number): void {
		this.#player.setPlaybackRate(rate)
	}

	setVolume(volume: number, muted: boolean): void {
		this.#player.setVolume(muted ? 0 : volume)
	}

	setState(state: number, states: YouTubeNamespace['PlayerState']): void {
		this.#buffering = state === states.BUFFERING
		if (state === states.PLAYING) {
			this.#buffering = false
		}
		if (state === states.ENDED) {
			this.#ended = true
			this.onEnded?.()
		}
	}

	fail(): void {
		this.onError?.()
	}

	#dispose(): void {
		clearInterval(this.#timer)
		this.#player.destroy()
	}
}

export const createYouTubeEngine = async (options: AudioEngineOptions & { videoId: string }) => {
	await tick()
	const host = document.getElementById('youtube-player-host')
	if (!host) {
		throw new Error('The YouTube player surface is not available.')
	}
	const YT = await loadYouTubeAPI()
	options.signal.throwIfAborted()

	const { promise, resolve, reject } = Promise.withResolvers<YouTubeEngine>()
	let engine: YouTubeEngine | undefined
	let player: YouTubePlayer
	const abortHandler = () => {
		player?.destroy()
		reject(new DOMException('Playback was aborted.', 'AbortError'))
	}
	options.signal.addEventListener('abort', abortHandler, { once: true })
	player = new YT.Player(host, {
		width: 200,
		height: 200,
		videoId: options.videoId,
		playerVars: {
			autoplay: 1,
			controls: 0,
			disablekb: 1,
			playsinline: 1,
			rel: 0,
			origin: window.location.origin,
		},
		events: {
			onReady: () => {
				if (options.signal.aborted) {
					abortHandler()
					return
				}
				options.signal.removeEventListener('abort', abortHandler)
				engine = new YouTubeEngine(player, options.signal, options.duration)
				resolve(engine)
			},
			onStateChange: (event: { data: number }) => {
				if (!(engine && window.YT)) {
					return
				}
				engine.setState(event.data, window.YT.PlayerState)
			},
			onError: () => {
				if (engine) {
					engine.fail()
				} else {
					reject(new Error('YouTube could not play this video.'))
				}
			},
		},
	})
	try {
		return await promise
	} catch (error) {
		options.signal.removeEventListener('abort', abortHandler)
		player.destroy()
		throw error
	}
}
