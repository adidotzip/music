import { SvelteMap } from 'svelte/reactivity'
import {
	downloadYouTubeMusicPlaylistOffline,
	type PlaylistOfflineDownloadResult,
} from './playlist-import.ts'

const MAX_LISTED_FAILURES = 5

interface DownloadJob {
	completed: number
	total: number
	isCancelling: boolean
}

const getResultMessage = (result: PlaylistOfflineDownloadResult): string => {
	const { downloaded, failed, failures, skipped, stopReason, isCancelled } = result
	const lines: string[] = []
	if (failed > 0) {
		lines.push(m.youtubePlaylistDownloadedPartially({ count: downloaded, failed }))
		for (const { title, reason } of failures.slice(0, MAX_LISTED_FAILURES)) {
			lines.push(`${title}: ${reason}`)
		}
	} else if (downloaded > 0 || isCancelled) {
		lines.push(m.youtubePlaylistDownloaded({ count: downloaded }))
	} else {
		lines.push(m.youtubePlaylistAlreadyOffline())
	}

	if (isCancelled) {
		lines.push(m.youtubePlaylistDownloadCancelled({ count: skipped }))
	} else if (skipped > 0 && stopReason) {
		lines.push(`${m.youtubePlaylistStoppedEarly({ count: skipped })} ${stopReason}`)
	}

	return lines.join('\n')
}

/** Playlist downloads in progress. They continue while other pages are open. */
class PlaylistDownloads {
	readonly #jobs = new SvelteMap<number, DownloadJob>()
	readonly #controllers = new Map<number, AbortController>()

	/** Undefined unless the playlist is being downloaded. */
	get = (playlistId: number): DownloadJob | undefined => this.#jobs.get(playlistId)

	start = async (playlistId: number): Promise<void> => {
		if (this.#controllers.has(playlistId)) {
			return
		}

		const controller = new AbortController()
		this.#controllers.set(playlistId, controller)
		this.#jobs.set(playlistId, { completed: 0, total: 0, isCancelling: false })
		try {
			const result = await downloadYouTubeMusicPlaylistOffline(playlistId, {
				signal: controller.signal,
				onProgress: (completed, total) => {
					this.#jobs.set(playlistId, {
						completed,
						total,
						isCancelling: controller.signal.aborted,
					})
				},
			})
			snackbar({
				id: `youtube-playlist-download-${playlistId}`,
				message: getResultMessage(result),
			})
		} catch (error) {
			snackbar.unexpectedError(error)
		} finally {
			this.#controllers.delete(playlistId)
			this.#jobs.delete(playlistId)
		}
	}

	cancel = (playlistId: number): void => {
		const job = this.#jobs.get(playlistId)
		if (job) {
			this.#controllers.get(playlistId)?.abort()
			this.#jobs.set(playlistId, { ...job, isCancelling: true })
		}
	}
}

export const playlistDownloads = new PlaylistDownloads()
