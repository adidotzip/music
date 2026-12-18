<script lang="ts">
	import { Switch as M3Switch } from 'm3-svelte'

	interface Props {
		checked: boolean
		disabled?: boolean
		label: string
	}

	let { checked = $bindable(false), disabled = false, label }: Props = $props()
</script>

<div class="relative flex h-12 w-14 shrink-0 items-center justify-center">
	<div class="pointer-events-none">
		<M3Switch {checked} {disabled} aria-label={label} />
	</div>
	<button
		type="button"
		role="switch"
		class="absolute inset-0 cursor-pointer rounded-full disabled:cursor-not-allowed"
		aria-label={label}
		aria-checked={checked}
		{disabled}
		onclick={() => (checked = !checked)}
	></button>
</div>
