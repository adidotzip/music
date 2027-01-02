<script lang="ts">
	import { Button as NophButton } from 'noph-ui'
	import { resolve } from '$app/paths'
	import Icon, { type IconType } from '#lib/components/icon/Icon.svelte'
	import { FAVORITE_PLAYLIST_UUID, type LibraryStoreName } from '#lib/db/entities.ts'

	interface Chip {
		label: string
		href: string
		icon: IconType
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
	]
</script>

<nav
	data-part="chips"
	aria-label={m.library()}
	class="chips -mx-4 flex gap-2 overflow-x-auto px-4 py-1"
>
	{#each chips as { label, href, icon } (label)}
		{#snippet start()}
			<Icon type={icon} class="size-5 text-primary" />
		{/snippet}
		<NophButton variant="tonal" size="s" {href} {start}>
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
