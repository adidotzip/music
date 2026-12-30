import { invokeDesktop } from '#lib/platform/desktop.ts'
import { type AudioDownload, decodeAudioDownload } from './audio-download.ts'

export interface InnerTubeSong {
	videoId: string
	title: string
	artist: string
	artists?: string[]
	album: string
	/** Formatted as `m:ss`, empty when unknown. */
	duration: string
	thumbnail: string
	browseId?: string
	year?: string
	releaseDate?: string
	genre?: string
	itunesTrackId?: number
	isExplicit: boolean
	/** Listed by the source, but not playable at the moment. */
	isUnavailable?: boolean
}

export interface InnerTubeSearchEntity {
	id: string
	title: string
	subtitle: string
	thumbnail: string
}

export type InnerTubeEntitySearchKind = 'artists' | 'albums' | 'playlists'

export interface ResolvedInnerTubeSong extends InnerTubeSong {
	/** False when a source could not be asked, so that gaps may be filled later. */
	isFinal: boolean
}

export interface InnerTubeTrackPage {
	tracks: InnerTubeSong[]
	/** Rows that name no playable video, e.g. deleted and private ones. */
	skipped: number
	/** Requests the next page. Missing on the last one. */
	continuation?: string | null
}

export interface InnerTubePlaylist extends InnerTubeTrackPage {
	playlistId: string
	title: string
	description: string
	thumbnail: string
	/** Size of the whole playlist as stated by its header. */
	trackCount?: number | null
}

export type InnerTubeReleaseKind = 'album' | 'single' | 'ep'

export interface InnerTubeRelease {
	id: string
	title: string
	kind: InnerTubeReleaseKind
	year?: string | null
	thumbnail: string
}

export interface InnerTubeBrowseTarget {
	browseId: string
	params?: string | null
}

export interface InnerTubeReleaseShelf {
	items: InnerTubeRelease[]
	/** Leads to the full list when the shelf shows only a part of it. */
	more?: InnerTubeBrowseTarget | null
}

export interface InnerTubeArtist {
	id: string
	name: string
	description: string
	banner: string
	thumbnail: string
	/** Formatted by the source, e.g. `12.3M`. */
	subscribers?: string | null
	monthlyListeners?: string | null
	isVerified: boolean
	songs: InnerTubeSong[]
	songsPlaylistId?: string | null
	albums: InnerTubeReleaseShelf
	singles: InnerTubeReleaseShelf
	related: InnerTubeSearchEntity[]
}

export interface InnerTubeAlbum {
	id: string
	title: string
	kind: InnerTubeReleaseKind
	artists: { name: string; id?: string | null }[]
	year?: string | null
	description: string
	thumbnail: string
	tracks: InnerTubeSong[]
}

export interface InnerTubeTranscript {
	videoId: string
	cues: { startOffsetMs: number; text: string }[]
}

export interface YtdlpStatus {
	available: boolean
	version?: string | null
	ffmpegAvailable: boolean
	ffmpegVersion?: string | null
}

export type YtdlpAudioFormat = 'm4a' | 'mp3' | 'opus'

export interface YtdlpDownloadOptions {
	videoId: string
	title: string
	artist: string
	album?: string
	year?: string
	genre?: string
	/** Verified album-art URL; the native side rejects YouTube video thumbnails. */
	artworkUrl?: string
	format?: YtdlpAudioFormat
	saveToMusicDir?: boolean
}

export const searchInnerTube = (query: string): Promise<InnerTubeSong[]> =>
	invokeDesktop('innertube_search', { query })

export const searchInnerTubeEntities = (
	query: string,
	kind: InnerTubeEntitySearchKind,
): Promise<InnerTubeSearchEntity[]> => invokeDesktop('innertube_search_entities', { query, kind })

export const getInnerTubePlaylist = (playlistId: string): Promise<InnerTubePlaylist> =>
	invokeDesktop('innertube_playlist', { playlistId })

export const getInnerTubePlaylistPage = (continuation: string): Promise<InnerTubeTrackPage> =>
	invokeDesktop('innertube_playlist_page', { continuation })

/** Finds the artist with exactly this name. */
export const findInnerTubeArtist = (artistName: string): Promise<InnerTubeSearchEntity | null> =>
	invokeDesktop('innertube_find_artist', { artistName })

export const getInnerTubeArtist = (artistId: string): Promise<InnerTubeArtist> =>
	invokeDesktop('innertube_artist', { artistId })

export const getInnerTubeArtistReleases = ({
	browseId,
	params,
}: InnerTubeBrowseTarget): Promise<InnerTubeRelease[]> =>
	invokeDesktop('innertube_artist_releases', { browseId, params })

export const getInnerTubeAlbum = (albumId: string): Promise<InnerTubeAlbum> =>
	invokeDesktop('innertube_album', { albumId })

export const getInnerTubeRelatedSongs = (videoId: string): Promise<InnerTubeSong[]> =>
	invokeDesktop('innertube_related_songs', { videoId })

export const getInnerTubeLyrics = (videoId: string): Promise<InnerTubeTranscript> =>
	invokeDesktop('innertube_lyrics', { videoId })

export const resolveInnerTubeMetadata = (
	videoId: string,
	titleHint: string,
	artistHint: string,
): Promise<ResolvedInnerTubeSong> =>
	invokeDesktop('innertube_resolve_metadata', { videoId, titleHint, artistHint })

export const getYtdlpStatus = (): Promise<YtdlpStatus> => invokeDesktop('ytdlp_status')

export const downloadWithYtdlp = async (options: YtdlpDownloadOptions): Promise<AudioDownload> =>
	decodeAudioDownload(await invokeDesktop<ArrayBuffer>('ytdlp_download', { options }))

/** The audio of a song for playing it now. Nothing is saved to the Music folder. */
export const fetchInnerTubeAudio = async (videoId: string): Promise<AudioDownload> =>
	decodeAudioDownload(await invokeDesktop<ArrayBuffer>('stream_track_bytes', { videoId }))

export const downloadInnerTubeTrack = async (song: {
	videoId: string
	title: string
	artist: string
	album?: string
	year?: string
	genre?: string
	artwork: string
}): Promise<AudioDownload> =>
	decodeAudioDownload(
		await invokeDesktop<ArrayBuffer>('download_track_bytes', {
			videoId: song.videoId,
			metadata: {
				title: song.title,
				artist: song.artist,
				album: song.album,
				year: song.year,
				genre: song.genre,
				artworkUrl: song.artwork || undefined,
			},
		}),
	)
