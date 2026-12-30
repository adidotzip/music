<script lang="ts">
	import Button from '#lib/components/Button.svelte'
	import Icon, { type IconType } from '#lib/components/icon/Icon.svelte'

	interface Props {
		icon: IconType
		message: string
		onretry?: () => void
	}

	const { icon, message, onretry }: Props = $props()
</script>

<div
	class="m-auto flex max-w-100 flex-col items-center gap-4 px-6 py-12 text-center text-body-lg text-onSurfaceVariant"
	role="status"
>
	<Icon type={icon} class="size-16 opacity-60" />
	<p>{message}</p>
	{#if onretry}
		<Button kind="toned" onclick={onretry}>{m.discoveryRetry()}</Button>
	{/if}
</div>
