<script lang="ts">
	import { ripple } from '#lib/attachments/ripple.ts'
	import Icon from '#lib/components/icon/Icon.svelte'

	interface Props {
		title: string
		class?: ClassValue
		children: Snippet
	}

	const { title, class: className, children }: Props = $props()
</script>

<details class={className}>
	<summary
		class="interactable min-h-14 justify-between rounded-xl px-4 -outline-offset-2"
		{@attach ripple()}
	>
		{title}
		<Icon type="chevronRight" class="chevron text-onSurfaceVariant" />
	</summary>
	<div class="content">{@render children()}</div>
</details>

<style lang="postcss">
	@reference '../../../../app.css';

	summary {
		list-style: none;

		&::-webkit-details-marker {
			display: none;
		}
	}

	details :global(.chevron) {
		rotate: 90deg;
		transition: rotate 300ms var(--ease-spatialFast);
	}

	details[open] > summary :global(.chevron) {
		rotate: 270deg;
	}

	details[open] > .content {
		animation: fade-in 200ms var(--ease-effects);
	}
</style>
