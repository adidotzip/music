<script lang="ts" module>
	import { Button as M3Button, ConnectedButtons as M3ConnectedButtons } from 'm3-svelte'

	export interface ConnectedButtonsItem<V extends string> {
		value: V
		label: string
	}

	interface Props<V extends string> {
		/** Announced as the name of the group. */
		label: string
		items: readonly ConnectedButtonsItem<V>[]
		value: V
		onchange?: (value: V) => void
		class?: ClassValue
	}
</script>

<script lang="ts" generics="V extends string">
	let { label, items, value = $bindable(), onchange, class: className }: Props<V> = $props()

	const name = $props.id()

	/** A row that is too long for the page scrolls, and then has to show what is selected. */
	const revealSelected = (wrapper: HTMLElement) => {
		void value
		const scroller = wrapper.closest('.overflow-x-auto')
		const selected = wrapper.querySelector('input:checked')?.closest('label')
		if (!(scroller && selected)) {
			return
		}

		const bounds = scroller.getBoundingClientRect()
		const { left, right } = selected.getBoundingClientRect()
		if (left < bounds.left) {
			scroller.scrollLeft += left - bounds.left
		} else if (right > bounds.right) {
			scroller.scrollLeft += right - bounds.right
		}
	}
</script>

<!--
	Native radio inputs bring the arrow keys and the announcement of the selected item. The
	wrapper exists because a class on the M3 component replaces its own.
-->
<div {@attach revealSelected} class={['connected-buttons', className]}>
	<M3ConnectedButtons role="radiogroup" aria-label={label}>
		{#each items as item (item.value)}
			<M3Button variant="tonal" size="s" square label>
				<input
					type="radio"
					{name}
					value={item.value}
					checked={value === item.value}
					onchange={() => {
						value = item.value
						onchange?.(item.value)
					}}
				>
				<span class="truncate">{item.label}</span>
			</M3Button>
		{/each}
	</M3ConnectedButtons>
</div>

<style lang="postcss">
	@reference '../../app.css';

	.connected-buttons :global(label) {
		min-width: 0;
	}

	/* Small phones have just enough space for the names of three or four pages. */
	@media (width < --theme(--breakpoint-xs)) {
		.connected-buttons :global(label.m3-container) {
			padding-inline: --spacing(2);
		}
	}

	.connected-buttons :global(label > span) {
		flex-shrink: 1;
	}

	.connected-buttons :global(label:has(> input:focus-visible)) {
		outline: 2px solid var(--color-onSurface);
		outline-offset: -4px;
	}
</style>
