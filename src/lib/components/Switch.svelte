<script lang="ts">
	import { Switch as M3Switch } from 'm3-svelte'

	interface Props {
		checked: boolean
		disabled?: boolean
		label: string
	}

	let { checked = $bindable(false), disabled = false, label }: Props = $props()
</script>

<div class="flex h-12 w-14 shrink-0 items-center justify-center">
	<M3Switch bind:checked {disabled} aria-label={label} />
</div>
