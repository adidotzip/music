import { getDatabase } from '#lib/db/database.ts'
import type { Playlist, Track } from '#lib/db/entities.ts'
import { getSavedYouTubeVideoId, hasStoredAudio } from '#lib/library/discovery-tracks.ts'
import { downloadSong, getErrorReason } from './download.ts'
import {
	getInnerTubePlaylist,
	getInnerTubePlaylistPage,
	type InnerTubeSong,
	type InnerTubeTrackPage,
} from './innertube.ts'
import { mapInnerTubeSongs, withCachedMetadata } from './metadata-cache.ts'
import { saveSongsAsPlaylist } from './save-playlist.ts'
import { type DiscoverySong, songFromSavedTrack } from './song.ts'

const YOUTUBE_HOSTS = ['music.youtube.com', 'youtube.com', 'www.youtube.com', 'm.youtube.com']
const PLAYLIST_ID = /^[\w-]{10,100}$/
/** A long playlist can repeat songs for a whole page, an endless one repeats forever. */
const MAX_PAGES_WITHOUT_NEW_SONGS = 5
const CONCURRENT_DOWNLOADS = 2
const NETWORK_OR_BLOCKING_ERROR =
	/\b(network|fetch failed|failed to fetch|connection (?:refused|reset|closed|error|timed out)|failed to connect|connect(?:ion)? (?:error|failed|timed out)|error sending request|dns|name resolution|timed? out|timeout|http(?: error)?\s*(?:403|429|5\d\d)|forbidden|rate.?limit|too many requests|not a bot|block(?:ed|ing))\b/i

/** Playlists imported before `source` was stored can only be recognised by their description. */
const LEGACY_IMPORT_MARKER = 'Imported from YouTube Music'

export const parseYouTubeMusicPlaylistId = (input: string): string => {
	const value = input.trim()
	const url = URL.canParse(value) ? new URL(value) : undefined
	if (url && !YOUTUBE_HOSTS.includes(url.hostname.toLowerCase())) {
		throw new Error(m.youtubeImportErrorNotYouTube())
	}

	// A playlist id copied without its URL is accepted as well.
	const playlistId = url ? (url.searchParams.get('list') ?? '') : value
	if (!PLAYLIST_ID.test(playlistId)) {
		throw new Error(m.youtubeImportErrorInvalidId())
	}

	return playlistId
}

export const isYouTubeMusicPlaylist = (playlist: Playlist): boolean =>
	playlist.source?.type === 'youtube' || playlist.description.includes(LEGACY_IMPORT_MARKER)

export interface PlaylistProgress {
	completed: number
	/** Unknown until the source tells it. */
	total?: number
}

export interface PlaylistImportOptions {
	onProgress?: (progress: PlaylistProgress) => void
	/** Aborting before the playlist is saved leaves the library untouched. */
	signal?: AbortSignal
}

export interface ImportedYouTubePlaylist {
	playlistId: number
	name: string
	importedCount: number
	/** Songs that are deleted, private or not playable at the moment. */
	unavailableCount: number
	/** Set when only the first part could be read. Importing again completes it. */
	incompleteReason?: string
}

interface RemotePlaylist {
	title: string
	description: string
	artworkUrl: string
	/** Every song once, in playlist order. */
	songs: DiscoverySong[]
	unavailableCount: number
	incompleteReason?: string
}

/** Reads every page. A failure after the first page keeps what was read so far. */
const fetchRemotePlaylist = async (
	sourceId: string,
	{ onProgress, signal }: PlaylistImportOptions,
): Promise<RemotePlaylist> => {
	const playlist = await getInnerTubePlaylist(sourceId)
	const items = new Map<string, InnerTubeSong>()
	const requested = new Set<string>()
	const total = playlist.trackCount ?? undefined
	let processed = 0
	let skipped = 0
	let pagesWithoutNewSongs = 0
	let incompleteReason: string | undefined

	const addPage = (page: InnerTubeTrackPage): void => {
		const previousSize = items.size
		for (const track of page.tracks) {
			if (!items.has(track.videoId)) {
				items.set(track.videoId, track)
			}
		}
		pagesWithoutNewSongs = items.size === previousSize ? pagesWithoutNewSongs + 1 : 0
		skipped += page.skipped
		processed += page.tracks.length + page.skipped
		onProgress?.({
			completed: processed,
			// The header can lag behind the actual list.
			total: total === undefined ? undefined : Math.max(total, processed),
		})
	}

	signal?.throwIfAborted()
	addPage(playlist)
	let { continuation } = playlist
	while (continuation) {
		// A source that repeats itself must not keep the import running forever.
		if (requested.has(continuation) || pagesWithoutNewSongs >= MAX_PAGES_WITHOUT_NEW_SONGS) {
			incompleteReason = m.youtubeImportErrorRepeatedPage()
			break
		}

		requested.add(continuation)
		let page: InnerTubeTrackPage
		try {
			page = await getInnerTubePlaylistPage(continuation)
		} catch (error) {
			console.warn(`Playlist import stopped after ${processed} tracks`, error)
			incompleteReason = getErrorReason(error)
			break
		}

		signal?.throwIfAborted()
		addPage(page)
		continuation = page.continuation
	}

	const songs = mapInnerTubeSongs([...items.values()])
	const missing = incompleteReason || total === undefined ? 0 : Math.max(0, total - processed)

	return {
		title: playlist.title,
		description: playlist.description,
		artworkUrl: playlist.thumbnail,
		songs,
		unavailableCount:
			skipped + missing + songs.filter(({ isUnavailable }) => isUnavailable).length,
		incompleteReason,
	}
}

