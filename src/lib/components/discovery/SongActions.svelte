<script lang="ts">
	import IconButton from '#lib/components/IconButton.svelte'
	import type { DiscoverySong } from '#lib/discovery/song.ts'
	import { addSongToPlaylist, createSongMenuItems } from './song-menu-items.ts'
	import type { SongsController } from './songs-controller.svelte.ts'

	interface Props {
		song: DiscoverySong
		store: SongsController
	}

	const { song, store }: Props = $props()

	const dialogs = useDialogsStore()
	const menu = useMenu()

	const isFavorite = $derived(store.getLibraryState(song)?.isFavorite ?? false)
	const favoriteLabel = $derived(
		isFavorite ? m.trackRemoveFromFavorites() : m.trackAddToFavorites(),
	)

	const openMenu = (event: MouseEvent) => {
		menu.showFromEvent(event, createSongMenuItems(song, store, dialogs), {
			anchor: true,
			preferredAlignment: { horizontal: 'right', vertical: 'bottom' },
		})
	}
</script>

<IconButton
	icon={isFavorite ? 'favorite' : 'favoriteOutline'}
	tooltip={favoriteLabel}
	disabled={store.isBusy(song)}
	class={isFavorite ? 'text-primary!' : undefined}
	onclick={() => void store.toggleFavorite(song)}
/>
<IconButton
	icon="addPlaylist"
	tooltip={m.libraryAddToPlaylist()}
	class="hidden @lg:flex"
	disabled={store.isBusy(song)}
	onclick={() => void addSongToPlaylist(song, store, dialogs)}
/>
<IconButton icon="moreVertical" tooltip={m.moreOptions()} onclick={openMenu} />
