<script lang="ts">
	import { sharedAxisTransition } from 'm3-svelte'

	const { active }: { active: boolean } = $props()
</script>

{#if active}
	<div
		in:sharedAxisTransition={{ direction: 'Z', leaving: false }}
		out:sharedAxisTransition={{ direction: 'Z', leaving: true }}
		class="absolute bottom-1 size-1 origin-center rounded-full bg-primary"
	></div>
{/if}
