import { getDatabase } from '#lib/db/database.ts'
import { sha256Hex } from '#lib/helpers/hash.ts'
import { createImageRecord } from '#lib/library/scan-actions/scanner/steps/create-image-record.ts'
import { dbImportTrack } from '#lib/library/scan-actions/scanner/steps/import-track.ts'
import {
	CURRENT_METADATA_VERSION,
	LEGACY_NO_NATIVE_DIRECTORY,
	UNKNOWN_ITEM,
	type ImageRecord,
	type UnknownTrack,
} from '#lib/library/types.ts'

const INVALID_FILE_CHARACTERS = /[<>:"/\\|?*\u0000-\u001f]/g
const WHITESPACE = /\s+/g
const ARTIST_SEPARATOR = /\s*[,&;]\s*/

export interface DiscoveryDownload {
	id: string
	source: 'audius' | 'apple' | 'youtube'
	name: string
	artist: string
	album?: string
	genre?: string
	duration: number
	artwork?: string
	downloadUrl: string
	extension: 'mp3' | 'm4a' | 'webm'
	previewOnly?: boolean
}

const safeFilePart = (value: string): string =>
	value
		.replace(INVALID_FILE_CHARACTERS, ' ')
		.replace(WHITESPACE, ' ')
		.trim()
		.slice(0, 72) || 'Unknown'

export const discoveryTrackUuid = (item: Pick<DiscoveryDownload, 'id' | 'source'>): string =>
	`discovery:${item.source}:${item.id}`

export const saveDiscoveryTrack = async (item: DiscoveryDownload): Promise<number> => {
	const db = await getDatabase()
	const uuid = discoveryTrackUuid(item)
	const existing = await db.getFromIndex('tracks', 'uuid', uuid)
	if (existing) {
		return existing.id
	}

	const response = await fetch(item.downloadUrl)
	if (!response.ok) {
		throw new Error(`The audio download failed (${response.status}).`)
	}

	const audio = await response.blob()
	if (!audio.size) {
		throw new Error('The provider returned an empty audio file.')
	}
	if (audio.size > 300 * 1024 * 1024) {
		throw new Error('This track is too large to store in the offline library.')
	}

	const mimeType = item.extension === 'mp3' ? 'audio/mpeg' : item.extension === 'webm' ? 'audio/webm' : 'audio/mp4'
	const file = new File(
		[audio],
		`${safeFilePart(item.artist)} - ${safeFilePart(item.name)} [${safeFilePart(item.id)}].${item.extension}`,
		{ type: mimeType, lastModified: Date.now() },
	)

	let imageRecord: ImageRecord | undefined
	if (item.artwork) {
		try {
			const imageResponse = await fetch(item.artwork)
			if (imageResponse.ok) {
				const imageBlob = await imageResponse.blob()
				if (imageBlob.size > 0 && imageBlob.size <= 12 * 1024 * 1024) {
					const hash = await sha256Hex(imageBlob)
					imageRecord = await createImageRecord(imageBlob, hash)
				}
			}
		} catch {
			// The audio remains useful offline even when a cover cannot be fetched.
		}
	}

	const artists = item.artist
		.split(ARTIST_SEPARATOR)
		.map((artist) => artist.trim())
		.filter(Boolean)

	const metadata: UnknownTrack = {
		name: item.name,
		album: item.album || UNKNOWN_ITEM,
		artists: artists.length > 0 ? artists : [UNKNOWN_ITEM],
		year: UNKNOWN_ITEM,
		duration: item.previewOnly ? 30 : item.duration || 0,
		genre: item.genre ? [item.genre] : [],
		trackNo: 0,
		trackOf: 0,
		discNo: 0,
		discOf: 0,
		imageHash: imageRecord?.hash,
		primaryColor: imageRecord?.primaryColor,
		metadataVersion: CURRENT_METADATA_VERSION,
		format: { codec: item.extension.toUpperCase() },
		uuid,
		file,
		scannedAt: Date.now(),
		fileName: file.name,
		directory: LEGACY_NO_NATIVE_DIRECTORY,
	}

	return dbImportTrack(metadata, undefined, imageRecord)
}
