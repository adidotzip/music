import { formatArtists, formatNameOrUnknown } from '#lib/helpers/utils/text.ts'
import type { Track } from '#lib/library/types.ts'
import {
	clearNativeMediaSession,
	listenNativeMediaControls,
	updateNativeMediaSession,
} from './native-media-session.ts'

type MediaSessionTrack = Pick<Track, 'name' | 'artists' | 'album' | 'artworkUrl'>

interface PlayerImpl {
	activeTrack: MediaSessionTrack | undefined
	artworkSrc: string | undefined
	playing: boolean
	currentTime: number
	duration: number
	playbackRate: number
	play: () => void
	pause: () => void
	seek: (time: number) => void
	playNext: () => void
	playPrev: () => void
}

export class MediaSessionController {
	#player: PlayerImpl
	#removeNativeListener: (() => void) | undefined
	#disposed = false

	constructor(player: PlayerImpl) {
		this.#player = player

		const ms = typeof navigator !== 'undefined' ? navigator.mediaSession : undefined
		if (ms) {
			const setAction = ms.setActionHandler.bind(ms)
		void listenNativeMediaControls((action) => {
			switch (action.action) {
				case 'play':
					player.play()
					break
				case 'pause':
				case 'stop':
					player.pause()
					break
				case 'toggle':
					if (player.playing) player.pause()
					else player.play()
					break
				case 'next':
					player.playNext()
					break
				case 'previous':
					player.playPrev()
					break
				case 'seekBy':
					if (typeof action.seconds === 'number') {
						player.seek(Math.max(0, Math.min(player.duration, player.currentTime + action.seconds)))
					}
					break
				case 'seekTo':
					if (typeof action.seconds === 'number') {
						player.seek(Math.max(0, Math.min(player.duration, action.seconds)))
					}
					break
				}
			}).then((unlisten) => {
			if (this.#disposed) unlisten?.()
			else this.#removeNativeListener = unlisten
			}).catch(() => {})

			setAction('play', () => player.play())
			setAction('pause', () => player.pause())
			setAction('nexttrack', () => player.playNext())
			setAction('previoustrack', () => player.playPrev())
			setAction('seekbackward', (s) => {
			const offset = s.seekOffset ?? 10
			player.seek(Math.max(player.currentTime - offset, 0))
			})
			setAction('seekforward', (s) => {
			const offset = s.seekOffset ?? 10

			player.seek(Math.min(player.currentTime + offset, player.duration))
			})
			setAction('seekto', ({ seekTime }) => {
			if (seekTime != null) {
				player.seek(seekTime)
				}
			})

			$effect(() => {
				ms.playbackState = player.playing ? 'playing' : 'paused'
			})

			$effect(() => {
				const { duration } = player
				// setPositionState throws otherwise
				if (duration <= 0) {
					return
				}

				// We only want to update on every tick, to allow scrubbing, browser interpolates position itself.
				this.updatePosition(untrack(() => player.currentTime))
			})

			$effect(() => {
				const track = player.activeTrack
				if (!track) {
					ms.metadata = null
					return
				}

				const fallbackArtworkSrc = new URL('/icons/adi-music.svg', location.origin).toString()
				const artworkSrc = player.artworkSrc
				let isVideoThumbnail = false
				if (artworkSrc) {
					try {
						const host = new URL(artworkSrc, location.origin).hostname
						isVideoThumbnail = host === 'i.ytimg.com' || host.endsWith('.ytimg.com')
					} catch {
						// Invalid artwork URLs fall back to the app icon.
				}
				}
				const coverSrc = artworkSrc && !isVideoThumbnail ? artworkSrc : fallbackArtworkSrc
			ms.metadata = new MediaMetadata({
				title: track.name,
				artist: formatArtists(track.artists),
				album: formatNameOrUnknown(track.album),
				// Supply several standard sizes. macOS and Windows media surfaces
				// select the closest representation they can render.
				artwork: ['96x96', '128x128', '192x192', '256x256', '384x384', '512x512'].map(
					(sizes) => ({ src: coverSrc, sizes }),
				),
				})
			})

		$effect(() => {
			const track = player.activeTrack
			const artworkSrc = player.artworkSrc
			const playing = player.playing
			const currentTime = player.currentTime
			const duration = player.duration
			if (!track) {
				untrack(() => void clearNativeMediaSession().catch(() => {}))
				return
			}

			const artworkUrl = track.artworkUrl
			let isVideoThumbnail = false
			if (artworkUrl) {
				try {
					const host = new URL(artworkUrl).hostname
					isVideoThumbnail = host === 'i.ytimg.com' || host.endsWith('.ytimg.com')
				} catch {
					isVideoThumbnail = true
				}
			}

			untrack(() => {
				void updateNativeMediaSession(
					{
						title: track.name,
						artist: formatArtists(track.artists),
						album: formatNameOrUnknown(track.album),
						durationSeconds: duration,
						positionSeconds: currentTime,
						playing,
					},
					isVideoThumbnail ? undefined : artworkSrc,
				).catch(() => {})
			})
		})
	}

	dispose(): void {
		this.#disposed = true
		this.#removeNativeListener?.()
		this.#removeNativeListener = undefined
		void clearNativeMediaSession().catch(() => {})
	}

	updatePosition(currentTime: number): void {
		if (typeof navigator === 'undefined' || !navigator.mediaSession) {
			return
		}

		const { duration } = this.#player
		// setPositionState throws otherwise
		if (duration <= 0) {
			return
		}

		navigator.mediaSession.setPositionState({
			duration,
			playbackRate: this.#player.playbackRate,
			position: Math.min(currentTime, duration),
		})
	}
}
