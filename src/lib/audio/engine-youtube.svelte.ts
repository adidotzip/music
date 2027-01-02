import { invokeNative } from '#lib/platform/desktop.ts'
import type { AudioEngineImpl } from './engine.ts'
import type { EqualizerSettings } from './equalizer-chain.ts'
import {
	getYouTubeMetadata,
	onYouTubeMetadata,
	usesWebKitNowPlaying,
} from './youtube-now-playing.ts'

type YouTubePlayerState = -1 | 0 | 1 | 2 | 3 | 5

interface PlayerMessage {
	type: 'ready' | 'state' | 'time' | 'error' | 'media-action' | 'equalizer-state'
	action?: unknown
	state?: YouTubePlayerState
	equalizer?: 'active' | 'unavailable'
	time?: number
	duration?: number
	code?: number
	message?: string
}

/** The script in the frame answers sooner, unless something keeps it from running. */
const EQUALIZER_TIMEOUT_MS = 8000

/**
 * WebKit does not hand the audio of Media Source Extensions, which YouTube uses, to the Web
 * Audio API: https://bugs.webkit.org/show_bug.cgi?id=266922
 */
export const canEqualizeStreams = (): boolean => !usesWebKitNowPlaying()

export class YouTubeAudioEngine implements AudioEngineImpl {
	readonly #videoId: string
	#frame: HTMLIFrameElement
	#timer: number
	#readyTimeout: number
	#currentTime = $state(0)
	#duration: number
	#buffering = $state(true)
	#ended = false
	/** The video starts on its own, even when the listener paused while it was loading. */
	#hasBeenStarted = false
	#disposed = false
	#removeMetadataListener: () => void
	#equalizer: EqualizerSettings | null = null
	#equalizerTimeout: number | undefined
	#hasEqualizerAnswer = false
	#playbackRate = 1
	#isAdvancing = false
	#timeUpdatedAt = 0
	#ready: Promise<void>
	#resolveReady!: () => void
	#rejectReady!: (error: Error) => void
	#messageHandler: (event: MessageEvent<PlayerMessage>) => void

	onEnded: (() => void) | null = null
	onError: (() => void) | null = null
	/** The equalizer is wanted, but this frame cannot apply it. */
	onEqualizerUnavailable: (() => void) | null = null

	get currentTime() {
		return this.#currentTime
	}
	get duration() {
		return this.#duration
	}
	get buffering() {
		return this.#buffering
	}
	get ended() {
		return this.#ended
	}

