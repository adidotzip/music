import { createNativeChannel, invokeNative } from './desktop.ts'
import type { NativeAccessError } from './native-library.ts'

/**
 * The player of the Android app, which keeps playing without the page. The counterpart is
 * `PlayerBridge.kt`.
 */
export interface NativeQueueItem {
	entryId: number
	trackId: number
	uri: string
	title: string
	artist?: string
	album?: string
	/** Only used when the file has no cover of its own. */
	artworkUrl?: string
	durationMs: number
}

export interface NativePlayerState {
	type: 'state'
	/** The last command this state takes into account. */
	revision: number
	entryId?: number | null
	trackId?: number | null
	isPlaying: boolean
	/** False while playing is wanted, but e.g. still loading. */
	isAdvancing: boolean
	isBuffering: boolean
	positionMs: number
	durationMs: number
	speed: number
	/** Set when the player went on by itself. */
	transition?: 'auto' | 'repeat'
	/** The current song was played to its end and nothing follows by itself. */
	isFinished?: boolean
}

export interface NativePlayerError {
	type: 'error'
	/** Name of the song that could not be played. */
	title?: string
	reason: NativeAccessError
}

export type NativePlayerMessage = NativePlayerState | NativePlayerError

export interface NativePlayerConnection extends NativePlayerState {
	/** False when the queue is only remembered from the last time. */
	isLoaded: boolean
	items: NativeQueueItem[]
	index: number
}

export interface NativePlaybackOptions {
	repeat: 'none' | 'one' | 'all'
	pauseAtEnd: boolean
	speed: number
	pitch: number
	/** Linear, from 0 to 1. */
	volume: number
}

export interface NativeEqualizer {
	preamp: number
	bands: { frequency: number; q: number; gain: number }[]
}

const invokePlayer = <T = void>(command: string, args?: Record<string, unknown>): Promise<T> =>
	invokeNative<T>(`plugin:adi-android|${command}`, args)

export const nativePlayer = {
	connect: (onMessage: (message: NativePlayerMessage) => void): Promise<NativePlayerConnection> =>
		invokePlayer('connect_player', { channel: createNativeChannel(onMessage) }),
	playItem: (args: {
		revision: number
		item: NativeQueueItem
		positionMs: number
		play: boolean
	}): Promise<void> => invokePlayer('play_item', args),
	/** Ignored when the item at `index` is not what plays. */
	syncQueue: (items: readonly NativeQueueItem[], index: number): Promise<void> =>
		invokePlayer('sync_queue', { items, index }),
	play: (revision: number): Promise<void> => invokePlayer('play', { revision }),
	pause: (revision: number): Promise<void> => invokePlayer('pause', { revision }),
	seek: (revision: number, positionMs: number): Promise<void> =>
		invokePlayer('seek', { revision, positionMs }),
	stop: (revision: number): Promise<void> => invokePlayer('stop', { revision }),
	setOptions: (options: NativePlaybackOptions): Promise<void> =>
		invokePlayer('set_playback_options', { ...options }),
	setEqualizer: (equalizer: NativeEqualizer | null): Promise<void> =>
		invokePlayer('set_equalizer', { ...equalizer }),
} as const

export type NativePlayer = typeof nativePlayer
