<script lang="ts">
	import { NavigationRail, NavigationRailItem } from 'noph-ui'
	import { resolve } from '$app/paths'
	import type { LibraryStoreName } from '#lib/db/entities.ts'
	import { hasOnlineCatalog } from '#lib/platform/desktop.ts'
	import { isMobile } from '#lib/platform/ua.ts'
	import IconButton from './IconButton.svelte'
	import type { IconType } from './icon/Icon.svelte'
	import Icon from './icon/Icon.svelte'
	import type { LayoutMode } from './ListDetailsLayout.svelte'

	type NavigationSlug = LibraryStoreName | 'home' | 'discovery'

	interface Props {
		class?: ClassValue
		activeSlug: NavigationSlug
		layoutMode: LayoutMode
		isWideLayout: boolean
	}

	interface NavItem {
		slug: NavigationSlug
		title: string
		icon: IconType
	}

	const props: Props = $props()
	const main = useMainStore()
	const isHandHeldDevice = isMobile()
	const isCatalogAvailable = hasOnlineCatalog()
	let isOnline = $state(typeof navigator === 'undefined' ? true : navigator.onLine)

	const getHref = (slug: NavigationSlug): string => {
		if (slug === 'home') {
			return resolve('/(app)/home')
		}

		return slug === 'discovery'
			? resolve('/(app)/discovery')
			: resolve('/(app)/library/[[slug=libraryEntities]]', { slug })
	}

	const navItems: NavItem[] = $derived([
		{ slug: 'home', title: m.navigationHome(), icon: 'homeOutline' },
		{ slug: 'tracks', title: m.tracks(), icon: 'musicNote' },
		{ slug: 'albums', title: m.albums(), icon: 'album' },
		{ slug: 'artists', title: m.artists(), icon: 'person' },
		{ slug: 'playlists', title: m.playlists(), icon: 'playlist' },
		...(isCatalogAvailable && isOnline
			? [{ slug: 'discovery' as const, title: m.discoveryTitle(), icon: 'compass' as const }]
			: []),
	])
</script>

<svelte:window ononline={() => (isOnline = true)} onoffline={() => (isOnline = false)} />

{#if props.layoutMode !== 'details'}
	<NavigationRail
		data-part="navigation"
		aria-label={m.libraryNavigation()}
		class={[
			'library-rail active-view-regular:view-name-[navigation-rail] fixed top-0 bottom-(--bottom-overlay-height) left-0 z-1!',
			// The navigation is at the bottom on phones.
			isHandHeldDevice && 'max-sm:hidden!',
			props.class,
		]}
	>
		{#each navItems as item (item.slug)}
			<NavigationRailItem
				href={getHref(item.slug)}
				label={item.title}
				selected={item.slug === props.activeSlug}
			>
				{#snippet icon()}
					<Icon type={item.icon} />
				{/snippet}
			</NavigationRailItem>
		{/each}

		{#if (props.activeSlug === 'albums' || props.activeSlug === 'artists') && props.isWideLayout}
			<IconButton
				icon="sidePanel"
				tooltip={main.librarySplitLayoutEnabled
					? m.librarySplitViewDisable()
					: m.librarySplitViewEnable()}
				class={['mx-auto mt-2', main.librarySplitLayoutEnabled && 'rotate-180']}
				onclick={() => {
					main.librarySplitLayoutEnabled = !main.librarySplitLayoutEnabled
				}}
			/>
		{/if}
	</NavigationRail>
{/if}

<style lang="postcss">
	@reference '../../app.css';

	/* The header of a page lies on top of the rail. */
	:global(.library-rail) {
		--np-navigation-rail-container-color: transparent;
		--np-navigation-rail-padding-top: calc(var(--app-header-height) + 0.5rem);
		scrollbar-width: none;
	}

	/* A phone held sideways has just enough height for the icons of all pages. */
	@media (height < 30rem) {
		:global(nav.library-rail .np-navigation-action) {
			row-gap: 0;
			padding-block: --spacing(0.5);
		}

		:global(nav.library-rail .np-navigation-action .np-label-below) {
			position: absolute;
			clip-path: inset(50%);
		}
	}
</style>
