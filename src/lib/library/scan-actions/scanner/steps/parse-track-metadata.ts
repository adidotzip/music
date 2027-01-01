import { parseBuffer } from 'music-metadata'
import { CURRENT_METADATA_VERSION, type ParsedTrackData, UNKNOWN_ITEM } from '#lib/db/entities.ts'
import { type NativeFile, readNativeTags } from '#lib/platform/native-file.ts'

// This limit is a bit arbitrary.
const FILE_SIZE_LIMIT_300MB = 300 * 1024 * 1024

const artistSeparatorRegex = /,|&/

interface TrackTags {
	title?: string | null
	album?: string | null
	artists?: readonly string[]
	genre?: string[]
	year?: string | null
	trackNo?: number | null
	trackOf?: number | null
	discNo?: number | null
	discOf?: number | null
	language?: string | null
	isrc?: string | null
	duration?: number
	codec?: string
}

const createTrackData = (tags: TrackTags, fileName: string): ParsedTrackData => {
	const artists =
		tags.artists
			?.flatMap((artist) => artist.split(artistSeparatorRegex))
			.map((artist) => artist.trim()) ?? []

	return {
		name: tags.title || fileName,
		album: tags.album ?? UNKNOWN_ITEM,
		artists: artists.length > 0 ? artists : [UNKNOWN_ITEM],
		genre: tags.genre ?? [],
		trackNo: tags.trackNo ?? 0,
		trackOf: tags.trackOf ?? 0,
		discNo: tags.discNo ?? 0,
		discOf: tags.discOf ?? 0,
		year: tags.year ?? UNKNOWN_ITEM,
		duration: tags.duration ?? 0,
		language: tags.language?.trim(),
		...(tags.isrc?.trim() ? { isrc: tags.isrc.trim() } : {}),
		metadataVersion: CURRENT_METADATA_VERSION,
		format: {
			codec: tags.codec ?? '',
		},
	}
}

interface ParsedTrack {
	data: ParsedTrackData
	imageBlob?: Blob
}

/** Native code reads the tags only, so a scan does not load whole songs. */
const parseNativeFile = async (file: NativeFile): Promise<ParsedTrack> => {
	const { tags, picture } = await readNativeTags(file)

	return { data: createTrackData(tags, file.name), imageBlob: picture }
}

/** @public */
export const parseTrackMetadata = async (file: File | NativeFile): Promise<ParsedTrack | null> => {
	if (!(file instanceof File)) {
		return parseNativeFile(file)
	}

	// Ignore files bigger than limit because of
	// potential performance issues.
	if (file.size > FILE_SIZE_LIMIT_300MB) {
		return null
	}

	// Loading whole file into memory all at once is faster than streaming it,
	// especially on Android where many small FS reads can be very slow.
	const arrayBuffer = await file.arrayBuffer()
	const buffer = new Uint8Array(arrayBuffer)

	const tags = await parseBuffer(
		buffer,
		{
			mimeType: file.type,
			size: file.size,
		},
		{
			duration: true,
			mkvUseIndex: true,
			skipPostHeaders: true,
		},
	)

	const { common } = tags

	let imageBlob: Blob | undefined
	const picture = common.picture?.[0]
	if (picture) {
		const imageData = new Uint8ClampedArray(picture.data)
		imageBlob = new Blob([imageData], { type: picture.format })
	}

	const data = createTrackData(
		{
			title: common.title,
			album: common.album,
			artists: common.artists,
			genre: common.genre,
			year: common.year?.toString(),
			trackNo: common.track.no,
			trackOf: common.track.of,
			discNo: common.disk.no,
			discOf: common.disk.of,
			language: common.language,
			isrc: common.isrc?.[0],
			duration: tags.format.duration,
			codec: tags.format.codec,
		},
		file.name,
	)

	return { data, imageBlob }
}
