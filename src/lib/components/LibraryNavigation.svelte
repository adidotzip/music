<script lang="ts">
	import { resolve } from '$app/paths'
	import type { LibraryStoreName } from '#lib/db/entities.ts'
	import { hasOnlineCatalog } from '#lib/platform/desktop.ts'
	import { isMobile } from '#lib/platform/ua.ts'
	import Button from './Button.svelte'
	import IconButton from './IconButton.svelte'
	import type { IconType } from './icon/Icon.svelte'
	import Icon from './icon/Icon.svelte'
	import type { LayoutMode } from './ListDetailsLayout.svelte'

	type NavigationSlug = LibraryStoreName | 'discovery'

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

	const getHref = (slug: NavigationSlug): string =>
		slug === 'discovery'
			? resolve('/(app)/discovery')
			: resolve('/(app)/library/[[slug=libraryEntities]]', { slug })

	const navItems: NavItem[] = $derived([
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

{#snippet items(className: string)}
	{#each navItems as item}
		<Button
			as="a"
			href={getHref(item.slug)}
			kind="blank"
			tooltip={item.title}
			aria-current={item.slug === props.activeSlug ? 'page' : undefined}
			class={['flex size-12 shrink-0 items-center justify-center rounded-full', className]}
		>
			<div
				class={[
					'flex size-10 items-center justify-center rounded-full transition-colors',
					item.slug === props.activeSlug
						? 'bg-secondaryContainer text-onSecondaryContainer'
						: 'text-onSurfaceVariant',
				]}
			>
				<Icon type={item.icon} />
			</div>
		</Button>
	{/each}
{/snippet}

{#if props.layoutMode !== 'details'}
	<div
		class={[
			'desktop-sidebar fixed top-(--safe-area-inset-top) z-1 mt-20 h-max w-max flex-col items-center gap-2 [@media(max-height:500px)]:mt-2',
			isHandHeldDevice ? 'hidden sm:flex' : 'flex',
			props.class,
		]}
	>
		{@render items('h-14 w-20')}

		{#if (props.activeSlug === 'albums' || props.activeSlug === 'artists') && props.isWideLayout}
			<IconButton
				icon="sidePanel"
				tooltip={main.librarySplitLayoutEnabled
					? m.librarySplitViewDisable()
					: m.librarySplitViewEnable()}
				class={['mt-4', main.librarySplitLayoutEnabled && 'rotate-180']}
				onclick={() => {
					main.librarySplitLayoutEnabled = !main.librarySplitLayoutEnabled
				}}
			/>
		{/if}
	</div>
{/if}
