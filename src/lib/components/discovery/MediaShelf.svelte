<script lang="ts" module>
	export interface MediaShelfProps<Item> {
		title: string
		description?: string
		items: readonly Item[]
		key: (item: Item) => string
		/** A shelf scrolls sideways to stay compact, a grid shows everything. */
		layout?: 'grid' | 'scroll'
		/** Covers change their width while they scroll, which would distort circles. */
		shape?: 'cover' | 'circle'
		/**
		 * For shelves further down a page. Each carousel has the browser style the page anew, so
		 * its items are only created once it is about to be seen.
		 */
		isDeferred?: boolean
		actions?: Snippet
		item: Snippet<[Item, number]>
	}
</script>

<script lang="ts" generics="Item">
	import { Carousel } from 'noph-ui'
	import IconButton from '#lib/components/IconButton.svelte'
	import { isMobile } from '#lib/platform/ua.ts'
	import { setShelfContext } from './shelf-context.ts'

	const {
		title,
		description,
		items,
		key,
		layout = 'scroll',
		shape = 'cover',
		isDeferred = false,
		actions,
		item: itemSnippet,
	}: MediaShelfProps<Item> = $props()

	const mainStore = useMainStore()
	const headingId = $props.id()
	let scroller = $state<HTMLDivElement>()
	let isNear = $state(false)
	const isShown = $derived(isNear || !isDeferred || layout !== 'scroll' || shape !== 'cover')
	let canScrollBack = $state(false)
	let canScrollOn = $state(false)

	setShelfContext({
		get isCarousel() {
			return layout === 'scroll'
		},
	})

	const updateScrollState = () => {
		if (scroller) {
			canScrollBack = scroller.scrollLeft > 1
			canScrollOn = scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 1
		}
	}

	$effect(() => {
		void items
		if (!scroller) {
			return
		}

		const element = scroller
		// Its width follows the window, the one of its content the number of items. The observer
		// also reports both at first, without having to lay out the page for it.
		const observer = new ResizeObserver(updateScrollState)
		for (const observed of [element, ...element.children]) {
			observer.observe(observed)
		}
		element.addEventListener('scroll', updateScrollState, { passive: true })

		return () => {
			observer.disconnect()
			element.removeEventListener('scroll', updateScrollState)
		}
	})

	const showWhenNear = (placeholder: HTMLElement) => {
		const observer = new IntersectionObserver(
			([entry]) => {
				isNear ||= entry?.isIntersecting ?? false
			},
			{ rootMargin: '25% 0px' },
		)
		observer.observe(placeholder)

		return () => observer.disconnect()
	}

	const scrollByPage = (direction: 1 | -1) => {
		scroller?.scrollBy({
			left: direction * scroller.clientWidth * 0.8,
			behavior: mainStore.isReducedMotion ? 'auto' : 'smooth',
		})
	}
</script>

<section
	data-part="shelf"
	class={['flex min-w-0 flex-col gap-2', isMobile() && 'is-handheld']}
	aria-labelledby={headingId}
>
	<header class="flex min-h-11 items-center gap-2">
		<div class="min-w-0 grow">
			<h2 id={headingId} class="truncate text-title-lg font-semibold text-onSurface">{title}</h2>
			{#if description}
				<p class="truncate text-body-sm text-onSurfaceVariant">{description}</p>
			{/if}
		</div>
		{@render actions?.()}
		{#if layout === 'scroll' && (canScrollBack || canScrollOn)}
			<div class="hidden shrink-0 pointer-fine:flex">
				<IconButton
					icon="chevronRight"
					class="rotate-180"
					tooltip={m.shelfScrollBack()}
					ariaLabel={m.shelfScrollBack()}
					disabled={!canScrollBack}
					onclick={() => scrollByPage(-1)}
				/>
				<IconButton
					icon="chevronRight"
					tooltip={m.shelfScrollOn()}
					ariaLabel={m.shelfScrollOn()}
					disabled={!canScrollOn}
					onclick={() => scrollByPage(1)}
				/>
			</div>
		{/if}
	</header>

	{#if !isShown}
		<!-- As high as the items, so that nothing moves once they appear. -->
		<div {@attach showWhenNear} class="h-48"></div>
	{:else if layout === 'scroll'}
		<Carousel
			variant={shape === 'circle' ? 'uncontained' : 'multi-browse'}
			label={title}
			aria-roledescription={m.carousel()}
			itemLabel={(label, position, total) => m.carouselItem({ label, position, total })}
			bind:scroller
			class={['media-carousel', shape === 'circle' && 'media-carousel-circles']}
		>
			{#each items as item, index (key(item))}
				{@render itemSnippet(item, index)}
			{/each}
		</Carousel>
	{:else}
		<div role="list" class="media-grid -mx-2 grid gap-1">
			{#each items as item, index (key(item))}
				<div role="listitem" class="min-w-0">{@render itemSnippet(item, index)}</div>
			{/each}
		</div>
	{/if}
</section>

<style lang="postcss">
	@reference '../../../app.css';

	.media-grid {
		grid-template-columns: repeat(auto-fill, minmax(--spacing(36), 1fr));
	}

	section :global(.media-carousel) {
		--np-carousel-padding: 0px;
		--np-carousel-cross-padding: 0px;
		--np-carousel-item-width: --spacing(48);
		--np-carousel-item-height: --spacing(48);
		--np-carousel-item-hover-elevation: none;
	}

	/* On phones items leave at the edge of the display instead of being cut off before it. */
	@media (width < --theme(--breakpoint-sm)) {
		section.is-handheld :global(.media-carousel) {
			--np-carousel-padding: --spacing(4);
			margin-inline: calc(--spacing(4) * -1);
		}
	}

	section :global(.media-carousel-circles) {
		--np-carousel-item-width: --spacing(40);
		--np-carousel-item-height: auto;
	}
</style>
