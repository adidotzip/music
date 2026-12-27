interface NativeMediaPayload {
	title: string
	artist: string
	album?: string
	durationSeconds: number
	positionSeconds: number
	playing: boolean
	artworkData?: string
	artworkMimeType?: string
	artworkUrl?: string
	generation: number
}

export interface NativeMediaAction {
	action: 'play' | 'pause' | 'toggle' | 'next' | 'previous' | 'stop' | 'seekBy' | 'seekTo'
	seconds?: number
}

type TauriInvoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>

type TauriWindow = Window & {
	__TAURI__?: {
		core?: { invoke?: TauriInvoke }
		event?: {
			listen?: <T>(
				event: string,
				handler: (event: { payload: T }) => void,
			) => Promise<() => void>
		}
	}
}

const getTauri = () => (window as TauriWindow).__TAURI__
let artworkCacheSource: string | undefined
let artworkCacheData: { data: string; mimeType: string } | undefined
// Preserve the last valid cover for each track when later playback-position
// updates temporarily arrive without an artwork source.
const artworkByTrack = new Map<string, { data: string; mimeType: string }>()
let updateGeneration = 0

interface NativeOperation {
	command: 'native_media_update' | 'native_media_clear'
	args: Record<string, unknown>
}
let pendingNativeOperation: NativeOperation | null = null
let nativeOperationPromise: Promise<void> | null = null

const enqueueNativeOperation = (invoke: TauriInvoke, operation: NativeOperation): Promise<void> => {
	pendingNativeOperation = operation
	if (nativeOperationPromise !== null) {
		¶»§q«^