<script lang="ts">
	import { ripple } from '#lib/attachments/ripple.ts'
	import Icon from '#lib/components/icon/Icon.svelte'
	import { DISCOVERY_CATEGORY_IDS, getCategoryLabel } from './categories.ts'
	import type { DiscoveryStore } from './discovery-store.svelte.ts'

	const { store }: { store: DiscoveryStore } = $props()

	/** On phones the views are a single row that scrolls. */
	const showSelected = (row: HTMLElement) => {
		void [store.activeTab, store.category]
		const selected = row.querySelector<HTMLElement>('[aria-pressed="true"]')
		if (selected) {
			row.scrollTo({
				left: selected.offsetLeft - (row.clientWidth - selected.offsetWidth) / 2,
			})
		}
	}

	const isSavedSelected = $derived(store.activeTab === 'saved')
</script>

<div
	data-part="chips"
	class="views -mx-4 flex items-center gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0"
	role="group"
	aria-label={m.discoveryViews()}
	{@attach showSelected}
>
	<button
		type="button"
		aria-pressed={isSavedSelected}
		class={[
			'interactable inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-label-lg font-medium transition-colors',
			isSavedSelected
				? 'bg-secondaryContainer text-onSecondaryContainer'
				: 'bg-surfaceContainerHigh text-onSurfaceVariant hover:bg-surfaceContainerHighest',
		]}
		{@attach ripple()}
		onclick={store.showSaved}
	>
		<Icon type="favorite" class="size-4" />
		{m.discoverySavedTab()}
		{#if store.savedCount > 0}
			<span class="rounded-full bg-surface/60 px-1.5 py-0.5 text-label-sm">{store.savedCount}</span>
		{/if}
	</button>

	{#each DISCOVERY_CATEGORY_IDS as category (category)}
		{@const isSelected = !isSavedSelected && store.category === category}
		<button
			type="button"
			aria-pressed={isSelected}
			class={[
				'interactable h-10 shrink-0 rounded-full px-4 text-label-lg font-medium transition-colors',
				isSelected
					? 'bg-primaryContainer text-onPrimaryContainer'
					: 'bg-surfaceContainerLow text-onSurfaceVariant hover:bg-surfaceContainerHigh',
			]}
			{@attach ripple()}
			onclick={() => store.selectCategory(category)}
		>
			{getCategoryLabel(category)}
		</button>
	{/each}
</div>

<style lang="postcss">
	.views {
		scrollbar-width: none;
		overscroll-behavior-x: contain;
	}
</style>
