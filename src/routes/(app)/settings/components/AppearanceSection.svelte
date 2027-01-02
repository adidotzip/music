<script lang="ts">
	import Button from '#lib/components/Button.svelte'
	import IconButton from '#lib/components/IconButton.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import SettingsListItem from './SettingsListItem.svelte'
	import SettingsSection from './SettingsSection.svelte'
	import SettingsSwitchListItem from './SettingsSwitchListItem.svelte'

	const mainStore = useMainStore()

	let colorPicker = $state<HTMLInputElement | null>(null)
</script>

<SettingsSection title={m.settingsAppearance()}>
	<SettingsSwitchListItem
		title={m.settingPickColorFromArtwork()}
		bind:checked={mainStore.pickColorFromArtwork}
		bottomDivider
	/>

	<SettingsListItem title={m.settingsPrimaryColor()} columnInCompactLayout>
		{#snippet afterTitle()}
			{#if mainStore.customThemePaletteHex}
				<div
					class="pointer-events-none size-6 shrink-0 items-center justify-center rounded-md ring ring-outline/40"
					style:background={mainStore.customThemePaletteHex}
				></div>
			{/if}
		{/snippet}

		<div class="flex items-center gap-2">
			<IconButton
				icon="restore"
				tooltip={m.settingsColorReset()}
				disabled={!mainStore.customThemePaletteHex}
				onclick={() => {
						mainStore.customThemePaletteHex = null
					}}
			/>

			<Button
				kind="toned"
				class="w-full sm:w-40"
				onclick={() => {
						// Mobile iOS can't show picker without focus
						// https://github.com/whatwg/html/issues/9757
						colorPicker?.focus()
						colorPicker?.click()
					}}
			>
				<Icon type="eyedropper" class="size-5" />

				{m.settingsColorPick()}

				<input
					bind:this={colorPicker}
					type="color"
					tabindex="-1"
					aria-label={m.settingsPrimaryColor()}
					bind:value={
						() => mainStore.customThemePaletteHex ?? '#000000',
						(value) => {
				mainStore.pickColorFromArtwork = false
				mainStore.customThemePaletteHex = value
			}
					}
					class="pointer-events-none! absolute inset-0 size-full appearance-none opacity-0"
				>
			</Button>
		</div>
	</SettingsListItem>
</SettingsSection>
