<script lang="ts">
	import { resolve } from '$app/paths'
	import { isMobile } from '#lib/helpers/utils/ua.ts'
	import type { LibraryStoreName } from '#lib/library/types.ts'
	import Button from './Button.svelte'
	import IconButton from './IconButton.svelte'
	import type { IconType } from './icon/Icon.svelte'
	import Icon from './icon/Icon.svelte'
	import type { LayoutMode } from './ListDetailsLayout.svelte'

	type Props = {
		class?: ClassValue
		activeSlug: LibraryStoreName
	} & (
		| { variant: 'bottom' }
		| {
				variant: 'rail'
				layoutMode: LayoutMode
				isWideLayout: boolean
		  }
	)

	interface NavItem {
		slug: LibraryStoreName
		title: string
		icon: IconType
	}

	const props: Props = $props()
	const main = useMainStore()
	const isHandHeldDevice = isMobile()

	const navItems: NavItem[] = $derived([
		{ slug: 'tracks', title: m.tracks(), icon: 'musicNote' },
		{ slug: 'albums', title: m.albums(), icon: 'album' },
		{ slug: 'artists', title: m.artists(), icon: 'person' },
		{ slug: 'playlists', title: m.playlists(), icon: 'playlist' },
	])
</script>

{#snippet items(className: string)}
	{#each navItems as item}
		<Button
			as="a"
			href={resolve(`library/${item.slug}`)}
			kind="blank"
			tooltip={item.title}
			class={['flex shrink-0 items-center justify-center', className]}
		>
			<div
				class={[
					'flex items-center justify-center rounded-full px-4 py-1',
					item.slug === props.activeSlug && 'bg-secondaryContainer text-onSecondaryContainer',
				]}
			>
				<Icon type={item.icon} />
			</div>
			<span
				class={[
					'text-label-sm leading-4',
					item.slug === props.activeSlug ? 'text-onSurface' : 'text-onSurfaceVariant',
				]}
			>
				{item.title}
			</span>
		</Button>
	{/each}
{/snippet}

{#if props.variant === 'bottom'}
	{#if isHandHeldDevice}
		<nav
			aria-label="Library navigation"
			class={[
				'pointer-events-auto flex w-full items-stretch justify-around border-t border-onSurface/10 bg-surfaceContainer pb-(--safe-area-max-inset-bottom) sm:hidden active-view-regular:view-name-[bottom-bar]',
				props.class,
			]}
		>
			{@render items('h-16 min-w-0 flex-1 flex-col gap-1')}
		</nav>
	{/if}
{:else if props.layoutMode !== 'details'}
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
