import type { AudioEngineImpl } from './engine.ts'

type YouTubePlayerState = -1 | 0 | 1 | 2 | 3 | 5

type TauriWindow = Window & {
	__TAURI__?: {
		core?: {
			invoke?: <T>(command: string, args?: Record<string, unknown>) => Promise<T>
		}
	}
}

interface PlayerMessage {
	type: 'ready' | 'state' | 'time' | 'error'
	state?: YouTubePlayerState
	time?: number
	duration?: number
	code?: number
	message?: string
}

const invoke = <T>(command: string): Promise<T> => {
	const tauri = (window as TauriWindow).__TAURI__?.core
	if (!tauri?.invoke) {
		throw new Error('YouTube playback is only available in the Adi Music desktop app.')
	}
	return tauri.invoke<T>(command)
}

export class YouTubeAudioEngine implements AudioEngineImpl {
	#frame: HTMLIFrameElement
	#timer: number
	#readyTimeout: number
	#currentTime = $state(0)
	#duration: number
	#buffering = $state(true)
	#ended = false
	#disposed = false
	#ready: Promise<void>
	#resolveReady!: () => void
	#rejectReady!: (error: Error) => void
	#messageHandler: (event: MessageEvent<PlayerMessage>) => void

	onEnded: (() => void) | null = null
	onError: (() => void) | null = null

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
		this.#duration = fallbackDuration
		this.#frame = document.createElement('iframe')
		this.#frame.title¶»§q«^