import type { FileEntity } from '#lib/platform/file-system.ts'
import type { NativeFile } from '#lib/platform/native-file.ts'

export interface TracksScanResult {
	/** Count of many tracks were newly added */
	newlyImported: number
	/** Index of currently scanned track */
	current: number
	/** Total count of tracks */
	total: number
}

export type TracksScanMessage =
	| { status: 'progress'; count: TracksScanResult }
	| { status: 'finished'; count: TracksScanResult }
	| { status: 'failed'; reason: string }

/** @public */
export type TracksScanOptions =
	| {
			action: 'directory-add' | 'directory-rescan'
			dirId: number
			dirHandle: FileSystemDirectoryHandle
	  }
	/** The page lists the files of a native directory, a worker cannot call native commands. */
	| {
			action: 'native-directory-scan'
			dirId: number
			files: NativeFile[]
	  }
	// Used in the browsers which do not support `showDirectoryPicker`
	| {
			action: 'legacy-files-add'
			files: FileEntity[]
	  }
