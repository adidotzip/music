import { onDatabaseChange } from '#lib/db/events.ts'
import { setSongDismissed } from '#lib/discovery/recommendations/signals.ts'
import { isAppleArtworkUrl, resolveSongMetadata } from '#lib/discovery/resolve-metadata.ts'
import {
	type DiscoveryTrackLibraryState,
	getDiscoveryTrackStates,
	saveDiscoverySong,
} from '#lib/discovery/save-track.ts'
import type { DiscoverySong } from '#lib/discovery/song.ts'
import { toggleFavoriteTrack } from '#lib/library/playlists-actions.ts'
import { isDesktopApp } from '#lib/platform/desktop.ts'
import { getYouTubeVideoId } from '#lib/stores/player/external-tracks.ts'
import type { PlayerStore } from '#lib/stores/player/player.svelte.ts'
import type { QueueOrigin } from '#lib/stores/player/queue.svelte.ts'
import { downloadSongWithFeedback } from './song-download.ts'

export const errorMessage = (error: unknown, fallback: string): string => {
	console.warn(fallback, error)

	// Native commands reject with plain strings.
	return typeof error === 'string' && error ? error : fallback
}

/**
 * Library state and actions of the online songs on a page.
 * Must be created while a component initializes.
 */
export class SongsController {
	readonly #player: PlayerStore
	readonly #getSongs: () => readonly DiscoverySong[]

	#libraryStates: ReadonlyMap<string, DiscoveryTrackLibraryState> = $state.raw(new Map())
	#busyIds: ReadonlySet<string> = $state.raw(new Set())
	#enrichingIds: ReadonlySet<string> = $state.raw(new Set())
	#playbackId = 0

	error = $state('')

	constructor(player: PlayerStore, getSongs: () => readonly DiscoverySong[] = () => []) {
		this.#player = player
		this.#getSongs = getSongs

		$effect(() => {
			const songs = this.getListedSongs()
			untrack(() => void this.#refreshLibraryStates(songs))
		})
		$effect(() =>
			onDatabaseChange((changes) => {
				if (
					changes.some(
						({ storeName }) =>
							storeName === 'tracks' || storeName === 'playlistEntries',
					)
				) {
					void this.#refreshLibraryStates(this.getListedSongs())
				}
			}),
		)
		$effect(() => () => {
			this.#playbackId += 1
		})
	}

	get #activeVideoId(): string | undefined {
		const { activeTrack } = this.#player

		return activeTrack && getYouTubeVideoId(activeTrack)
	}

	getLibraryState = (song: DiscoverySong): DiscoveryTrackLibraryState | undefined =>
		this.#libraryStates.get(song.videoId)
	isActive = (song: DiscoverySong): boolean => this.#activeVideoId === song.videoId
	isPlaying = (song: DiscoverySong): boolean => this.isActive(song) && this.#player.playing
	isBusy = (song: DiscoverySong): boolean => this.#busyIds.has(song.videoId)
	isEnriching = (song: DiscoverySong): boolean => this.#enrichingIds.has(song.videoId)

	/** Plays a single song and continues with similar ones. */
	play = async (song: DiscoverySong): Promise<void> => {
		this.error = ''
		if (this.isActive(song)) {
			this.#player.togglePlay()

			return
		}

		this.#playbackId += 1
		const playbackId = this.#playbackId
		if (!isDesktopApp()) {
			await this.playList([song], 0, { type: 'tracks', name: song.title })

			return
		}

		if (this.playDownloaded(song)) {
			return
		}

		if (!navigator.onLine) {
			this.error = m.discoveryOfflineMessage()

			return
		}

		const withCover = await this.#withAlbumCover(song)
		if (playbackId === this.#playbackId) {
			this.#player.playDiscoverySong(withCover)
		}
	}

	/** Plays a list in its order, or pauses it when the chosen song is already playing. */
	playList = async (
		songs: readonly DiscoverySong[],
		start: number | 'shuffle',
		origin: QueueOrigin,
	): Promise<void> => {
		this.error = ''
		const song = start === 'shuffle' ? undefined : songs[start]
		if (song && this.isActive(song)) {
			this.#player.togglePlay()

			return
		}

		this.#playbackId += 1
		try {
			if (!(await this.#player.playDiscoverySongs(songs, start, origin))) {
				this.#explainNothingPlayable()
			}
		} catch (error) {
			snackbar.unexpectedError(error)
		}
	}

	enqueue = (song: DiscoverySong, position: 'next' | 'last'): void => {
		const state = this.getLibraryState(song)
		if (state?.isDownloaded) {
			this.#player.queue.enqueue([state.trackId], position)
		} else if (isDesktopApp()) {
			this.#player.queueDiscoverySong(song, position)
		} else {
			void this.enqueueList([song], song.title, position)

			return
		}

		this.#announceEnqueued(song.videoId, song.title, position)
	}

	enqueueList = async (
		songs: readonly DiscoverySong[],
		title: string,
		position: 'next' | 'last',
	): Promise<void> => {
		this.error = ''
		try {
			if (await this.#player.queueDiscoverySongs(songs, position)) {
				this.#announceEnqueued('list', title, position)
			} else {
				this.#explainNothingPlayable()
			}
		} catch (error) {
			snackbar.unexpectedError(error)
		}
	}

	#explainNothingPlayable(): void {
		if (!isDesktopApp()) {
			// Errors of the page can be out of sight on small screens.
			snackbar({
				id: 'streaming-desktop-only',
				message: m.androidNotOnDevice(),
				duration: 6000,
			})

			return
		}

		this.error = navigator.onLine ? m.catalogNothingPlayable() : m.discoveryOfflineMessage()
	}

