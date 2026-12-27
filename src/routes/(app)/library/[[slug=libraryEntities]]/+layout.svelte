<script lang="ts" module>
	import { goto, snapshot } from '$app/navigation'
	import { resolve as resolveTyped } from '$app/paths'

	const resolve = resolveTyped as unknown as (...args: unknown[]) => string

	import { page } from '$app/state'
	import type { RouteId } from '$app/types'
	import AlbumsListContainer from '#lib/components/AlbumsListContainer.svelte'
	import ArtistListContainer from '#lib/components/ArtistListContainer.svelte'
	import Button from '#lib/components/Button.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import LibraryNavigation from '#lib/components/LibraryNavigation.svelte'
	import ListDetailsLayout from '#lib/components/ListDetailsLayout.svelte'
	import PlaylistListContainer from '#lib/components/playlists/PlaylistListContainer.svelte'
	import TracksListContainer from '#lib/components/tracks/TracksListContainer.svelte'
	import { createTrackRowsSource, trackIdRows } from '#lib/components/tracks/track-rows.svelte.ts'
	import { initPageQueries } from '#lib/db/query/page-query.svelte.ts'
	import { isMobile } from '#lib/helpers/utils/ua.ts'
	import { FAVORITE_PLAYLIST_ID } from '#lib/library/playlists-actions.ts'
	import { getPlaylistMenuItems } from '#lib/menu-actions/playlists.ts'
	import Search from './Search.svelte'
</script>

<script lang="ts">
	const { data, children } = $props()

	initPageQueries(() => data)

	const main = useMainStore()
	const dialogs = useDialogsStore()

	const itemsIds = $derived(data.itemsIdsQuery.value)
	const sl¶»§q«^