const importPlaylist = async (
	sourceId: string,
	options: PlaylistImportOptions,
): Promise<ImportedYouTubePlaylist> => {
	const remote = await fetchRemotePlaylist(sourceId, options)
	const { songs, unavailableCount, incompleteReason } = remote
	if (songs.length === 0) {
		throw new Error(m.youtubeImportErrorEmpty())
	}

	const { playlistId, name } = await saveSongsAsPlaylist({
		name: remote.title || m.youtubePlaylistDefaultName(),
		description: [m.youtubePlaylistImportedDescription(), remote.description]
			.filter(Boolean)
			.join('\n\n'),
		source: {
			type: 'youtube',
			id: sourceId,
			artworkUrl: remote.artworkUrl.startsWith('https://') ? remote.artworkUrl : undefined,
			unavailableCount,
			isComplete: incompleteReason === undefined,
		},
		songs,
	})

	return { playlistId, name, importedCount: songs.length, unavailableCount, incompleteReason }
}

const runningImports = new Map<string, Promise<ImportedYouTubePlaylist>>()

/**
 * Imports the metadata of a whole playlist, no audio is requested. Importing the same
 * playlist again brings the existing local playlist up to date. Songs the listener added
 * to it and songs removed from the source are kept.
 */
export const importYouTubeMusicPlaylist = (
	input: string,
	options: PlaylistImportOptions = {},
): Promise<ImportedYouTubePlaylist> => {
	let sourceId: string
	try {
		sourceId = parseYouTubeMusicPlaylistId(input)
	} catch (error) {
		return Promise.reject(error)
	}

	const running = runningImports.get(sourceId)
	if (running) {
		return running
	}

	const request = importPlaylist(sourceId, options).finally(() => {
		runningImports.delete(sourceId)
	})
	runningImports.set(sourceId, request)

	return request
}

export interface PlaylistOfflineDownloadResult {
	total: number
	downloaded: number
	alreadyDownloaded: number
	failed: number
	/** Not attempted, because the download stopped early. */
	skipped: number
	isCancelled: boolean
	failures: { title: string; reason: string }[]
	stopReason?: string
}

const getPlaylistYouTubeTracks = async (playlistId: number): Promise<Track[]> => {
	const db = await getDatabase()
	const tx = db.transaction(['playlistEntries', 'tracks'])
	const entries = await tx.objectStore('playlistEntries').index('playlistId').getAll(playlistId)
	const tracks = await Promise.all(
		entries.map((entry) => tx.objectStore('tracks').get(entry.trackId)),
	)

	return tracks.filter(
		(track) => track !== undefined && getSavedYouTubeVideoId(track) !== undefined,
	) as Track[]
}

export interface PlaylistDownloadState {
	/** Tracks with a YouTube source, local files are not counted. */
	total: number
	downloaded: number
}

export const getPlaylistDownloadState = async (
	playlistId: number,
): Promise<PlaylistDownloadState> => {
	const tracks = await getPlaylistYouTubeTracks(playlistId)

	return { total: tracks.length, downloaded: tracks.filter(hasStoredAudio).length }
}

const isNetworkOrBlockingError = (error: unknown, reason: string): boolean => {
	const messages = [
		reason,
		...(error instanceof AggregateError ? [...error.errors].map(getErrorReason) : []),
	]
	return messages.some((message) => NETWORK_OR_BLOCKING_ERROR.test(message))
}

export interface PlaylistDownloadOptions {
	onProgress?: (completed: number, total: number) => void
	/** Songs already being downloaded are finished, so nothing is left half-saved. */
	signal?: AbortSignal
}

/** Downloads the YouTube tracks of a playlist that have no stored audio yet. */
export const downloadYouTubeMusicPlaylistOffline = async (
	playlistId: number,
	{ onProgress, signal }: PlaylistDownloadOptions = {},
): Promise<PlaylistOfflineDownloadResult> => {
	const tracks = await getPlaylistYouTubeTracks(playlistId)
	if (tracks.length === 0) {
		throw new Error(m.youtubePlaylistNothingToDownload())
	}

	const songs = withCachedMetadata(
		tracks
			.filter((track) => !hasStoredAudio(track))
			.map(songFromSavedTrack)
			.filter((song) => song !== undefined),
	)
	const total = tracks.length
	const result: PlaylistOfflineDownloadResult = {
		total,
		downloaded: 0,
		alreadyDownloaded: total - songs.length,
		failed: 0,
		skipped: 0,
		isCancelled: false,
		failures: [],
	}
	let completed = result.alreadyDownloaded
	let stopRequested = false
	let stopReason: string | undefined
	onProgress?.(completed, total)

	const pending = songs.values()
	const worker = async () => {
		while (!(stopRequested || signal?.aborted)) {
			const next = pending.next()
			if (next.done) {
				return
			}

			try {
				const { alreadyDownloaded, saveError } = await downloadSong(next.value)
				if (saveError) {
					console.warn(`"${next.value.title}" is only in the library`, saveError)
				}
				result[alreadyDownloaded ? 'alreadyDownloaded' : 'downloaded'] += 1
			} catch (error) {
				const reason = getErrorReason(error)
				console.error(`Failed to download "${next.value.title}"`, error)
				result.failed += 1
				result.failures.push({ title: next.value.title, reason })
				if (isNetworkOrBlockingError(error, reason)) {
					stopRequested = true
					stopReason = reason
				}
			}
			completed += 1
			onProgress?.(completed, total)
		}
	}

	// Bounded to avoid saturating the network and the disk.
	await Promise.all(Array.from({ length: CONCURRENT_DOWNLOADS }, worker))
	result.skipped = total - completed
	result.isCancelled = signal?.aborted === true && result.skipped > 0
	if (stopReason) {
		result.stopReason = stopReason
	}

	return result
}
