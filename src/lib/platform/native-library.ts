import { invokeNative } from './desktop.ts'
import { isNativeFile, type NativeDirectory, type NativeFile } from './native-file.ts'

/** @public */
export type NativeAccessError = 'permission-denied' | 'not-found' | 'error'

type FileDescription = Omit<NativeFile, 'kind'>

const toFile = (description: FileDescription): NativeFile => ({
	...description,
	kind: 'native-file',
})

/** Asks for a folder. Nothing is returned when the listener closes the picker. */
export const pickNativeDirectory = async (
	initialUri?: string,
): Promise<NativeDirectory | undefined> => {
	const directory = await invokeNative<{ uri: string; name: string } | null>(
		'plugin:adi-android|pick_directory',
		{ initialUri },
	)

	return directory ? { ...directory, kind: 'native-directory' } : undefined
}

export interface PickedNativeFiles {
	files: NativeFile[]
	/** How many were left out, because Android limits the number of permissions of an app. */
	skipped: number
}

export const pickNativeFiles = async (): Promise<PickedNativeFiles> => {
	const picked = await invokeNative<{ files: FileDescription[]; skipped: number } | null>(
		'plugin:adi-android|pick_files',
	)

	return { files: picked?.files.map(toFile) ?? [], skipped: picked?.skipped ?? 0 }
}

/** All files in a folder and the folders within. Rejects when any of them cannot be read. */
export const listNativeAudioFiles = async (
	directory: NativeDirectory,
	extensions: readonly string[],
): Promise<NativeFile[]> => {
	const { files } = await invokeNative<{ files: FileDescription[] }>(
		'plugin:adi-android|list_audio_files',
		{ uri: directory.uri, extensions },
	)

	return files.map(toFile)
}

/** Gives permissions back, of which an app can only hold a limited number. */
export const releaseNativeAccess = (uris: readonly string[]): Promise<void> =>
	uris.length === 0
		? Promise.resolve()
		: invokeNative('plugin:adi-android|release_access', { uris })

export const getNativeAccessError = (error: unknown): NativeAccessError => {
	const code =
		typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined

	return code === 'permission-denied' || code === 'not-found' ? code : 'error'
}

export interface NativeDownload {
	uri: string
	size: number
	lastModified: number
	extension: string
}

/** Saves the audio of a song in the storage of the Android app. The page never holds it. */
export const downloadNativeSong = (videoId: string): Promise<NativeDownload> =>
	invokeNative('plugin:adi-android|download_song', { videoId })

/** Downloads have no other owner than the library. Files of the listener are left alone. */
export const deleteNativeDownloads = async (files: readonly unknown[]): Promise<void> => {
	const uris = files
		.filter(isNativeFile)
		.flatMap(({ uri }) => (uri.startsWith('file:') ? [uri] : []))
	if (uris.length > 0) {
		await invokeNative('plugin:adi-android|delete_downloads', { uris })
	}
}
