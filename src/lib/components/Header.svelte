<script lang="ts" module>
	import { browser } from '$app/env'
	export interface HeaderProps {
		children?: Snippet
		title?: string
		noBackButton?: boolean
		/** @default 'fixed' */
		mode?: 'fixed' | 'sticky'
		/** Floats on top of a picture until the page is scrolled. The page leaves no space for it. */
		isOverlay?: boolean
		/** The children take all of the space that is left. */
		isCentered?: boolean
		class?: (isElevated: boolean) => ClassValue
	}
</script>

<script lang="ts">
	import BackButton from './BackButton.svelte'

	const {
		children,
		title,
		noBackButton,
		mode = 'fixed',
		isOverlay = false,
		isCentered = false,
		class: className,
	}: HeaderProps = $props()

	const isFixed = $derived(mode === 'fixed')

	let scrollThresholdEl = $state<HTMLDivElement>()
	let isScrolled = $state(false)

	if (browser) {
		const io = new IntersectionObserver(
			([entry]) => {
				isScrolled = !entry?.isIntersecting
			},
			{ threshold: 0 },
		)

		$effect(() => {
			if (scrollThresholdEl) {
				io.observe(scrollThresholdEl)
			}

			return () => {
				io.disconnect()
			}
		})
	}
</script>

<div bind:this={scrollThresholdEl} class="h-0 w-full" inert></div>

{#if isFixed && !isOverlay}
	<div class="h-(--app-header-height) shrink-0" aria-hidden="true"></div>
{/if}

<header
	data-part="page-header"
	class={[
		'inset-x-0 top-0 z-10 flex h-(--app-header-height) shrink-0 border-b transition-[background-color,border-color] duration-200 ease-in-out pt-(--safe-area-inset-top) safe-area-x',
		isScrolled
			? 'border-outlineVariant/25 bg-surfaceContainer/95 backdrop-blur-md'
			: isOverlay
				? 'overlay border-transparent'
				: 'border-transparent bg-surface/85 backdrop-blur-sm',
		isFixed ? 'fixed' : 'sticky',
		className?.(isScrolled),
	]}
>
	<div
		class="relative mx-auto flex w-full max-w-(--app-max-content-width) items-center justify-end gap-2 pr-2 pl-2 sm:pl-6"
	>
		{#if !noBackButton}
			<BackButton class={[!(title || isCentered) && 'mr-auto']} />
		{/if}

		{#if title}
			<div class="mr-auto text-title-lg">{title}</div>
		{/if}

		{@render children?.()}
	</div>
</header>

<style lang="postcss">
	@reference '../../app.css';

	/* Buttons have to stand out from any picture, the rest of it stays visible and usable. */
	.overlay {
		pointer-events: none;

		& :global(button) {
			pointer-events: auto;
			background-color: --alpha(var(--color-surface) / 60%);
		}
	}
</style>
