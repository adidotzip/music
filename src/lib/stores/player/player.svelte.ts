import { AudioGraph } from '#lib/audio/audio-graph.svelte.ts'
import { canEqualizeStreams } from '#lib/audio/engine-youtube.svelte.ts'
import {
	NativePlaybackController,
	type NativeRowChange,
} from '#lib/audio/native-playback-controller.svelte.ts'
import {
	type PlaybackBackend,
	PlaybackController,
	type PlaybackOutput,
	type TrackLoader,
} from '#lib/audio/playback-controller.svelte.ts'
import type { PlayHistorySnapshot } from '#lib/db/entities.ts'
import { onDatabaseChange } from '#lib/db/events.ts'
import { getDiscoveryTrackStates } from '#lib/discovery/save-track.ts'
import { type DiscoverySong, songFromTrack } from '#lib/discovery/song.ts'
import { getStreamAudio } from '#lib/discovery/stream-audio.ts'
import { persist } from '#lib/helpers/persist.svelte.ts'
import { clamp } from '#lib/helpers/utils/clamp.ts'
import { debounce } from '#lib/helpers/utils/debounce.ts'
import { truncate } from '#lib/helpers/utils/text.ts'
import {
	createManagedArtwork,
	getTrackManagedArtworkSource,
} from '#lib/library/artwork/managed-artwork.svelte.ts'
import { hasStoredAudio } from '#lib/library/discovery-tracks.ts'
import { type FileLoadFailReason, resolveTrackFile } from '#lib/library/file-resolver.ts'
import { formatArtists } from '#lib/library/format.ts'
import { getLibraryIndex } from '#lib/library/get/library-index.ts'
import { getLibraryValue, preloadLibraryValue, type TrackData } from '#lib/library/get/value.ts'
import { createTrackQuery } from '#lib/library/get/value-queries.ts'
import { hasOnlineCatalog, isAndroidApp, isDesktopApp } from '#lib/platform/desktop.ts'
import { isMobile, isSafari } from '#lib/platform/ua.ts'
import { EqualizerStore } from '#lib/stores/player/equalizer.svelte.ts'
import { DiscordPresenceController } from './discord-presence.svelte.ts'
import {
	type ExternalTrack,
	ExternalTrackRegistry,
	getYouTubeVideoId,
	isExternalTrackId,
} from './external-tracks.ts'
import { MediaSessionController } from './media-session.svelte.ts'
import { getNativeItem } from './native-queue.ts'
import { getNowPlaying, type NowPlaying } from './now-playing.ts'
import { PlayHistoryTracker } from './play-history-tracker.ts'
import { type QueueEntry, type QueueOrigin, QueueStore, type QueueView } from './queue.svelte.ts'
import { persistQueue } from './queue-persistence.svelte.ts'
import { RadioController } from './radio.ts'

export type PlayerRepeat = 'none' | 'one' | 'all'

export type QueueExhaustion = 'stops-after' | 'repeats-track' | 'repeats-queue'

/**
 * Everything decided about the moment the current track ends, so the ended
 * handler (which consumes), the preload effect (which peeks) and tail views
 * cannot disagree.
 */
interface TrackEndPlan {
	action: 'pause' | 'repeat-current' | 'advance'
	loop: boolean
	/** What plays next, or null when playback stops here. */
	nextTrackId: number | null
}

type DiscoveryTrackStates = Awaited<ReturnType<typeof getDiscoveryTrackStates>>

// How many seconds before track end to begin pre-buffering the next track.
const PRE_BUFFER_THRESHOLD_SECONDS = 10
const MAX_FAILED_STREAMS = 3
/**
 * How much of the queue the player of the Android app gets. It has to last for as long as the
 * system keeps the page from adding more, 200 songs are more than half a day.
 */
const NATIVE_ROWS_BEFORE = 20
const NATIVE_ROWS_AFTER = 200
// Past this point "previous" restarts the current track.
const RESTART_THRESHOLD_SECONDS = 3

export const PLAYER_PLAYBACK_RATE_MIN = 0.5
export const PLAYER_PLAYBACK_RATE_MAX = 2

