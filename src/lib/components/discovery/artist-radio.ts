import type { DiscoverySong } from '#lib/discovery/song.ts'
import type { SongsController } from './songs-controller.svelte.ts'

/** Plays the best known song and continues with similar ones. Undefined when nothing streams. */
export const getRadioStarter = (
	songs: readonly DiscoverySong[],
	store: SongsController,
): (() => void) | undefined => {
	const song = songs.find(({ isUnavailable }) => !isUnavailable)

	return song && (() => void store.play(song))
}
