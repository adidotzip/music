<script lang="ts">
	import { Button as NophButton } from 'noph-ui'
	import { resolve } from '$app/paths'
	import Icon, { type IconType } from '#lib/components/icon/Icon.svelte'
	import { FAVORITE_PLAYLIST_UUID, type LibraryStoreName } from '#lib/db/entities.ts'
	import { hasOnlineCatalog } from '#lib/platform/desktop.ts'
	import {
		DISCOVERY_CATEGORY_IDS,
		FOR_YOU_CATEGORY,
		getCategoryLabel,
	} from '../discovery/categories.ts'
	import { openDiscoveryWithCategory } from '../discovery/discovery-store.svelte.ts'

	interface Chip {
		label: string
		href: string
		icon?: IconType
		onclick?: () => void
	}

	const getLibraryHref = (slug: LibraryStoreName) =>
		resolve('/(app)/library/[[slug=libraryEntities]]', { slug })

	const chips: Chip[] = [
		{
			label: m.favorites(),
			icon: 'favorite',
			href: resolve('/(app)/library/[[slug=libraryEntities]]/[uuid]', {
				slug: 'playlists',
				uuid: FAVORITE_PLAYLIST_UUID,
			}),
		},
		{ label: m.playlists(), icon: 'playlist', href: getLibraryHref('playlists') },
		{ label: m.albums(), icon: 'album', href: getLibraryHref('albums') },
		{ label: m.artists(), icon: 'person', href: getLibraryHref('artists') },
		{ label: m.tracks(), icon: 'musicNote', href: getLibraryHref('tracks') },
		...(hasOnlineCatalog()
			? DISCOVERY_CATEGORY_IDS.filter((id) => id !== FOR_YOU_CATEGORY).map((id) => ({
					label: getCategoryLabel(id),
					href: resolve('/(app)/discovery'),
					onclick: () => openDiscoveryWithCategory(id),
				}))
			: []),
	]
</script>

<nav
	data-part="chips"
	aria-label={m.homeCategories()}
	class="chips -mx-4 flex gap-2 overflow-x-auto px-4 py-1"
>
	{#each chips as { label, href, icon, onclick } (label)}
		{#snippet start()}
			{#if icon}
				<Icon type={icon} class="size-5 text-primary" />
			{/if}
		{/snippet}
		<NophButton variant="tonal" size="s" {href} {onclick} start={icon ? start : undefined}>
			{label}
		</NophButton>
	{/each}
</nav>

<style lang="postcss">
	@reference '../../../app.css';

	.chips {
		--np-tonal-button-container-color: var(--color-surfaceContainerHigh);
		--np-tonal-button-label-text-color: var(--color-onSurface);
		scrollbar-width: none;
		overscroll-behavior-x: contain;
		scroll-padding-inline: --spacing(4);
	}

	.chips > :global(*) {
		flex-shrink: 0;
	}
</style>
