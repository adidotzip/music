<script lang="ts">
	import Header from '#lib/components/Header.svelte'
	import LibraryNavigation from '#lib/components/LibraryNavigation.svelte'
	import { isMobile } from '#lib/platform/ua.ts'

	interface Props {
		title: string
		/** Where the listener came from. */
		activeSlug?: 'home' | 'discovery'
		/** Lets a picture at the top of the page reach below the header. */
		isHeaderOverlay?: boolean
		headerActions?: Snippet
		children: Snippet
	}

	const {
		title,
		activeSlug = 'discovery',
		isHeaderOverlay = false,
		headerActions,
		children,
	}: Props = $props()
</script>

<svelte:head>
	<title>{title} • {m.appName()}</title>
</svelte:head>

<LibraryNavigation {activeSlug} layoutMode="list" isWideLayout={false} />

<Header isOverlay={isHeaderOverlay}>{@render headerActions?.()}</Header>

<main
	class={[
		'mx-auto flex w-full max-w-(--app-max-content-width) grow flex-col gap-8 px-4 pb-[calc(var(--bottom-overlay-height)+3rem)] sm:pr-8',
		// The navigation rail moves to the bottom on handheld devices only.
		isMobile() ? 'sm:pl-28' : 'pl-24 sm:pl-28',
	]}
>
	{@render children()}
</main>
