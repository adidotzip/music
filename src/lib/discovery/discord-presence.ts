type TauriWindow = Window & {
	__TAURI__?: { core?: { invoke?: <T>(command: string, args?: Record<string, unknown>) => Promise<T> } }
}

export type DiscordPresencePayload = {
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
	if (!tauri?.invoke) throw new Error('Discord Rich Presence is only available in the desktop app.')
	return tauri.invoke<T>(command, args)
}

export const isDiscordPresenceEnabled = () =>
	typeof window !== 'undefined' && window.localStorage.getItem('adi-music-discord-rpc') !== 'false'

export const updateDiscordPresence = (payload: DiscordPresencePayload) =>
	invoke<void>('discord_presence_update', { payload })

export const clearDiscordPresence = () => invoke<void>('discord_presence_clear')
