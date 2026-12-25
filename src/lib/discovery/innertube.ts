type TauriWindow = Window & {
	__TAURI__?: { core?: { invoke?: <T>(command: string, args?: Record<string, unknown>) => Promise<T> } }
}

export type InnerTubeSong = {
	videoId: string
	title: string
	artist: string
	album: string
	duration: string
	thumbnail: string
	browseId?: string
	year?: string
	releaseDate?: string
	genre?: string
	itunesTrackId?: number
	isExplicit: boolean
}

export type InnerTubePlayer = {
	videoId: string
	title: string
	durationSeconds: number
	audioUrl?: string | null
	mimeType?: string | null
}

export type InnerTubeDownload = {
	data: string
	bytes: number
	durationSeconds: number
	mimeType: string
}

const invoke = <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
	const tauri = (window as TauriWindow).__TAURI__?.core
	if (!tauri?.invoke) throw new Error('Discovery is available in the Adi Music desktop app.')
	return tauri.invoke<T>(command, args)
}

export const isDesktopApp = (): boolean =>
	typeof window !== 'undefined' && Boolean((window as TauriWindow).__TAURI__?.core?.invoke)

export const searchInnerTube = (query: string) =>
	invoke<InnerTubeSong[]>('innertube_search', { query })

export const getInnerTubePlayer = (videoId: string) =>
	invoke<InnerTubePlayer>('innertube_player', { videoId })

export const browseInnerTube = (browseId: string) =>
	invoke<Record<string, unknown>>('innertube_browse', { browseId })

export const getInnerTubeNext = (videoId: string) =>
	invoke<Record<string, unknown>>('innertube_next', { videoId })

export const getInnerTubeQueue = (videoId: string) =>
	invoke<Record<string, unknown>>('innertube_get_queue', { videoId })

export const getInnerTubeLyrics = (videoId: string) =>
	invoke<Record<string, unknown>>('innertube_lyrics', { videoId })

export const downloadInnerTubeTrack = (videoId: string) =>
	invoke<InnerTubeDownload>('download_track_bytes', { videoId })

 
export type InnerTubeFileDownload = {
	path: string
	bytes: number
}

export const downloadInnerTubeFile = (videoId: string, title: string, artist: string) =>
	invoke<InnerTubeFileDownload>('download_track', { videoId, title, artist })
