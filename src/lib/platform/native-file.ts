import { decodeFrame } from './frame.ts'

/**
 * A file the Android app may read. It is only an address, the audio stays where it is and is
 * read by native code.
 */
export interface NativeFile {
	kind: 'native-file'
	uri: string
	name: string
	size: number
	lastModified: number
}

/** A folder the listener gave the Android app lasting access to. */
export interface NativeDirectory {
	kind: 'native-directory'
	uri: string
	name: string
}

/** The counterpart is `TrackTags` in `src-tauri/src/track_tags.rs`. */
export interface NativeTrackTags {
	title?: string | null
	album?: string | null
	artists: string[]
	genre: string[]
	year?: string | null
	trackNo?: number | null
	trackOf?: number | null
	discNo?: number | null
	discOf?: number | null
	language?: string | null
	isrc?: string | null
	duration: number
	codec: string
	pictureType?: string | null
}

const TAGS_URL = 'http://library.localhost/tags'

const hasKind = (value: unknown, kind: string): boolean =>
	typeof value === 'object' && value !== null && 'kind' in value && value.kind === kind

export const isNativeFile = (file: unknown): file is NativeFile => hasKind(file, 'native-file')

export const isNativeDirectory = (directory: unknown): directory is NativeDirectory =>
	hasKind(directory, 'native-directory')

/** Reads the tags and the embedded cover. Unlike commands this also works in web workers. */
export const readNativeTags = async (
	file: NativeFile,
): Promise<{ tags: NativeTrackTags; picture: Blob | undefined }> => {
	const response = await fetch(`${TAGS_URL}?${encodeURIComponent(file.uri)}`)
	if (!response.ok) {
		throw new Error(`Could not read ${file.name}: ${await response.text()}`)
	}

	const frame = decodeFrame<NativeTrackTags>(await response.arrayBuffer())
	if (!frame) {
		throw new Error(`Could not read ${file.name}: the answer was cut off`)
	}

	const { header: tags, body } = frame

	return {
		tags,
		picture: body.length > 0 ? new Blob([body], { type: tags.pictureType ?? '' }) : undefined,
	}
}

const TREE_ID = /\/tree\/([^/]+)/
const DOCUMENT_ID = /\/document\/([^/]+)/

/** Identifies a document within its provider, whichever folder it was reached through. */
const getDocument = (
	uri: string,
	pattern: RegExp,
): { authority: string; id: string } | undefined => {
	const id = pattern.exec(uri)?.[1]

	return id === undefined
		? undefined
		: { authority: new URL(uri).host, id: decodeURIComponent(id) }
}

/** The same file has another address after the folder above its own folder was added. */
export const isSameNativeFile = (a: NativeFile, b: NativeFile): boolean => {
	if (a.uri === b.uri) {
		return true
	}

	const first = getDocument(a.uri, DOCUMENT_ID)
	const second = getDocument(b.uri, DOCUMENT_ID)

	return first !== undefined && first.authority === second?.authority && first.id === second.id
}

/**
 * How `other` relates to `directory`. Only the storage of the device has ids that reveal this,
 * folders of other providers are the same or unrelated.
 */
export const getNativeDirectoryRelation = (
	directory: NativeDirectory,
	other: NativeDirectory,
): 'existing' | 'child' | 'parent' | undefined => {
	const existing = getDocument(directory.uri, TREE_ID)
	const added = getDocument(other.uri, TREE_ID)
	if (!(existing && added) || existing.authority !== added.authority) {
		return undefined
	}

	if (existing.id === added.id) {
		return 'existing'
	}

	if (existing.authority !== 'com.android.externalstorage.documents') {
		return undefined
	}

	// `primary:` is the whole storage and `primary:Music/Rock` a folder in it.
	const isWithin = (id: string, parent: string): boolean =>
		id.startsWith(parent.endsWith(':') ? parent : `${parent}/`)

	if (isWithin(added.id, existing.id)) {
		return 'child'
	}

	return isWithin(existing.id, added.id) ? 'parent' : undefined
}
