import type { PlaybackOutput } from '#lib/audio/playback-controller.svelte.ts'
import {
	hasYouTubeFrame,
	publishYouTubeMetadata,
	usesWebKitNowPlaying,
} from '#lib/audio/youtube-now-playing.ts'
import type { Track } from '#lib/db/entities.ts'
import { isRejectedYouTubeArtworkUrl } from '#lib/helpers/utils/youtube-image.ts'
import { getSavedYouTubeVideoId, isMetadataOnlyTrack } from '#lib/library/discovery-tracks.ts'
import { isDesktopApp } from '#lib/platform/desktop.ts'
import {
	clearNativeMediaSession,
	listenNativeMediaControls,
	type NativeMediaAction,
	updateNativeMediaSession,
} from '#lib/platform/native-media-session.ts'
import type { NowPlaying } from './now-playing.ts'

type MediaSessionTrack = Pick<
	Track,
	'id' | 'uuid' | 'name' | 'artists' | 'album' | 'artworkUrl' | 'file'
> & { youtubeVideoId?: string }

/**
 * The video a track streams from, or nothing if it plays from a local file. A track that
 * was downloaded while it streams keeps its frame until it is played again.
 */
const getStreamedVideoId = (
	track: MediaSessionTrack,
	output: PlaybackOutput | undefined,
): string | undefined => {
	// The equalizer can move a streamed song into the page of the app.
	if (output === 'element' || output === 'graph') {
		return undefined
	}

	const videoId = track.youtubeVideoId ?? getSavedYouTubeVideoId(track)
	if (videoId === undefined) {
		return undefined
	}

	const isStreamed = track.youtubeVideoId !== undefined || isMetadataOnlyTrack(track)

	return isStreamed || hasYouTubeFrame(videoId) ? videoId : undefined
}

/** The system advances the position on its own, this corrects drift caused by buffering. */
const POSITION_REFRESH_INTERVAL_SECONDS = 5
const ARTWORK_SIZES = ['96x96', '128x128', '192x192', '256x256', '384x384', '512x512']

interface PlayerImpl {
	activeTrack: MediaSessionTrack | undefined
	nowPlaying: NowPlaying | undefined
	hasActiveEntry: boolean
	artworkSrc: string | undefined
	isArtworkCurrent: boolean
	output: PlaybackOutput | undefined
	playing: boolean
	loading: boolean
	currentTime: number
	duration: number
	playbackRate: number
	play: () => void
	pause: () => void
	seek: (time: number) => void
	playNext: () => void
	playPrev: () => void
}

/**
 * Prefers the resolved artwork (embedded or cached) over the metadata url, which can still
 * point at a video thumbnail after a real cover was found.
 */
const getCoverUrl = (player: PlayerImpl, track: MediaSessionTrack): string | undefined => {
	const url = (player.isArtworkCurrent && player.artworkSrc) || track.artworkUrl

	return url && !isRejectedYouTubeArtworkUrl(url) ? url : undefined
}

export const getWebKitCoverUrl = (
	artworkSrc: string | undefined,
	artworkUrl: string | undefined,
): string | undefined => {
	// A public url is loaded by the frame itself, a blob has to be copied into it.
	const source = artworkSrc?.startsWith('blob:')
		? artworkUrl || artworkSrc
		: artworkSrc || artworkUrl

	return source && !isRejectedYouTubeArtworkUrl(source) ? source : undefined
}

const setActionHandler = (
	session: MediaSession,
	action: MediaSessionAction,
	handler: MediaSessionActionHandler | null,
): void => {
	try {
		session.setActionHandler(action, handler)
	} catch {
		// Web views throw for actions they do not know.
	}
}

export class MediaSessionController {
	#player: PlayerImpl
	#removeNativeListener: (() => void) | undefined
	#removeFrameListener: (() => void) | undefined
	#disposed = false

	constructor(player: PlayerImpl) {
		this.#player = player

		// Native media controls are independent of the browser Media Session API.
		const handleAction = (action: NativeMediaAction) => {
			switch (action.action) {
				case 'play':
					player.play()
					break
				case 'pause':
				case 'stop':
					player.pause()
					break
				case 'toggle':
					if (player.playing) {
						player.pause()
					} else {
						player.play()
					}
					break
				case 'next':
					player.playNext()
					break
				case 'previous':
					player.playPrev()
					break
				case 'seekBy':
					if (typeof action.seconds === 'number') {
						player.seek(
							Math.max(
								0,
								Math.min(player.duration, player.currentTime + action.seconds),
							),
						)
					}
					break
				case 'seekTo':
					if (typeof action.seconds === 'number') {
						player.seek(Math.max(0, Math.min(player.duration, action.seconds)))
					}
					break
			}
		}

		// Buttons on WebKit's YouTube-frame Now Playing card (macOS).
		if (typeof window !== 'undefined') {
			const onFrameAction = (event: Event) =>
				handleAction((event as CustomEvent<NativeMediaAction>).detail)
			window.addEventListener('adi-media-action', onFrameAction)
			this.#removeFrameListener = () =>
				window.removeEventListener('adi-media-action', onFrameAction)
		}

		void listenNativeMediaControls(handleAction)
			.then((unlisten) => {
				if (this.#disposed) {
					unlisten?.()
				} else {
					this.#removeNativeListener = unlisten
				}
			})
			.catch(() => {})

		const ms = typeof navigator === 'undefined' ? undefined : navigator.mediaSession
		if (ms) {
			this.#setupWebSession(ms)
		}
		if (isDesktopApp()) {
			this.#setupNativeSession()
		}
	}

