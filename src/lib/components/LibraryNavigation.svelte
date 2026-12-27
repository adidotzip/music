<script lang="ts">
	import { resolve as resolveTyped } from '$app/paths'

	const resolve = resolveTyped as unknown as (...args: unknown[]) => string

	import { NavigationBar, NavigationBarItem } from 'noph-ui'
	import { isDesktopApp } from '#lib/discovery/innertube.ts'
	import { isMobile } from '#lib/helpers/utils/ua.ts'
	import type { LibraryStoreName } from '#lib/library/types.ts'
	import Button from './Button.svelte'
	import IconButton from './IconButton.svelte'
	import type { IconType } from './icon/Icon.svelte'
	import Icon from './icon/Icon.svelte'
	import type { LayoutMode } from './ListDetailsLayout.svelte'

	type NavigationSlug = LibraryStoreName | 'discovery'

	type Props = {
		class?: string
		activeSlug: NavigationSlug
	} & (
		| { variant: 'bottom' }
		| {
				variant: 'rail'
				layoutMode: LayoutMode
				isWideLayout: boolean
		  }
	)

	interface NavItem {
		slug: NavigationSlug
		title: string
		icon: IconType
	}

	const props: Props = $props()
	const main = useMainStore()
	const isHandHeldDevice = isMobile()
	const desktopApp = isDesktopApp()
	let isOnline = $state(typeof navigator === 'undefined' ? true : navigator.onLine)

	const navItems: NavItem[] = $derived([
		{ slug: 'tracks', title: m.tracks(), icon: 'musicNote' },
		{ slug: 'albums', title: m.albums(), icon: 'album' },
		{ slug: 'artists', title: m.artists(), icon: 'person' },
		{ slug: 'playlists', title: m.playlists(), icon: 'playlist' },
		...(desktopApp && isOnline
			? [{ slug: 'discovery' as co¶»§q«^