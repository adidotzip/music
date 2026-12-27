type TauriWindow = Window & {
	__TAURI__?: {
		core?: { invoke?: <T>(command: string, args?: Record<string, unknown>) => Promise<T> }
	}
}

export interface DiscordPresencePayload {
	title: string
	artist: string
	album?: string
	artworkUrl?: string
	durationSeconds: number
	positionSeconds: number
	playing: boolean
}

const invoke = <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
	const tauri = (window as TauriWindow).__TAURI__?.core
	if (!tauri?.invoke) {
		throw new Error('Discord Rich Presence is only available in the desktop app.')
	}
	return tauri.invoke<T>(command, args)
}

export const isDiscordPresenceEnabled = () =>
	typeof window !== 'undefined' &&
	window.localStorage.getItem('adi-music-discord-rpc') !== 'false'

// Tauri commands can finish out of order when artwork resolution and playback
// state changes overlap. Coalesce position ticks and serialize IPC updates so an
// older track can never overwrite the newest Rich Presence state.
let pendingPayload: DiscordPresencePayload | null = null
let clearPending = false
let flushPromise: Promise<void> | null = null

const flushPresenceQueue = (): Promise<void> => {
	if (flushPromise !== null) {
		return flushPromise
	}

	flushPromise = (async () => {
		let lastError: unknown
		while (clearPending || pendingPayload !== null) {
			if (clearPending) {
				clearPending = false
				try {
					await invoke<void>('discord_presence_clear')
				} catch (error) {
					lastError = error
				}
				continue
¶»§q«^