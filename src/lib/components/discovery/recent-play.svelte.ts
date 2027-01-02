import { songFromSnapshot } from '#lib/discovery/song.ts'
import {
	createManagedArtwork,
	getTrackManagedArtworkSource,
} from '#lib/library/artwork/managed-artwork.svelte.ts'
import { formatArtists } from '#lib/library/format.ts'
import type { RecentPlay } from '#lib/library/play-history-actions.ts'
import { getYouTubeVideoId } from '#lib/stores/player/external-tracks.ts'

export interface RecentPlayView {
	readonly title: string
	readonly artist: string
	readonly image: string
	readonly isActive: boolean
	readonly isPlaying: boolean
	play: () => void
}

/**
 * How an entry of the history looks and plays, no matter whether it is a song of the library
 * or was streamed. Library songs continue with the others in `getTrackIds`.
 * Must be called while a component initializes.
 */
export const createRecentPlay = (
	getPlay: () => RecentPlay,
	getTrackIds: () => readonly number[] = () => [],
): RecentPlayView => {
	const player = usePlayer()
	const track = $derived(getPlay().track)
	const snapshot = $derived(getPlay().entry.snapshot)
	const storedArtwork = createManagedArtwork(() => getTrackManagedArtworkSource(track, 'medium'))
	const isActive = $derived.by(() => {
		const { activeTrack } = player
		if (!activeTrack) {
			return false
		}

		return track
			? activeTrack.id === track.id
			: snapshot?.youtubeVideoId !== undefined &&
					getYouTubeVideoId(activeTrack) === snapshot.youtubeVideoId
	})

	return {
		get title() {
			return track?.name ?? snapshot?.name ?? ''
		},
		get artist() {
			return track ? formatArtists(track.artists) : (snapshot?.artist ?? '')
		},
		get image() {
			return storedArtwork() ?? track?.artworkUrl ?? snapshot?.artworkUrl ?? ''
		},
		get isActive() {
			return isActive
		},
		get isPlaying() {
			return isActive && player.playing
		},
		play: () => {
			if (isActive) {
				player.togglePlay()

				return
			}

			if (track) {
				const ids = getTrackIds()
				const index = ids.indexOf(track.id)
				if (index < 0) {
					player.playFrom(0, [track.id])
				} else {
					player.playFrom(index, ids)
				}

				return
			}

			const song = snapshot && songFromSnapshot(snapshot)
			if (!song) {
				return
			}

			if (navigator.onLine) {
				player.playDiscoverySong(song)
			} else {
				snackbar({ id: 'recent-play-offline', message: m.discoveryOfflineMessage() })
			}
		},
	}
}
