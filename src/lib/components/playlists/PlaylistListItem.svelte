<script lang="ts" module>
	import type { Playlist } from '#lib/db/entities.ts'
	import { createLibraryValueQuery } from '#lib/library/get/value-queries.ts'
	import { FAVORITE_PLAYLIST_ID } from '#lib/library/playlists-actions.ts'
	import type { IconType } from '../icon/Icon.svelte'
	import Icon from '../icon/Icon.svelte'
	import ListItem from '../ListItem.svelte'
	import MenuButton from '../MenuButton.svelte'
	import type { MenuItem } from '../menu/types.ts'

	export type MenuItemsSelector = (playlist: Playlist) => MenuItem[]
	export type MenuItemsConfig =
		| {
				disabled?: (playlist: Playlist) => boolean
				items: MenuItemsSelector
		  }
		| MenuItemsSelector
</script>

<script lang="ts">
	interface Props {
		playlistId: number
		style?: string
		rowIndex: number
		active?: boolean
		class?: ClassValue
		icon?: Snippet<[Playlist]> | IconType
		menuItems?: MenuItemsConfig
		onclick?: (playlist: Playlist) => void
	}

	const {
		playlistId,
		style,
		active,
		class: className,
		onclick,
		icon,
		rowIndex,
		menuItems,
	}: Props = $props()

	let brokenCover = $state('')

	const query = createLibraryValueQuery(
		() => 'playlists',
		() => playlistId,
	)
	const playlist = $derived(query.value)

	const menuItemsWithItem = $derived.by(() => {
		if (!(playlist && menuItems)) {
			return undefined
		}

		if (typeof menuItems === 'object') {
			return menuItems.disabled?.(playlist) ? undefined : () => menuItems.items(playlist)
		}

		return () => menuItems(playlist)
	})

	const fallbackIcon = () => (playlistId === FAVORITE_PLAYLIST_ID ? 'favorite' : 'playlist')
</script>

<ListItem
	{style}
	tabindex={-1}
	class={['h-14 text-left', active && 'bg-onSurfaceVariant/10 text-onSurfaceVariant', className]}
	ariaLabel={playlist?.name ?? ''}
	{rowIndex}
	onclick={() => {
		invariant(playlist)
		onclick?.(playlist)
	}}
>
	<div role="cell" class="track-item min-w-0 grow items-center gap-5">
		{#if typeof icon === 'function'}
			{#if playlist}
				{@render icon(playlist)}
			{/if}
		{:else}
			{const cover = $derived(playlist?.source?.artworkUrl)}
			<div
				class="grid size-10 place-items-center overflow-hidden rounded-xl bg-surfaceContainerHigh text-onSurfaceVariant"
			>
				{#if cover && cover !== brokenCover && !icon}
					<img
						src={cover}
						alt=""
						loading="lazy"
						class="size-full object-cover"
						onerror={() => (brokenCover = cover)}
					>
				{:else}
					<Icon type={icon ?? fallbackIcon()} />
				{/if}
			</div>
		{/if}

		{#if query.loading}
			<div>
				<div class="h-2 rounded-xs bg-onSurface/10"></div>
			</div>
		{:else if query.error}
			<div class="truncate text-error">{m.errorUnexpected()}</div>
		{:else if playlist}
			<div class="truncate">
				{playlist.name}
			</div>
		{/if}
	</div>

	<MenuButton tabindex={-1} menuItems={menuItemsWithItem} />
</ListItem>

<style>
	.track-item {
		--grid-cols: auto minmax(0, 1fr);
		display: grid;
		grid-template-columns: var(--grid-cols);
	}
</style>
