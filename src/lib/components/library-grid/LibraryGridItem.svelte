<script lang="ts" module>
	import { goto } from '$app/navigation'
	import { resolve as resolveTyped } from '$app/paths'

	const resolve = resolveTyped as unknown as (...args: unknown[]) => string

	import { page } from '$app/state'
	import type { RouteId } from '$app/types'
	import { ripple } from '#lib/attachments/ripple.ts'
	import {
		createManagedArtwork,
		getAlbumManagedArtworkSource,
	} from '#lib/helpers/create-managed-artwork.svelte.ts'
	import { dbGetAlbumTracksIdsByName, dbGetArtistTracksIdsByName } from '#lib/library/get/ids.ts'
	import type { AlbumData, ArtistData } from '#lib/library/get/value.ts'
	import { createLibraryValueQuery } from '#lib/library/get/value-queries.ts'
	import AnimatedArtwork from '../AnimatedArtwork.svelte'
	import Artwork from '../Artwork.svelte'

	export type LibraryGridItemType = 'albums' | 'artists'

	export type LibraryGridItemValue<Type extends LibraryGridItemType> = {
		albums: AlbumData
		artists: ArtistData
	}[Type]

	export interface LibraryItemGridItemProps<Type extends LibraryGridItemType> {
		itemId: number
		type: Type
		class: ClassValue
		style: string
		children: Snippet<[LibraryGridItemValue<Type>]>
	}
</script>

<script lang="ts" generics="Type extends LibraryGridItemType">
	const {
		type,
		itemId,
		class: className,
		children,
		...props
	}: LibraryItemGridItemProps<Type> = $props()

	const menu = useMenu()
	const dialogs = useDialogsStore()
	const player = usePlayer()

	const query = createLibraryValueQuery(
		() =>¶»§q«^