const createHistorySnapshot = (track: ExternalTrack): PlayHistorySnapshot => ({
	name: track.name,
	artist: formatArtists(track.artists),
	album: track.album,
	artworkUrl: track.artworkUrl,
	duration: track.duration * 1000,
	source: 'youtube',
	youtubeVideoId: track.youtubeVideoId,
})

const toDiscoverySong = (track: TrackData | ExternalTrack): DiscoverySong | undefined => {
	const videoId = getYouTubeVideoId(track)

	return videoId === undefined ? undefined : songFromTrack(track, videoId)
}

export class PlayerStore {
	readonly #graph = new AudioGraph()
	readonly #queue = new QueueStore()
	/** Narrowed to `QueueView`, which cannot start audio. */
	readonly queue: QueueView = this.#queue
	readonly #history = new PlayHistoryTracker()
	/** The Android app has a native media session, a second one would only compete with it. */
	readonly #ms = isAndroidApp() ? undefined : new MediaSessionController(this)
	readonly equalizer = new EqualizerStore()

	/** Mobile iOS does not allow changing volume, and phones have buttons for it. */
	readonly canChangeVolume = !((isMobile() && isSafari()) || isAndroidApp())

	readonly #controller: PlaybackBackend
	/** The same as `#controller` in the Android app. */
	readonly #native: NativePlaybackController | undefined
	readonly #externalTracks = new ExternalTrackRegistry(() => this.#queue.getReachableTrackIds())
	readonly #radio = new RadioController({
		queue: this.#queue,
		registerTracks: (songs) => this.#externalTracks.register(songs),
	})
	readonly #discordPresence: DiscordPresenceController
	readonly #removeDatabaseListener: () => void
	readonly #removeOfflineListener: () => void

	/** Changes with every request to play something, a slower older one is discarded. */
	#listRequest = 0
	/** Songs in a row that failed to stream. */
	#failedStreams = 0
	#prefetchedTrackId: number | null = null
	#isSteppingBack = false

	lastTrackId = $state<number | null>(null)

	repeat: PlayerRepeat = $state('none')
	muted = $state(false)
	#volume = $state(100)
	playbackRate = $state(1)
	preservePitch = $state(true)
	gaplessPlaybackEnabled = $state(false)
	pauseAfterTrackWhenRepeatIsOff = $state(false)

	get playing() {
		return this.#controller.playing
	}
	get currentTime() {
		return this.#controller.currentTime
	}
	get duration() {
		// Until a song is loaded, its tags tell how long it is.
		return this.#controller.duration || (this.activeTrack?.duration ?? 0)
	}
	get loading() {
		return this.#controller.loading
	}
	get output(): PlaybackOutput | undefined {
		return this.#controller.output
	}
	/** Derived, so that a time tick does not wake up everything that only needs the answer. */
	readonly #isPastRestartThreshold = $derived.by(
		() => this.currentTime > RESTART_THRESHOLD_SECONDS,
	)
	get canTogglePlay(): boolean {
		return this.playing || this.#queue.current !== null || this.#queue.peekNext(false) !== null
	}
	get canPlayNext(): boolean {
		return this.#queue.peekNext(true) !== null
	}
	get canPlayPrev(): boolean {
		if (this.#queue.canStepBack(true)) {
			return true
		}

		return this.#queue.current !== null && this.#isPastRestartThreshold
	}

	/**
	 * Everything decided about the moment the current track ends, computed once so
	 * the ended handler (which consumes), the preload effect (which peeks) and
	 * tail views cannot disagree — a drift between them would gapless-preload a
	 * different track than the one that then plays. Note `nextTrackId` is not the
	 * question "does the queue have upcoming rows": with repeat on, an exhausted
	 * queue still has something up next.
	 */
	readonly #trackEndPlan: TrackEndPlan = $derived.by(() => {
		if (this.repeat === 'none' && this.pauseAfterTrackWhenRepeatIsOff) {
			return { action: 'pause', loop: false, nextTrackId: null }
		}

		if (this.repeat === 'one') {
			return {
				action: 'repeat-current',
				loop: false,
				nextTrackId: this.#queue.current?.trackId ?? null,
			}
		}

		const loop = this.repeat === 'all'

		return { action: 'advance', loop, nextTrackId: this.#queue.peekNext(loop) }
	})

	readonly queueExhaustion: QueueExhaustion | null = $derived.by(() => {
		if (
			this.#queue.current === null ||
			this.#queue.count('manual') > 0 ||
			this.#queue.count('source') > 0
		) {
			return null
		}

		if (this.#trackEndPlan.nextTrackId === null) {
			return 'stops-after'
		}

		return this.#trackEndPlan.action === 'repeat-current' ? 'repeats-track' : 'repeats-queue'
	})

	readonly #activeTrackQuery = createTrackQuery(() => this.#queue.current?.trackId ?? -1, {
		allowEmpty: true,
	})
	readonly #activeExternalTrack = $derived(this.#externalTracks.get(this.#queue.current?.trackId))
	readonly activeTrack: TrackData | ExternalTrack | undefined = $derived.by(() => {
		if (this.#activeExternalTrack) {
			return this.#activeExternalTrack
		}

		const track = this.#activeTrackQuery.value

		return track?.id === this.#queue.current?.trackId ? track : undefined
	})

	readonly #artwork = createManagedArtwork(() =>
		getTrackManagedArtworkSource(this.activeTrack, 'medium'),
	)
	readonly artworkSrc = $derived.by(() => {
		if (this.#activeExternalTrack) {
			return this.#activeExternalTrack.artworkUrl
		}

		const stored = this.#artwork()
		// The remote cover would only flash until the stored one is read, or fail offline.
		if (stored !== undefined || !this.#artwork.isCurrent()) {
			return stored
		}

		// Imported songs have no stored cover until they are downloaded.
		return this.activeTrack?.artworkUrl
	})
	/** False while `artworkSrc` can still be the cover of the previous track. */
	readonly isArtworkCurrent = $derived(
		this.#activeExternalTrack !== undefined || this.#artwork.isCurrent(),
	)
	readonly nowPlaying: NowPlaying | undefined = $derived(
		this.activeTrack && getNowPlaying(this.activeTrack),
	)
	/**
	 * Whether a track is selected. Its data is read from the database, so `activeTrack` can
	 * follow a moment later, which must not be mistaken for an empty player.
	 */
	readonly hasActiveEntry = $derived(this.#queue.current !== null)

	readonly #isStreaming = $derived(
		this.activeTrack !== undefined &&
			getYouTubeVideoId(this.activeTrack) !== undefined &&
			!hasStoredAudio(this.activeTrack),
	)

	get volume() {
		return this.canChangeVolume ? this.#volume : 100
	}

	set volume(value) {
		this.#volume = clamp(value, 0, 100)
	}

	constructor() {
		persist('player', this, [
			'volume',
			'repeat',
			'muted',
			'playbackRate',
			'preservePitch',
			'gaplessPlaybackEnabled',
			'pauseAfterTrackWhenRepeatIsOff',
			'lastTrackId',
		])
		persist('player', this.#queue, ['shuffle'])

		this.#native = isAndroidApp() ? this.#createNativeController() : undefined
		this.#controller = this.#native ?? this.#createPlaybackController()
		persistQueue(this.#queue, this.#externalTracks)
		if (this.#native) {
			void this.#connectNativePlayer(this.#native)
			this.#setupNativeQueueEffect(this.#native)
		} else if (this.#queue.current) {
			this.#beginHistory(this.#queue.current)
			void this.#removeMissingTrack(this.#queue.current)
		} else {
			void this.#restoreLastTrack()
		}
		this.#removeDatabaseListener = this.#listenForDeletedTracks()
		this.#removeOfflineListener = this.#pauseStreamsWhenOffline()

		this.#setupPreloadEffect()
		this.#setupUpNextEffect()
		this.#setupVolumeEffect()
		this.#setupEqualizerEffect()
		this.#setupPlaybackRateEffect()
		this.#setupPlayHistoryUpdateEffect()
		this.#discordPresence = new DiscordPresenceController(this)
	}

	/** The library can have been changed by a tab that did not know this queue. */
	async #removeMissingTrack({ trackId }: QueueEntry): Promise<void> {
		if (isExternalTrackId(trackId)) {
			return
		}

		try {
			const track = await getLibraryValue('tracks', trackId, true)
			if (!track && this.#queue.removeTracks(new Set([trackId]))) {
				this.#controller.abort()
				this.#beginHistory(this.#queue.current)
				this.lastTrackId = null
			}
		} catch (error) {
			console.warn('Could not check the song of the last session', error)
		}
	}

	/** For sessions of earlier versions, which remembered nothing but the song. */
	async #restoreLastTrack(): Promise<void> {
		const trackId = this.lastTrackId
		if (trackId === null || trackId <= 0) {
			return
		}

		try {
			const track = await getLibraryValue('tracks', trackId)
			if (!track) {
				if (this.lastTrackId === trackId) {
					this.lastTrackId = null
				}
				return
			}
			if (this.lastTrackId !== trackId || this.#queue.current !== null) {
				return
			}
			this.#queue.setSource([trackId], 0)
			this.#beginHistory(this.#queue.current)
		} catch {
			if (this.lastTrackId === trackId) {
				this.lastTrackId = null
			}
		}
	}

	#createNativeController(): NativePlaybackController {
		return new NativePlaybackController({
			getCurrentEntryId: () => this.#queue.current?.entryId,
			getItem: (row) => getNativeItem(row, this.#externalTracks.get(row.trackId)),
			onRowChange: this.#followNativePlayer,
			onRepeat: () => {
				this.#history.complete()
				this.#beginHistory(this.#queue.current)
			},
			onTrackEnded: this.#handleTrackEnded,
			onError: this.#handleError,
		})
	}

	/** Shows what the native player plays, which can have started long before this page. */
	async #connectNativePlayer(native: NativePlaybackController): Promise<void> {
		const request = this.#listRequest
		try {
			const connection = await native.connect()
			const active = connection.items[connection.index]
			// The listener was faster and started something else.
			if (!active || request !== this.#listRequest) {
				return
			}

			const isKnown =
				this.#queue.current?.entryId === active.entryId ||
				this.#queue.playEntry(active.entryId) !== null
			if (!isKnown) {
				const { entryId, trackId } = active
				this.#queue.restore(
					{
						source: connection.items.map((item) => ({
							entryId: item.entryId,
							trackId: item.trackId,
						})),
						sourceBeforeShuffle: null,
						origin: null,
						manual: [],
					},
					{
						nextIndex: connection.index + 1,
						current: { entryId, trackId, layer: 'source' },
					},
				)
			}

			native.restore(active.entryId, connection)
			if (connection.isLoaded) {
				this.#beginHistory(this.#queue.current)
			}
		} catch (error) {
			snackbar.unexpectedError(error)
		}
	}

	/** Keeps the native player supplied, it goes through the queue without this page. */
	#setupNativeQueueEffect(native: NativePlaybackController): void {
		$effect(() => {
			const window = this.#queue.getWindow(
				NATIVE_ROWS_BEFORE,
				NATIVE_ROWS_AFTER,
				this.repeat === 'all',
			)
			if (window) {
				untrack(() => void native.syncQueue(window))
			}
		})

		$effect(() => {
			const { repeat } = this
			const pauseAtEnd = repeat === 'none' && this.pauseAfterTrackWhenRepeatIsOff
			untrack(() => native.setQueueBehavior(repeat, pauseAtEnd))
		})
	}

	/** Moves the queue to where the native player is, without starting anything. */
	#followNativePlayer = ({
		entryId,
		previousPosition,
		isPreviousFinished,
	}: NativeRowChange): void => {
		if (isPreviousFinished) {
			this.#history.complete()
		} else {
			this.#history.update(previousPosition, 0)
		}

		this.#listRequest += 1
		const entry = this.#queue.playEntry(entryId)
		if (entry) {
			this.lastTrackId = isExternalTrackId(entry.trackId) ? null : entry.trackId
			this.#beginHistory(entry)
			if (this.#radio.enabled) {
				void this.#refillRadio(entry.trackId)
			}
		}
	}

	#beginHistory(entry: QueueEntry | null): void {
		const external = entry ? this.#externalTracks.get(entry.trackId) : undefined
		this.#history.begin(entry?.trackId ?? null, external && createHistorySnapshot(external))
	}

	#listenForDeletedTracks(): () => void {
		return onDatabaseChange((changes) => {
			const deletedTrackIds = new Set<number>()
			for (const change of changes) {
				if (change.storeName === 'tracks' && change.operation === 'delete') {
					deletedTrackIds.add(change.key)
				}
			}

			if (deletedTrackIds.size === 0) {
				return
			}

			if (!this.#queue.removeTracks(deletedTrackIds)) {
				return
			}

			const next = this.#queue.current
			if (next === null) {
				this.lastTrackId = null
				this.#controller.abort()
			} else {
				this.#beginEntryPlayback(next)
			}
		})
	}

	#createPlaybackController() {
		const trackLoader: TrackLoader = async (trackId, reason) => {
			const track =
				this.#externalTracks.get(trackId) ??
				(isExternalTrackId(trackId) ? undefined : await getLibraryValue('tracks', trackId))
			if (!track) {
				return { status: 'error' }
			}

			const videoId = getYouTubeVideoId(track)
			if (videoId && !hasStoredAudio(track)) {
				// Direct audio urls are not consistently playable inside WebViews,
				// the embedded YouTube player is.
				// Streaming is a feature of the desktop app, the website plays local files only.
				return isDesktopApp() && navigator.onLine
					? {
							status: 'youtube',
							videoId,
							duration: track.duration,
							loadAudio: () => getStreamAudio(videoId),
						}
					: { status: 'error' }
			}

			const result = await resolveTrackFile({
				directoryId: track.directory,
				entity: track.file,
				// Preload should stay silent
				askPermission: reason === 'load',
			})

			return {
				...result,
				duration: track.duration,
				codec: track.format?.codec ?? '',
			}
		}

		return new PlaybackController(this.#graph, {
			trackLoader,
			onTrackEnded: this.#handleTrackEnded,
			onError: this.#handleError,
			onEqualizerUnavailable: this.#handleEqualizerUnavailable,
			isGaplessEnabled: () => this.gaplessPlaybackEnabled,
		})
	}

	#setupVolumeEffect(): void {
		$effect(() => {
			const graphInitialized = this.#graph.initialized
			const muted = this.muted

			// Humans perceive volume logarithmically, so match that perception.
			const k = 0.5
			const volume = (this.volume / 100) ** k

			untrack(() => {
				if (graphInitialized) {
					this.#graph.setVolume(muted ? 0 : volume)
				}
				this.#controller.setVolume(muted ? 0 : volume * 100)
			})
		})
	}

	#setupEqualizerEffect(): void {
		$effect(() => {
			const { settings } = this.equalizer

			untrack(() => {
				this.#graph.setEqualizer(settings)
				this.#controller.setEqualizer(settings)
			})
		})
	}

	#handleEqualizerUnavailable = (): void => {
		snackbar({ id: 'equalizer-unavailable', message: m.equalizerUnavailable() })
	}

	#setupPlaybackRateEffect(): void {
		const updatePlaybackRate = debounce((rate: number, preservePitch: boolean) => {
			this.#controller.setPlaybackRate(rate, preservePitch)
		}, 200)

		$effect(() => {
			const rate = this.playbackRate
			// With gapless playback enabled we don't support pitch option.
			const preservePitch = this.preservePitch && !this.gaplessPlaybackEnabled

			untrack(() => {
				updatePlaybackRate(rate, preservePitch)
			})
		})
	}

	#setupPreloadEffect(): void {
		$effect(() => {
			const duration = this.#controller.duration
			const current = this.currentTime
			const remaining = duration - current

			if (duration <= 0 || remaining > PRE_BUFFER_THRESHOLD_SECONDS) {
				return
			}

			const upNext = this.#trackEndPlan.nextTrackId

			untrack(() => {
				if (upNext === null) {
					this.#controller.abortNext()
				} else {
					void this.#controller.preloadNext(upNext)
					void this.#prefetchStreamAudio(upNext)
				}
			})
		})
	}

	/** Without it, the equalizer would set in only once the audio of the next song arrived. */
	async #prefetchStreamAudio(trackId: number): Promise<void> {
		const isNeeded = this.equalizer.settings !== null && !canEqualizeStreams()
		if (!isNeeded || this.#prefetchedTrackId === trackId) {
			return
		}

		this.#prefetchedTrackId = trackId
		try {
			const track =
				this.#externalTracks.get(trackId) ?? (await getLibraryValue('tracks', trackId))
			const videoId = track && getYouTubeVideoId(track)
			if (videoId && !hasStoredAudio(track) && isDesktopApp() && navigator.onLine) {
				await getStreamAudio(videoId)
			}
		} catch (error) {
			console.warn('Failed to fetch the next song for the equalizer', error)
		}
	}

	/** Reads the next track early, so that its details appear together with its audio. */
	#setupUpNextEffect(): void {
		$effect(() => {
			const upNext = this.#trackEndPlan.nextTrackId
			if (upNext !== null && !isExternalTrackId(upNext)) {
				untrack(() => void preloadLibraryValue('tracks', upNext))
			}
		})
	}

	/** Resolves streamed tracks, which have no database record. */
	getExternalTrack = (id: number): ExternalTrack | undefined => this.#externalTracks.get(id)

	#handleTrackEnded = () => {
		this.#history.complete()

		const plan = this.#trackEndPlan
		const song = this.activeTrack && toDiscoverySong(this.activeTrack)
		const isQueueExhausted = plan.action === 'advance' && plan.nextTrackId === null
		if (isQueueExhausted && this.#radio.enabled && song) {
			void this.#playNextRadioSong(song)

			return
		}

		if (plan.action === 'pause') {
			this.pause()
			return
		}

		const next =
			plan.action === 'repeat-current' ? this.#queue.current : this.#queue.advance(plan.loop)

		if (!next) {
			this.pause()
			return
		}

		this.#beginEntryPlayback(next, { gapless: true })
	}

	/** Starts the current row, or explicitly activates the first queued row when idle. */
	play = (): void => {
		if (this.#activeExternalTrack && !navigator.onLine) {
			this.#showError(m.discoveryOfflineMessage())

			return
		}

		const current = this.#queue.current
		if (current !== null) {
			void this.#controller.play(current.trackId)

			return
		}

		this.#beginEntryPlayback(this.#queue.advance(false))
	}

	pause = (): void => {
		this.#controller.pause()
	}

	seek = (time: number): void => {
		this.#controller.seek(time)
		this.#ms?.updatePosition(time)
		this.#discordPresence.publish(time)
	}

	/**
	 * Starts a fresh playback/history session for a selected row. Null is a queue
	 * navigation no-op, so the existing session remains untouched.
	 */
	#beginEntryPlayback = (
		entry: QueueEntry | null,
		{
			isSteppingBack = false,
			...options
		}: { gapless?: boolean; isSteppingBack?: boolean } = {},
	): void => {
		this.#listRequest += 1
		if (entry === null) {
			return
		}

		this.#isSteppingBack = isSteppingBack
		const { trackId } = entry
		this.lastTrackId = isExternalTrackId(trackId) ? null : trackId
		this.#beginHistory(entry)
		void this.#controller.play(trackId, { ...options, fromBeginning: true })
		if (this.#radio.enabled) {
			void this.#refillRadio(trackId)
		}
	}

	/** Refills the queue before its visible tail runs dry. */
	#refillRadio = async (trackId: number): Promise<void> => {
		try {
			const track =
				this.#externalTracks.get(trackId) ?? (await getLibraryValue('tracks', trackId))
			const song = track && toDiscoverySong(track)
			if (song) {
				await this.#radio.prefetch(song)
			}
		} catch (error) {
			// The current song keeps playing without recommendations.
			console.warn('Failed to load radio recommendations', error)
		}
	}

	playNext = (): void => {
		this.#beginEntryPlayback(this.#queue.advance(true))
	}

	playPrev = (): void => {
		if (this.#isPastRestartThreshold) {
			this.#beginEntryPlayback(this.#queue.current)

			return
		}

		this.#beginEntryPlayback(this.#queue.stepBack(true), { isSteppingBack: true })
	}

	/**
	 * Replaces the source queue and starts its selected row. An empty list is a
	 * no-op, preserving the current queue and audio.
	 */
	playFrom = (start: number | 'shuffle', list: readonly number[], origin?: QueueOrigin): void => {
		if (list.length === 0) {
			return
		}

		// An explicit playlist/album/artist selection owns playback until it ends.
		// Do not let an earlier Discovery Radio session append unrelated tracks.
		this.#listRequest += 1
		this.#radio.stop()
		this.#beginEntryPlayback(this.#queue.setSource(list, start, origin))
	}

	playQueueEntry = (entryId: number): void => {
		this.#beginEntryPlayback(this.#queue.playEntry(entryId))
	}

	/** Plays a track id wherever it lives: jumps in the source queue, else starts fresh. */
	playTrackId = (id: number): void => {
		this.#beginEntryPlayback(this.#queue.playTrackId(id))
	}

	/** Streams a song and continues with similar ones once the queue is empty. */
	playDiscoverySong = (song: DiscoverySong): void => {
		if (!(hasOnlineCatalog() && navigator.onLine)) {
			return
		}

		this.#listRequest += 1
		this.#radio.start(song)
		this.#streamSong(song)
	}

	/**
	 * Plays a list of songs, e.g. an online album. Downloaded ones play from the device, the
	 * others are streamed. Returns false when nothing of the list can be played right now.
	 */
	playDiscoverySongs = async (
		songs: readonly DiscoverySong[],
		start: number | 'shuffle',
		origin?: QueueOrigin,
	): Promise<boolean> => {
		if (!hasOnlineCatalog()) {
			return false
		}

		this.#listRequest += 1
		const request = this.#listRequest
		const states = await getDiscoveryTrackStates(songs.map((song) => song.videoId))
		if (request !== this.#listRequest) {
			return true
		}

		const startSong = start === 'shuffle' ? undefined : songs[start]
		const playable = this.#getPlayableSongs(songs, states, startSong)
		const startIndex = startSong ? playable.indexOf(startSong) : -1
		if (playable.length === 0 || (startSong && startIndex < 0)) {
			return false
		}

		this.playFrom(
			startSong ? startIndex : 'shuffle',
			this.#getPlaybackIds(playable, states),
			origin,
		)

		return true
	}

	/** Songs that are downloaded or can be streamed. Unavailable ones are only tried on demand. */
	#getPlayableSongs(
		songs: readonly DiscoverySong[],
		states: DiscoveryTrackStates,
		startSong?: DiscoverySong,
	): DiscoverySong[] {
		const isOnline = navigator.onLine

		return songs.filter(
			(song) =>
				states.get(song.videoId)?.isDownloaded ||
				(isOnline && (!song.isUnavailable || song === startSong)),
		)
	}

	#getPlaybackIds(songs: readonly DiscoverySong[], states: DiscoveryTrackStates): number[] {
		const getStoredId = ({ videoId }: DiscoverySong): number | undefined => {
			const state = states.get(videoId)

			return state?.isDownloaded ? state.trackId : undefined
		}
		const streamedIds = this.#externalTracks
			.register(songs.filter((song) => getStoredId(song) === undefined))
			.values()

		return songs
			.map((song) => getStoredId(song) ?? streamedIds.next().value)
			.filter((id) => id !== undefined)
	}

	/** Like `playDiscoverySongs`, but keeps what is playing. */
	queueDiscoverySongs = async (
		songs: readonly DiscoverySong[],
		position: 'next' | 'last',
	): Promise<boolean> => {
		if (!hasOnlineCatalog()) {
			return false
		}

		const states = await getDiscoveryTrackStates(songs.map((song) => song.videoId))
		const playable = this.#getPlayableSongs(songs, states)
		if (playable.length === 0) {
			return false
		}

		this.#queue.enqueue(this.#getPlaybackIds(playable, states), position)

		return true
	}

	/** Queues a streamed song, it is not saved to the library. */
	queueDiscoverySong = (song: DiscoverySong, position: 'next' | 'last'): void => {
		if (!hasOnlineCatalog()) {
			return
		}

		this.#queue.enqueue(this.#externalTracks.register([song]), position)
	}

	#streamSong = (song: DiscoverySong): void => {
		this.#beginEntryPlayback(this.#queue.setSource(this.#externalTracks.register([song]), 0))
	}

	#playNextRadioSong = async (current: DiscoverySong): Promise<void> => {
		const next = await this.#radio.findNext(current)
		if (next === 'stale') {
			return
		}

		// Something might have been queued during the search.
		const queued = this.#queue.advance(false)
		if (queued) {
			this.#beginEntryPlayback(queued)
		} else if (next) {
			this.#streamSong(next)
		} else {
			this.pause()
		}
	}

	togglePlay = (): void => {
		if (this.playing) {
			this.pause()
		} else {
			this.play()
		}
	}

	toggleRepeat = (): void => {
		let { repeat } = this

		if (repeat === 'none') {
			repeat = 'all'
		} else if (repeat === 'all') {
			repeat = 'one'
		} else {
			repeat = 'none'
		}

		this.repeat = repeat
	}

	#handleError = (reason: FileLoadFailReason, failedName?: string): void => {
		const name = truncate(failedName ?? this.activeTrack?.name ?? m.unknown(), 30)
		const errorMap = {
			'not-found': m.playerAudioErrorNotFound,
			'permission-denied': isAndroidApp()
				? m.androidAudioPermissionDenied
				: m.playerAudioErrorPermissionDenied,
			error: m.playerAudioErrorLoadError,
		} as const

		const message = errorMap[reason]({ name })
		if (navigator.onLine || this.#native) {
			this.#showError(message)
			this.#skipFailedStream()
		} else {
			void this.#continueOffline(message)
		}
	}

	#showError(message: string): void {
		snackbar({ id: 'failed-to-load-audio', message, duration: 10_000 })
	}

	/** A song removed from YouTube must not end a playlist, a broken connection should. */
	#skipFailedStream(): void {
		this.#failedStreams += 1
		if (
			this.#isStreaming &&
			isDesktopApp() &&
			navigator.onLine &&
			this.#failedStreams < MAX_FAILED_STREAMS &&
			this.#queue.peekNext(false) !== null
		) {
			this.#beginEntryPlayback(this.#queue.advance(false))
		}
	}

	/**
	 * Without a connection only songs on the device can play, so a list that contains others goes
	 * on with the next of these, in the direction the listener was going.
	 */
	async #continueOffline(message: string): Promise<void> {
		const request = this.#listRequest
		const tracks = await getLibraryIndex('tracks')
		if (request !== this.#listRequest) {
			return
		}

		const isStored = (trackId: number | undefined): boolean =>
			trackId !== undefined && tracks.get(trackId)?.isMetadataOnly === false
		if (isStored(this.#queue.current?.trackId)) {
			this.#showError(message)

			return
		}

		this.#showError(m.discoveryOfflineMessage())

		if (this.#isSteppingBack) {
			let previous = this.#queue.stepBack(false)
			while (previous && !isStored(previous.trackId)) {
				previous = this.#queue.stepBack(false)
			}
			if (previous) {
				this.#beginEntryPlayback(previous)

				return
			}
		}

		const upcoming = (['manual', 'source'] as const).flatMap((layer) =>
			Array.from(
				{ length: this.#queue.count(layer) },
				(_, index) => this.#queue.itemAt(layer, index)?.trackId,
			),
		)
		const skipped = upcoming.findIndex(isStored)
		if (skipped < 0) {
			this.pause()

			return
		}

		for (let index = 0; index < skipped; index += 1) {
			this.#queue.advance(false)
		}
		this.#beginEntryPlayback(this.#queue.advance(false))
	}

	#setupPlayHistoryUpdateEffect(): void {
		$effect(() => {
			const currentTime = this.currentTime
			const duration = this.#controller.duration
			if (currentTime > 0) {
				this.#failedStreams = 0
			}
			untrack(() => this.#history.update(currentTime, duration))
		})
	}

	#pauseStreamsWhenOffline(): () => void {
		const handleOffline = () => {
			// The native player goes on with what it has loaded already.
			if (this.#isStreaming && !this.#native) {
				this.pause()
			}
		}
		window.addEventListener('offline', handleOffline)

		return () => window.removeEventListener('offline', handleOffline)
	}

	dispose(): void {
		this.#discordPresence.dispose()
		this.#removeDatabaseListener()
		this.#removeOfflineListener()
		this.#ms?.dispose()
		if (this.#native) {
			// Music goes on while the page is replaced.
			this.#native.dispose()
		} else {
			this.#controller.abort()
		}
		this.#graph.dispose()
	}
}
