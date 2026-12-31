import { getDatabase } from '#lib/db/database.ts'
import {
	type Directory,
	type DirectoryHandle,
	LEGACY_NO_NATIVE_DIRECTORY,
} from '#lib/db/entities.ts'
import { type DatabaseChangeDetails, dispatchDatabaseChangedEvent } from '#lib/db/events.ts'
import { lockDatabase } from '#lib/db/lock-database.ts'
import { dbRemoveTracks } from '#lib/library/remove.ts'
import { createUIAction } from '#lib/library/ui-action.ts'
import { type FileEntity, supportedExtensionsWithDot } from '#lib/platform/file-system.ts'
import {
	getNativeDirectoryRelation,
	isNativeDirectory,
	isNativeFile,
	type NativeDirectory,
	type NativeFile,
} from '#lib/platform/native-file.ts'
import {
	deleteNativeDownloads,
	getNativeAccessError,
	listNativeAudioFiles,
	pickNativeDirectory,
	pickNativeFiles,
	releaseNativeAccess,
} from '#lib/platform/native-library.ts'
import { scanTracks } from './scan-tracks.ts'

export interface DirectoryStatus {
	status: 'child' | 'existing' | 'parent'
	existingDir: Directory
	newDirHandle: DirectoryHandle
}

export const checkNewDirectoryStatus = async (
	existingDir: Directory,
	newDirHandle: DirectoryHandle,
): Promise<DirectoryStatus | undefined> => {
	const status = await getDirectoryRelation(existingDir.handle, newDirHandle)

	return status && { status, existingDir, newDirHandle }
}

const getDirectoryRelation = async (
	existing: DirectoryHandle,
	added: DirectoryHandle,
): Promise<DirectoryStatus['status'] | undefined> => {
	if (isNativeDirectory(existing) || isNativeDirectory(added)) {
		return isNativeDirectory(existing) && isNativeDirectory(added)
			? getNativeDirectoryRelation(existing, added)
			: undefined
	}

	const paths = await existing.resolve(added)
	if (paths) {
		return paths.length === 0 ? 'existing' : 'child'
	}

	return (await added.resolve(existing)) ? 'parent' : undefined
}

const scanDirectory = async (
	action: 'directory-add' | 'directory-rescan',
	dirId: number,
	dirHandle: DirectoryHandle,
): Promise<void> => {
	if (!isNativeDirectory(dirHandle)) {
		await scanTracks({ action, dirId, dirHandle })

		return
	}

	// Rejects when the folder cannot be read, the tracks in it must not count as deleted then.
	const files = await listNativeAudioFiles(dirHandle, supportedExtensionsWithDot)
	await scanTracks({ action: 'native-directory-scan', dirId, files })
}

const dbImportNewDirectory = async (dirHandle: DirectoryHandle): Promise<void> => {
	const db = await getDatabase()
	const id = await db.add('directories', {
		handle: dirHandle,
	} as Directory)

	dispatchDatabaseChangedEvent({
		key: id,
		storeName: 'directories',
		operation: 'add',
	})

	await scanDirectory('directory-add', id, dirHandle)
}

export const importNewDirectory = createUIAction({
	action: dbImportNewDirectory,
	lockDatabase: true,
	successMessage: false,
})

export const rescanDirectory = async (dirId: number, dirHandle: DirectoryHandle): Promise<void> => {
	if (isNativeDirectory(dirHandle)) {
		await rescanNativeDirectory(dirId, dirHandle)

		return
	}

	let permission = await dirHandle.queryPermission()
	if (permission === 'prompt') {
		permission = await dirHandle.requestPermission()
	}

	if (permission !== 'granted') {
		snackbar(m.settingsGrantDirectoryAccess())

		return
	}

	try {
		await lockDatabase(() => scanDirectory('directory-rescan', dirId, dirHandle))
	} catch (error) {
		snackbar.unexpectedError(error)
	}
}

/** Android can take the permission for a folder away, selecting it again brings it back. */
const rescanNativeDirectory = async (dirId: number, directory: NativeDirectory): Promise<void> => {
	try {
		await lockDatabase(() => scanDirectory('directory-rescan', dirId, directory))
	} catch (error) {
		if (getNativeAccessError(error) !== 'permission-denied') {
			snackbar.unexpectedError(error)

			return
		}

		snackbar({
			id: 'directory-access',
			message: m.androidFolderAccessLost({ name: directory.name }),
			duration: 10_000,
			controls: {
				label: m.libraryDirPromptGrant(),
				action: () => void regainNativeAccess(dirId, directory),
			},
		})
	}
}

