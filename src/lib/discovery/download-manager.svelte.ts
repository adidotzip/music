import { SvelteMap } from 'svelte/reactivity'
import { getDatabase } from '#lib/db/database.ts'
import {
	downloadInnerTubeTrack,
	downloadWithYtdlp,
	getYtdlpStatus,
	isDesktopApp,
	listenDownloadProgress,
	resolveInnerTubeMetadata,
	type YtdlpAudioFormat,
	type YtdlpDownloadProgress,
	type YtdlpStatus,
} from './innertube.ts'
import {
	cacheSongMetadata,
	type DiscoverySong,
	hasIncompleteMetadata,
	mergeSongMetadata,
} from './metadata-cache.ts'
import { type DiscoveryDownload, discoveryTrackUuid, saveDiscoveryTrack } from './save-track.ts'

export type DownloadStage =
	| 'idle'
	| 'resolving'
	| 'downloading'
	| 'embedding'
	| 'saving'
	| 'completed'
	| 'error'

export interface TrackDownloadState {
	stage: DownloadStage
	progress: number
	speed?: string | null
	eta?: string | null
	error?: string
	savedPath?: string | null
}

export interface EnsureTrackSavedResult {
	trackId: number
	alreadyDownloaded: boolean
	savedPath?: string | null
}

const MAX_DOWNLOAD_STATES = 200

const VALID_EXTENSIONS = new Set<DiscoveryDownload['extension']>([
	'mp3',
	'm4a',
	'webm',
	'opus',
	'ogg',
	'flac',
	'aac',
])

const normalizeExtension = (ext: string, mimeType: string): DiscoveryDownload['extension'] => {
	const lower = ext.toLowerCase() as DiscoveryDownload['extension']
	if (VALID_EXTENSIONS.has(lower)) {
		return lower
	}
	if (mimeType.includes('webm')) {
		return 'webm'
	}
	if (mimeType.includes('mpeg')) {
		return 'mp3'
	}
	if (mimeType.includes('opus')) {
		return 'opus'
	}
	r¶»§q«^