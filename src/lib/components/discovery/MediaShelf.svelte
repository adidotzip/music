<script lang="ts" module>
	export interface MediaShelfProps<Item> {
		title: string
		description?: string
		items: readonly Item[]
		key: (item: Item) => string
		/** A shelf scrolls sideways to stay compact, a grid shows everything. */
		layout?: 'grid' | 'scroll'
		actions?: Snippet
		item: Snippet<[Item, number]>
	}
</script>

<script lang="ts" generics="Item">
	import { onMount } from 'svelte'
	import IconButton from '#lib/components/IconButton.svelte'

	const {
		title,
		description,
		items,
		key,
		layout = 'scroll',
		actions,
		item: itemSnippet,
	}: MediaShelfProps<Item> = $props()

	const headingId = $props.id()
	let list = $state<HTMLElement>()
	let canScrollBack = $state(false)
	let canScrollOn = $state(false)

	const updateScrollState = () => {
		if (list) {
			canScrollBack = list.scrollLeft > 1
			canScrollOn = list.scrollLeft + list.clientWidth < list.scrollWidth - 1
		}
	}

	$effect(() => {
		void items
		void layout
		updateScrollState()
	})

	onMount(() => {
		const observer = new ResizeObserver(updateScrollState)
		if (list) {
			observer.observe(list)
		}

		return () => observer.disconnect()
	})

	const scrollByPage = (direction: 1 | -1) => {
		list?.scrollBy({ left: direction * list.clientWidth * 0.8, behavior: 'smooth' })
	}
</script>

<section class="flex min-w-0 flex-col gap-2" aria-labelledby={headingId}>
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

	<div
		bind:this={list}
		role="list"
		class={['-mx-2 grid gap-1', layout === 'grid' ? 'media-grid' : 'media-scroller']}
		onscroll={updateScrollState}
	>
		{#each items as item, index (key(item))}
			<div role="listitem" class="min-w-0">{@render itemSnippet(item, index)}</div>
		{/each}
	</div>
</section>

<style lang="postcss">
	@reference '../../../app.css';

	.media-grid {
		grid-template-columns: repeat(auto-fill, minmax(--spacing(36), 1fr));
	}

	.media-scroller {
		grid-auto-flow: column;
		grid-auto-columns: --spacing(40);
		justify-content: start;
		overflow-x: auto;
		overscroll-behavior-x: contain;
		scroll-snap-type: x proximity;
		scrollbar-width: none;

		& > * {
			scroll-snap-align: start;
		}
	}
</style>
