<script lang="ts">
	import Header from '#lib/components/Header.svelte'
	import LibraryNavigation from '#lib/components/LibraryNavigation.svelte'
	import { isMobile } from '#lib/platform/ua.ts'

	interface Props {
		title: string
		children: Snippet
	}

	const { title, children }: Props = $props()
</script>

<svelte:head>
	<title>{title} • {m.appName()}</title>
</svelte:head>

<LibraryNavigation variant="rail" activeSlug="discovery" layoutMode="list" isWideLayout={false} />

<Header />

<main
	class={[
		'mx-auto flex w-full max-w-(--app-max-content-width) grow flex-col gap-8 px-4 pb-[calc(var(--bottom-overlay-height)+3rem)] sm:pr-8',
		// The navigation rail moves to the bottom on handheld devices only.
		isMobile() ? 'sm:pl-24' : 'pl-20 sm:pl-24',
	]}
>
	{@render children()}
</main>
