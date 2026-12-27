<script lang="ts">
	import Loading from './Loading.svelte'

	interface Props {
		class?: string
	}

	const { class: className }: Props = $props()
</script>

<Loading size="100%" class={className} />
