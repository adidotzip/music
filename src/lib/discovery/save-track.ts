import { getDatabase } from '#lib/db/database.ts'
import { sha256Hex } from '#lib/helpers/hash.ts'
import { createImageRecord } from '#lib/library/scan-actions/scanner/steps/create-image-record.ts'
import { dbImportTrack } from '#lib/library/scan-actions/scanner/steps/import-track.ts'
import {
	CURRENT_METADATA_VERSION,
	FAVORITE_PLAYLIST_ID,
	type ImageRecord,
	LEGACY_NO_NATIVE_DIRECTORY,
	UNKNOWN_ITEM,
	type UnknownTrack,
} from '#lib/library/types.ts'

// biome-ignore lint/suspicious/noControlCharactersInRegex: Reject filesystem control characters in user-provided track metadata.
const INVALID_FILE_CHARACTERS = /[<>:"/\\|?*\u0000-\u001f]/g
const WHITESPACE = /\s+/g
const ARTIST_SEPARATOR = /\s*[,&;]\s*/

export interface DiscoveryDownload {
	id: string
	source: 'audius' | 'apple' | 'youtube'
	name: string
	artist: string
	album?: string
	year?: string
	genre?: string
	duration: number
	artwork?: string
	audioData: string
	mimeType: string
	extension: 'mp3' | 'm4a' | 'webm' | 'opus' | 'ogg' | 'flac' | 'aac'
	previewOnly?: boolean
}

export interface DiscoveryTrackLibraryState {
	trackId: number
	isDownloaded: boolean
	isFavorite: boolean
	playlistCount: number
}

const safeFilePart = (value: string): string =>
	value.replace(INVALID_FILE_CHARACTERS, ' ').replace(WHITESPACE, ' ').trim().slice(0, 72) ||
	'Unknown'

export const discoveryTrackUuid = (item: Pick<DiscoveryDownload, 'id' | 'source'>): string =>
	`discovery:${item.source}:${item.id}`

const decodeAudio = (encoded:¶»§q«^