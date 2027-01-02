import type { DialogsStore } from '#lib/components/global-dialogs/store.svelte.ts'
import type { MenuActionItem, MenuItem } from '#lib/components/menu/types.ts'
import { type DiscoverySong, getSongArtists } from '#lib/discovery/song.ts'
import { hasOnlineCatalog } from '#lib/platform/desktop.ts'
import { openOnlineArtist } from './catalog-navigation.ts'
import type { SongsController } from './songs-controller.svelte.ts'

const addSongToPlaylist = async (
	song: DiscoverySong,
	store: SongsController,
	dialogs: DialogsStore,
): Promise<void> => {
	const trackId = await store.saveForPlaylist(song)
	if (trackId !== undefined) {
		dialogs.openDialog('addToPlaylist', [trackId])
	}
}

/** Ways of playing a whole list without replacing what is playing. */
export const getQueueMenuItems = (
	songs: readonly DiscoverySong[],
	title: string,
	store: SongsController,
): MenuActionItem[] => [
	{ label: m.playerPlayNext(), action: () => void store.enqueueList(songs, title, 'next') },
	{ label: m.playerAddToQueue(), action: () => void store.enqueueList(songs, title, 'last') },
]

export const createSongMenuItems = (
	song: DiscoverySong,
	store: SongsController,
	dialogs: DialogsStore,
	/** The heart is next to the menu already. */
	{ hasFavoriteButton = false } = {},
): MenuItem[] => {
	const state = store.getLibraryState(song)
	const [artist] = getSongArtists(song)

	return [
		{ label: m.playerPlayNext(), action: () => store.enqueue(song, 'next') },
		...(hasFavoriteButton
			? []
			: [
					{
						label: state?.isFavorite
							? m.trackRemoveFromFavorites()
							: m.trackAddToFavorites(),
						action: () => void store.toggleFavorite(song),
					},
				]),
		{
			label: m.libraryAddToPlaylist(),
			action: () => void addSongToPlaylist(song, store, dialogs),
		},
		...(state?.isDownloaded || !hasOnlineCatalog()
			? []
			: [{ label: m.youtubeTrackDownload(), action: () => void store.download(song) }]),
		...(artist
			? [{ label: m.trackViewArtist(), action: () => void openOnlineArtist(artist) }]
			: []),
		{
			label: m.more(),
			items: [
				{ label: m.playerAddToQueue(), action: () => store.enqueue(song, 'last') },
				{
					label: m.discoveryRefreshMetadata(),
					action: () => void store.refreshMetadata(song),
				},
				{ label: m.discoveryNotInterested(), action: () => void store.dismiss(song) },
			],
		},
	]
}
