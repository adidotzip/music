<script lang="ts">
	import { LoadingIndicator } from 'm3-svelte'

	interface Props {
		class?: ClassValue
	}

	const { class: className }: Props = $props()
</script>

<LoadingIndicator size={40} center={false} class={className} />
