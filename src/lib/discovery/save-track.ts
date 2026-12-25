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
	year?: string
	genre?: string
	duration: number
	artwork?: string
	audioData: string
	mimeType: string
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

const decodeAudio = (encoded: string, mimeType: string): Blob => {
	const binary = atob(encoded)
	const bytes = new Uint8Array(binary.length)
	for (let offset = 0; offset < binary.length; offset += 32_768) {
		const end = Math.min(offset + 32_768, binary.length)
		for (let index = offset; index < end; index++) bytes[index] = binary.charCodeAt(index)
	}
	return new Blob([bytes], { type: mimeType })
}

export const saveDiscoveryTrack = async (item: DiscoveryDownload): Promise<number> => {
	const db = await getDatabase()
	const uuid = discoveryTrackUuid(item)
	const existing = await db.getFromIndex('tracks', 'uuid', uuid)

	const loadArtwork = async (): Promise<ImageRecord | undefined> => {
		if (!item.artwork) return undefined
		try {
			const imageResponse = await fetch(item.artwork)
			if (!imageResponse.ok) return undefined
			const imageBlob = await imageResponse.blob()
			if (imageBlob.size === 0 || imageBlob.size > 12 * 1024 * 1024) return undefined
			const hash = await sha256Hex(imageBlob)
			return createImageRecord(imageBlob, hash)
		} catch {
			return undefined
		}
	}

	const artists = item.artist.split(ARTIST_SEPARATOR).map((artist) => artist.trim()).filter(Boolean)
	const imageRecord = await loadArtwork()
	const artworkUrl = item.artwork?.startsWith('https://') ? item.artwork : undefined

	if (existing) {
		const updated: UnknownTrack = {
			...existing,
			name: item.name || existing.name,
			album: item.album && item.album !== 'Single' ? item.album : existing.album,
			artists:
				artists.length > 0 && item.artist !== 'Unknown artist' ? artists : existing.artists,
			year: item.year || existing.year,
			duration: item.previewOnly ? 30 : item.duration || existing.duration,
			genre: item.genre ? [item.genre] : existing.genre,
			imageHash: imageRecord?.hash ?? existing.imageHash,
			artworkUrl: artworkUrl ?? existing.artworkUrl,
			primaryColor: imageRecord?.primaryColor ?? existing.primaryColor,
			metadataVersion: CURRENT_METADATA_VERSION,
			format: existing.format ?? { codec: item.extension.toUpperCase() },
		}
		await dbImportTrack(updated, existing.id, imageRecord)
		return existing.id
	}

	const audio = decodeAudio(item.audioData, item.mimeType)
	if (!audio.size) throw new Error('The provider returned an empty audio file.')
	if (audio.size > 300 * 1024 * 1024) throw new Error('This track is too large to store in the offline library.')

	const file = new File(
		[audio],
		`${safeFilePart(item.artist)} - ${safeFilePart(item.name)} [${safeFilePart(item.id)}].${item.extension}`,
		{ type: item.mimeType, lastModified: Date.now() },
	)

	// The audio remains useful even when artwork cannot be fetched.
	const metadata: UnknownTrack = {
		name: item.name,
		album: item.album || UNKNOWN_ITEM,
		artists: artists.length > 0 ? artists : [UNKNOWN_ITEM],
		year: item.year || UNKNOWN_ITEM,
		duration: item.previewOnly ? 30 : item.duration || 0,
		genre: item.genre ? [item.genre] : [],
		trackNo: 0,
		trackOf: 0,
		discNo: 0,
		discOf: 0,
		imageHash: imageRecord?.hash,
		artworkUrl: item.artwork?.startsWith('https://') ? item.artwork : undefined,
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
