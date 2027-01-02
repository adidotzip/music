<script lang="ts">
	import { flip } from 'svelte/animate'
	import { appear, isMotionReduced } from '#lib/helpers/animations.ts'
	import { snackbarItems } from '#lib/notifications/store.svelte.ts'
	import Snackbar from './Snackbar.svelte'

	const dismissHandler = (id: string) => {
		const index = snackbarItems.findIndex((item) => item.id === id)

		if (index !== -1) {
			snackbarItems.splice(index, 1)
		}
	}
</script>

{#each snackbarItems as item (item.id)}
	<div
		class="pointer-events-auto top-auto col-3"
		animate:flip={{ duration: isMotionReduced() ? 0 : 200 }}
		in:appear={{ y: 24, duration: 250 }}
		out:appear={{ duration: 120 }}
	>
		<Snackbar {...item} ondismiss={dismissHandler} />
	</div>
{/each}