	/**
	 * Describes the sound this page itself produces. The desktop app needs it as well: its
	 * web view announces every playing `<audio>` element to the system, under the title of
	 * the current page unless there is metadata.
	 */
	#setupWebSession(ms: MediaSession): void {
		const player = this.#player
		// A streamed song plays in the frame of YouTube, which has a session of its own.
		const isPlayedHere = $derived(
			!(
				isDesktopApp() &&
				player.activeTrack &&
				getStreamedVideoId(player.activeTrack, player.output)
			),
		)

		$effect(() => {
			if (!isPlayedHere) {
				return
			}

			const actions: [MediaSessionAction, MediaSessionActionHandler][] = [
				['play', () => player.play()],
				['pause', () => player.pause()],
				['nexttrack', () => player.playNext()],
				['previoustrack', () => player.playPrev()],
				[
					'seekbackward',
					({ seekOffset }) =>
						player.seek(Math.max(player.currentTime - (seekOffset ?? 10), 0)),
				],
				[
					'seekforward',
					({ seekOffset }) =>
						player.seek(
							Math.min(player.currentTime + (seekOffset ?? 10), player.duration),
						),
				],
				[
					'seekto',
					({ seekTime }) => {
						if (seekTime !== undefined) {
							player.seek(seekTime)
						}
					},
				],
			]
			for (const [action, handler] of actions) {
				setActionHandler(ms, action, handler)
			}

			return () => {
				for (const [action] of actions) {
					setActionHandler(ms, action, null)
				}
			}
		})

		$effect(() => {
			if (isPlayedHere) {
				ms.playbackState = player.playing ? 'playing' : 'paused'
			} else {
				ms.playbackState = 'none'
			}
		})

		$effect(() => {
			const { duration } = player
			if (duration > 0 && isPlayedHere) {
				this.#updateWebPosition(untrack(() => player.currentTime))
			}
		})

		$effect(() => {
			const { activeTrack: track, nowPlaying } = player
			if (!(track && nowPlaying)) {
				// Keep the last song while the details of the next one are read.
				if (!player.hasActiveEntry) {
					ms.metadata = null
				}
				return
			}
			if (!isPlayedHere) {
				ms.metadata = null
				return
			}

			const src =
				getCoverUrl(player, track) ??
				new URL('/icons/adi-music-512.png', location.origin).href
			ms.metadata = new MediaMetadata({
				title: nowPlaying.title,
				artist: nowPlaying.artist,
				album: nowPlaying.album,
				artwork: ARTWORK_SIZES.map((sizes) => ({ src, sizes })),
			})
		})
	}

	/** Publishes to the Now Playing center of macOS, the media controls of Windows, and MPRIS. */
	#setupNativeSession(): void {
		const player = this.#player
		const positionBucket = $derived(
			Math.floor(player.currentTime / POSITION_REFRESH_INTERVAL_SECONDS),
		)
		$effect(() => {
			void [player.playing, player.loading, player.duration, player.output, positionBucket]
			void [player.activeTrack, player.nowPlaying, player.hasActiveEntry]
			void [player.artworkSrc, player.isArtworkCurrent]
			untrack(() => this.#publishNative(player.currentTime))
		})
	}

	#publishNative(positionSeconds: number): void {
		if (this.#disposed || !isDesktopApp()) {
			return
		}

		const player = this.#player
		const { activeTrack: track, nowPlaying } = player
		if (!(track && nowPlaying)) {
			// Keep the last song while the details of the next one are read.
			if (!player.hasActiveEntry) {
				void clearNativeMediaSession().catch(() => {})
			}
			return
		}

		if (usesWebKitNowPlaying() && !this.#needsNativeCard(track, nowPlaying)) {
			return
		}

		updateNativeMediaSession(
			{
				title: nowPlaying.title,
				artist: nowPlaying.artist,
				album: nowPlaying.album,
				durationSeconds: player.duration,
				positionSeconds,
				playing: player.playing,
			},
			getCoverUrl(player, track),
			String(track.id),
		).catch(() => {})
	}

	/**
	 * On macOS, WebKit shows a card of its own for a video or an `<audio>` element, next to
	 * which a native one would be a duplicate. Sound of the audio graph has no such card.
	 */
	#needsNativeCard(track: MediaSessionTrack, nowPlaying: NowPlaying): boolean {
		const player = this.#player
		const videoId = getStreamedVideoId(track, player.output)
		if (videoId !== undefined) {
			publishYouTubeMetadata(videoId, {
				title: nowPlaying.title,
				artist: nowPlaying.artist,
				album: nowPlaying.album ?? '',
				artwork: getWebKitCoverUrl(
					player.isArtworkCurrent ? player.artworkSrc : undefined,
					track.artworkUrl,
				),
			})
		}

		if (videoId !== undefined || player.output === 'element') {
			void clearNativeMediaSession().catch(() => {})
			return false
		}

		return player.output === 'graph'
	}

	dispose(): void {
		this.#disposed = true
		this.#removeNativeListener?.()
		this.#removeNativeListener = undefined
		this.#removeFrameListener?.()
		void clearNativeMediaSession().catch(() => {})
	}

	updatePosition(currentTime: number): void {
		this.#updateWebPosition(currentTime)
		this.#publishNative(currentTime)
	}

	#updateWebPosition(currentTime: number): void {
		const { duration, playbackRate } = this.#player
		if (typeof navigator === 'undefined' || !navigator.mediaSession || duration <= 0) {
			return
		}

		try {
			navigator.mediaSession.setPositionState({
				duration,
				playbackRate,
				position: Math.min(currentTime, duration),
			})
		} catch {
			// Some embedded browsers expose Media Session but not position state.
		}
	}
}