	constructor(videoId: string, signal: AbortSignal, fallbackDuration: number) {
		this.#videoId = videoId
		this.#duration = fallbackDuration
		this.#frame = document.createElement('iframe')
		this.#frame.title = 'YouTube audio player'
		this.#frame.setAttribute('aria-hidden', 'true')
		this.#frame.allow = 'autoplay; encrypted-media; picture-in-picture'
		this.#frame.referrerPolicy = 'strict-origin-when-cross-origin'
		Object.assign(this.#frame.style, {
			position: 'fixed',
			width: '200px',
			height: '200px',
			left: '-2px',
			top: '-2px',
			transform: 'scale(0.01)',
			transformOrigin: 'top left',
			opacity: '0',
			pointerEvents: 'none',
			border: '0',
		})
		this.#ready = new Promise<void>((resolve, reject) => {
			this.#resolveReady = resolve
			this.#rejectReady = reject
		})
		this.#messageHandler = (event) => {
			if (event.source !== this.#frame.contentWindow || this.#disposed) {
				return
			}
			const message = event.data
			if (!message || typeof message !== 'object') {
				return
			}
			if (message.type === 'media-action') {
				window.dispatchEvent(
					new CustomEvent('adi-media-action', { detail: message.action }),
				)
			} else if (message.type === 'equalizer-state') {
				this.#hasEqualizerAnswer = true
				window.clearTimeout(this.#equalizerTimeout)
				if (message.equalizer === 'unavailable' && this.#equalizer) {
					this.onEqualizerUnavailable?.()
				}
			} else if (message.type === 'ready') {
				this.#sendMetadata()
				this.#sendEqualizer()
				window.clearTimeout(this.#readyTimeout)
				this.#buffering = false
				if (message.duration && Number.isFinite(message.duration)) {
					this.#duration = message.duration
				}
				this.#resolveReady()
			} else if (message.type === 'time') {
				if (typeof message.time === 'number' && Number.isFinite(message.time)) {
					this.#currentTime = message.time
					this.#timeUpdatedAt = performance.now()
				}
				if (
					typeof message.duration === 'number' &&
					Number.isFinite(message.duration) &&
					message.duration > 0
				) {
					this.#duration = message.duration
				}
			} else if (message.type === 'state') {
				// Until the time is reported again, the last one is only right for this moment.
				this.#currentTime = this.position
				this.#timeUpdatedAt = performance.now()
				this.#isAdvancing = message.state === 1
				this.#send('time')
				this.#buffering = message.state === 3
				if (message.state === 0) {
					this.#ended = true
					this.onEnded?.()
				} else if (message.state === 1) {
					if (!this.#hasBeenStarted) {
						this.#send('pause')
					}
					this.#sendMetadata()
					this.#ended = false
					this.#awaitEqualizer()
				}
			} else if (message.type === 'error') {
				window.clearTimeout(this.#readyTimeout)
				const error = new Error(message.message || 'YouTube playback failed.')
				this.#buffering = false
				this.#rejectReady(error)
				this.onError?.()
			}
		}
		window.addEventListener('message', this.#messageHandler)
		this.#removeMetadataListener = onYouTubeMetadata(videoId, () => this.#sendMetadata())
		signal.addEventListener(
			'abort',
			() => {
				this.#rejectReady(new DOMException('Playback was cancelled.', 'AbortError'))
				this.#dispose()
			},
			{ once: true },
		)
		this.#timer = window.setInterval(() => {
			if (this.#isAdvancing) {
				this.#send('time')
			}
		}, 1000)
		this.#readyTimeout = window.setTimeout(() => {
			this.#rejectReady(
				new Error('YouTube player timed out. Check your network or content blocker.'),
			)
			this.onError?.()
		}, 25_000)
		void this.#load(videoId, signal)
	}

	async #load(videoId: string, signal: AbortSignal): Promise<void> {
		try {
			const url = await invokeNative<string>('youtube_embed_url')
			signal.throwIfAborted()
			const parsed = new URL(url)
			parsed.searchParams.set('videoId', videoId)
			// Known before the video starts, so the system never shows a card without its title.
			this.#frame.addEventListener('load', () => {
				this.#sendMetadata()
				this.#sendEqualizer()
			})
			this.#frame.src = parsed.toString()
			document.body.append(this.#frame)
		} catch (cause) {
			window.clearTimeout(this.#readyTimeout)
			const error =
				cause instanceof Error
					? cause
					: new Error('Could not start the local YouTube player.')
			this.#rejectReady(error)
			this.onError?.()
		}
	}

	async ready(): Promise<void> {
		await this.#ready
	}

	async play(): Promise<void> {
		this.#hasBeenStarted = true
		await this.#ready
		if (!this.#disposed) {
			this.#send('play')
		}
	}

	pause(): void {
		this.#send('pause')
	}
	seek(time: number): void {
		this.#currentTime = Math.max(0, time)
		this.#timeUpdatedAt = performance.now()
		this.#send('seek', { time: this.#currentTime })
	}
	setPlaybackRate(rate: number): void {
		this.#playbackRate = rate
		this.#send('rate', { rate })
	}
	setVolume(volume: number): void {
		this.#send('volume', { volume: Math.max(0, Math.min(100, volume)) })
	}

	/** The current time to the moment, which is reported only once in a while. */
	get position(): number {
		const elapsed = this.#isAdvancing ? (performance.now() - this.#timeUpdatedAt) / 1000 : 0

		return this.#currentTime + elapsed * this.#playbackRate
	}

	setEqualizer(settings: EqualizerSettings | null): void {
		this.#equalizer = settings
		if (settings && !canEqualizeStreams()) {
			this.onEqualizerUnavailable?.()

			return
		}

		this.#sendEqualizer()
		this.#awaitEqualizer()
	}

	/** The frame only answers while it plays. */
	#awaitEqualizer(): void {
		window.clearTimeout(this.#equalizerTimeout)
		if (this.#equalizer && this.#isAdvancing && !this.#hasEqualizerAnswer) {
			this.#equalizerTimeout = window.setTimeout(() => {
				if (this.#equalizer) {
					this.onEqualizerUnavailable?.()
				}
			}, EQUALIZER_TIMEOUT_MS)
		}
	}

	#sendEqualizer(): void {
		this.#frame.contentWindow?.postMessage(
			{ type: 'equalizer', equalizer: this.#equalizer },
			'*',
		)
	}

	#sendMetadata(): void {
		const metadata = getYouTubeMetadata(this.#videoId)
		if (metadata) {
			this.#frame.contentWindow?.postMessage({ type: 'metadata', metadata }, '*')
		}
	}

	#send(type: string, payload: Record<string, number> = {}): void {
		this.#frame.contentWindow?.postMessage({ type, ...payload }, '*')
	}

	dispose(): void {
		this.#dispose()
	}

	#dispose(): void {
		if (this.#disposed) {
			return
		}
		this.#disposed = true
		this.#removeMetadataListener()
		window.clearInterval(this.#timer)
		window.clearTimeout(this.#readyTimeout)
		window.clearTimeout(this.#equalizerTimeout)
		window.removeEventListener('message', this.#messageHandler)
		this.#frame.remove()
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
