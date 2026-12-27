import { formatArtists, formatNameOrUnknown } from '#lib/helpers/utils/text.ts'
import type { Track } from '#lib/library/types.ts'
import {
	clearNativeMediaSession,
	listenNativeMediaControls,
	updateNativeMediaSession,
} from './native-media-session.ts'

type MediaSessionTrack = Pick<Track, 'id' | 'name' | 'artists' | 'album' | 'artworkUrl'>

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

		// Native media controls are independent of the browser Media Session API.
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
								Math.min(player.duration, player.currentTime + action.seconds)¶»§q«^