const regainNativeAccess = async (dirId: number, directory: NativeDirectory): Promise<void> => {
	try {
		const picked = await pickNativeDirectory(directory.uri)
		if (!picked) {
			return
		}

		if (getNativeDirectoryRelation(directory, picked) === 'existing') {
			await rescanNativeDirectory(dirId, directory)
		} else {
			await releaseNativeAccess([picked.uri])
			snackbar({
				id: 'directory-access',
				message: m.androidFolderAccessLost({ name: directory.name }),
			})
		}
	} catch (error) {
		snackbar.unexpectedError(error)
	}
}

const dbReplaceDirectories = async (
	parentDirHandle: DirectoryHandle,
	directoriesIds: readonly number[],
): Promise<void> => {
	const dirIds = [...directoriesIds]
	const directoryId = dirIds.pop()
	// We pick last id and make it the parents new id.
	invariant(directoryId)

	const db = await getDatabase()
	const replacedHandles = await Promise.all(
		directoriesIds.map(async (id) => (await db.get('directories', id))?.handle),
	)
	const tx = db.transaction(['directories', 'tracks'], 'readwrite')

	const newDir: Directory = {
		id: directoryId,
		handle: parentDirHandle,
	}

	const replaceHandlePromise = tx
		.objectStore('directories')
		.put(newDir)
		.then(
			(): DatabaseChangeDetails => ({
				key: directoryId,
				storeName: 'directories',
				operation: 'update',
			}),
		)

	const promises = dirIds.map(async (existingDirId): Promise<DatabaseChangeDetails[]> => {
		// Update all tracks to point to the new directory.
		const updatedTracksPromise = tx
			.objectStore('tracks')
			.index('directory')
			.openCursor(existingDirId)
			.then(async (c) => {
				let cursor = c

				const trackChangeRecords: DatabaseChangeDetails[] = []
				while (cursor) {
					const track = cursor.value
					track.directory = directoryId
					await cursor.update(track)
					cursor = await cursor.continue()

					trackChangeRecords.push({
						key: track.id,
						storeName: 'tracks',
						operation: 'update',
					})
				}

				return trackChangeRecords
			})

		const removedDirectoryPromise = tx
			.objectStore('directories')
			.delete(existingDirId)
			.then(
				(): DatabaseChangeDetails => ({
					key: existingDirId,
					storeName: 'directories',
					operation: 'delete',
				}),
			)

		const result = await Promise.all([removedDirectoryPromise, updatedTracksPromise])
		return result.flat()
	})

	const [_, ...changes] = await Promise.all([tx.done, replaceHandlePromise, ...promises])

	dispatchDatabaseChangedEvent(changes.flat())

	await scanDirectory('directory-rescan', directoryId, parentDirHandle)
	await releaseNativeAccess(replacedHandles.filter(isNativeDirectory).map(({ uri }) => uri))
}

export const replaceDirectories = createUIAction({
	action: dbReplaceDirectories,
	lockDatabase: true,
	successMessage: false,
})

/** Files that were picked one by one have a permission each. */
const getPickedFileUris = async (directoryId: number): Promise<string[]> => {
	if (directoryId !== LEGACY_NO_NATIVE_DIRECTORY) {
		return []
	}

	const db = await getDatabase()
	const tracks = await db.getAllFromIndex('tracks', 'directory', directoryId)

	return tracks.flatMap(({ file }) => (isNativeFile(file) ? [file.uri] : []))
}

const dbRemoveDirectory = async (directoryId: number): Promise<void> => {
	const db = await getDatabase()

	const handle = (await db.get('directories', directoryId))?.handle
	const unusedAccess = isNativeDirectory(handle)
		? [handle.uri]
		: await getPickedFileUris(directoryId)

	const tracksToBeRemoved = await db.getAllKeysFromIndex('tracks', 'directory', directoryId)
	const removedFiles = await dbRemoveTracks(tracksToBeRemoved)
	await db.delete('directories', directoryId)
	await Promise.all([releaseNativeAccess(unusedAccess), deleteNativeDownloads(removedFiles)])

	dispatchDatabaseChangedEvent({
		key: directoryId,
		storeName: 'directories',
		operation: 'delete',
	})
}

export const removeDirectory = createUIAction({
	action: dbRemoveDirectory,
	lockDatabase: true,
	successMessage: m.settingsDirectoryRemoved(),
})

export const importLegacyFiles = createUIAction({
	action: async (files: FileEntity[]) => {
		await scanTracks({
			action: 'legacy-files-add',
			files,
		})
	},
	lockDatabase: true,
	successMessage: false,
})

/** Asks for files one by one, for music that is not in a folder of its own. */
export const importNativeFiles = async (): Promise<void> => {
	let files: NativeFile[]
	try {
		const picked = await pickNativeFiles()
		files = picked.files
		if (picked.skipped > 0) {
			snackbar({
				id: 'too-many-files',
				message: m.androidTooManyFiles({ count: picked.skipped }),
				duration: 10_000,
			})
		}
	} catch (error) {
		snackbar.unexpectedError(error)

		return
	}

	if (files.length > 0) {
		await importLegacyFiles(files)
	}
}
