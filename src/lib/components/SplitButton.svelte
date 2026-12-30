<script lang="ts">
	import { MenuItem as NophMenuItem, SplitButton as NophSplitButton } from 'noph-ui'
	import Icon, { type IconType } from './icon/Icon.svelte'
	import type { MenuActionItem } from './menu/types.ts'

	interface Props {
		label: string
		icon: IconType
		disabled?: boolean
		onclick: () => void
		/** Variations of the main action. Unrelated actions belong in a menu of their own. */
		menuItems: readonly MenuActionItem[]
	}

	const { label, icon: iconType, disabled = false, onclick, menuItems }: Props = $props()

	let open = $state(false)
</script>

<NophSplitButton
	{label}
	{disabled}
	{onclick}
	bind:open
	menuLabel={m.moreOptions()}
	class="shrink-0"
>
	{#snippet icon()}
		<Icon type={iconType} />
	{/snippet}
	{#snippet menu()}
		{#each menuItems as item (item.label)}
			<NophMenuItem
				onclick={() => {
					open = false
					item.action()
				}}
			>
				{item.label}
			</NophMenuItem>
		{/each}
	{/snippet}
</NophSplitButton>
