import { formatArtists, formatNameOrUnknown } from '#lib/helpers/utils/text.ts'
import type { Track } from '#lib/library/types.ts'

type MediaSessionTrack = Pick<Track, 'name' | 'artists' | 'album'>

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

	constructor(player: PlayerImpl) {
		this.#player = player

		const ms = navigator.mediaSession
		if (!ms) {
			return
		}
		const setAction = ms.setActionHandler.bind(ms)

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
	}

	updatePosition(currentTime: number): void {
		if (!navigator.mediaSession) {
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
