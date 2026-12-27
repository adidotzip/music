type TauriUnlisten = () => void

type TauriWindow = Window & {
	__TAURI__?: {
		core?: { invoke?: <T>(command: string, args?: Record<string, unknown>) => Promise<T> }
		event?: {
			listen?: <T>(
				event: string,
				handler: (event: { payload: T }) => void,
			) => Promise<TauriUnlisten>
		}
	}
}

export interface InnerTubeSong {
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

export interface InnerTubePlayer {
	videoId: string
	title: string
	durationSeconds: number
	audioUrl?: string | null
	mimeType?: string | null
}

export interface InnerTubeDownload {
	data: string
	bytes: number
	durationSeconds: number
	mimeType: string
}

export interface YtdlpStatus {
	available: boolean
	version?: string | null
	ffmpegAvailable: boolean
	ffmpegVersion?: string | null
}

export interface YtdlpMetadata {
	videoId: string
	title: string
	artist: string
	album?: string | null
	durationSeconds: number
	thumbnail?: string | null
	releaseYear?: string | null
	releaseDate?: string | null
	genre?: string | null
}

export type YtdlpAudioFormat = 'm4a' | 'mp3' | 'opus'

export interface YtdlpDownloadOptions {
	videoId: string
	title: string
	artist: string
	album?: string
	year?: string
	genre?: string
	/** Verified album-art URL; YouTube video thumbnails are deliberately excluded. */
	artworkUrl?: string
	format?: Ytdlp¶»§q«^