	#announceEnqueued(id: string, title: string, position: 'next' | 'last'): void {
		snackbar({
			id: `discovery-queue-${id}`,
			message:
				position === 'next'
					? m.discoveryPlayingNext({ title })
					: m.discoveryAddedToQueue({ title }),
		})
	}

	toggleFavorite = (song: DiscoverySong): Promise<void> =>
		this.#runBusy(song, m.discoveryErrorFavorites(), async () => {
			const wasFavorite = this.getLibraryState(song)?.isFavorite ?? false
			const trackId = await saveDiscoverySong(song)
			if (!(await toggleFavoriteTrack(wasFavorite, trackId))) {
				throw new Error('Favorites were not updated')
			}

			snackbar({
				id: `discovery-fav-${song.videoId}`,
				message: wasFavorite
					? m.discoveryRemovedFromFavorites()
					: m.discoveryAddedToFavorites(),
				controls: {
					label: m.discoveryUndo(),
					action: () => void toggleFavoriteTrack(!wasFavorite, trackId),
				},
			})
		})

	/** Saves the metadata of a song, so that it can be referenced by a playlist. */
	saveForPlaylist = async (song: DiscoverySong): Promise<number | undefined> => {
		let trackId: number | undefined
		await this.#runBusy(song, m.discoveryErrorPlaylist(), async () => {
			trackId = await saveDiscoverySong(song)
		})

		return trackId
	}

	download = (song: DiscoverySong): Promise<void> => downloadSongWithFeedback(song)

	/** Keeps a song out of future recommendations. */
	dismiss = async (song: DiscoverySong): Promise<void> => {
		try {
			await setSongDismissed(song, true)
			snackbar({
				id: `discovery-dismiss-${song.videoId}`,
				message: m.discoveryDismissed({ title: song.title }),
				controls: {
					label: m.discoveryUndo(),
					action: () => {
						setSongDismissed(song, false).catch(snackbar.unexpectedError)
					},
				},
			})
		} catch (error) {
			snackbar.unexpectedError(error)
		}
	}

	refreshMetadata = async (song: DiscoverySong): Promise<void> => {
		if (this.isEnriching(song)) {
			return
		}

		try {
			await this.enrich(song)
			snackbar({ id: `meta-${song.videoId}`, message: m.discoveryMetadataRefreshed() })
		} catch (error) {
			this.error = errorMessage(error, m.discoveryErrorMetadata())
		}
	}

	protected getListedSongs(): readonly DiscoverySong[] {
		return this.#getSongs()
	}

	/** Plays the stored audio of a song. Returns false when it should be streamed instead. */
	protected playDownloaded(song: DiscoverySong): boolean {
		const state = this.getLibraryState(song)
		if (!state?.isDownloaded || navigator.onLine) {
			return false
		}

		this.playDownloadedFrom(song, this.getListedSongs())

		return true
	}

	/** Continues with the other downloaded songs of the list. */
	protected playDownloadedFrom(song: DiscoverySong, songs: readonly DiscoverySong[]): void {
		const ids = songs
			.map(this.getLibraryState)
			.filter((state) => state !== undefined)
			.filter((state) => state.isDownloaded)
			.map((state) => state.trackId)
		const trackId = this.getLibraryState(song)?.trackId
		this.#player.playFrom(Math.max(0, ids.indexOf(trackId ?? -1)), ids)
	}

	/** Called with the richer description of a listed song. */
	protected replaceSong(_song: DiscoverySong): void {}

	protected async enrich(song: DiscoverySong): Promise<void> {
		const { videoId } = song
		this.#enrichingIds = new Set([...this.#enrichingIds, videoId])
		try {
			this.replaceSong((await resolveSongMetadata(song)).song)
		} finally {
			this.#enrichingIds = new Set([...this.#enrichingIds].filter((id) => id !== videoId))
		}
	}

	/**
	 * The operating system shows the cover of what is playing, for which a video
	 * thumbnail is a poor fit.
	 */
	async #withAlbumCover(song: DiscoverySong): Promise<DiscoverySong> {
		if (isAppleArtworkUrl(song.artwork)) {
			return song
		}

		try {
			const { song: resolved, appleArtwork } = await resolveSongMetadata(song)
			this.replaceSong(resolved)

			return appleArtwork ? { ...resolved, artwork: appleArtwork } : resolved
		} catch {
			// Playback matters more than its cover.
			return song
		}
	}

	async #runBusy(
		song: DiscoverySong,
		failureMessage: string,
		action: () => Promise<void>,
	): Promise<void> {
		const { videoId } = song
		if (this.#busyIds.has(videoId)) {
			return
		}

		this.error = ''
		this.#busyIds = new Set([...this.#busyIds, videoId])
		try {
			await action()
			await this.#refreshLibraryStates(this.getListedSongs())
		} catch (error) {
			this.error = errorMessage(error, failureMessage)
		} finally {
			this.#busyIds = new Set([...this.#busyIds].filter((id) => id !== videoId))
		}
	}

	async #refreshLibraryStates(songs: readonly DiscoverySong[]): Promise<void> {
		try {
			this.#libraryStates = await getDiscoveryTrackStates([
				...new Set(songs.map((song) => song.videoId)),
			])
		} catch (error) {
			console.warn('Failed to read the library state of online songs', error)
		}
	}
}
