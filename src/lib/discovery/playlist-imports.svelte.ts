import { SvelteMap } from 'svelte/reactivity'
import {
	type ImportedYouTubePlaylist,
	importYouTubeMusicPlaylist,
	type PlaylistProgress,
} from './playlist-import.ts'

interface ImportJob {
	readonly controller: AbortController
	readonly result: Promise<ImportedYouTubePlaylist>
}

/** Imports in progress, shared by every place that can start or show one. */
class PlaylistImports {
	readonly #progress = new SvelteMap<string, PlaylistProgress>()
	readonly #jobs = new Map<string, ImportJob>()

	/** Undefined unless the playlist is being imported. */
	getProgress = (sourceId: string): PlaylistProgress | undefined => this.#progress.get(sourceId)

	/** Joins the running import of the same playlist, if there is one. */
	start = (sourceId: string): Promise<ImportedYouTubePlaylist> => {
		const running = this.#jobs.get(sourceId)
		if (running) {
			return running.result
		}

		const controller = new AbortController()
		this.#progress.set(sourceId, { completed: 0 })
		const result = importYouTubeMusicPlaylist(sourceId, {
			signal: controller.signal,
			onProgress: (progress) => this.#progress.set(sourceId, progress),
		}).finally(() => {
			this.#jobs.delete(sourceId)
			this.#progress.delete(sourceId)
		})
		this.#jobs.set(sourceId, { controller, result })

		return result
	}

	cancel = (sourceId: string): void => {
		this.#jobs.get(sourceId)?.controller.abort()
	}
}

export const playlistImports = new PlaylistImports()

export const isAbortError = (error: unknown): boolean =>
	error instanceof DOMException && error.name === 'AbortError'

export const formatProgress = ({ completed, total }: PlaylistProgress): string =>
	total === undefined
		? m.youtubeImportProgressUnknown({ completed })
		: m.youtubeImportProgress({ completed, total })

export const getImportMessage = (imported: ImportedYouTubePlaylist): string =>
	[
		m.youtubeImportDone({ count: imported.importedCount, name: imported.name }),
		imported.unavailableCount > 0 &&
			m.youtubeImportUnavailable({ count: imported.unavailableCount }),
		imported.incompleteReason && `${m.youtubeImportIncomplete()} ${imported.incompleteReason}`,
	]
		.filter(Boolean)
		.join('\n')
