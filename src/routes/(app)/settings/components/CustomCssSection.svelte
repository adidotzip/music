<script lang="ts">
	import Button from '#lib/components/Button.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import { navigateToExternal } from '#lib/helpers/utils/navigate.ts'
	import {
		type CustomCssSettings,
		getCustomCssSettings,
		saveCustomCssSettings,
		watchCustomCss,
	} from '#lib/platform/custom-css.ts'
	import { isMac, isMobile } from '#lib/platform/ua.ts'
	import SettingsSection from './SettingsSection.svelte'
	import SettingsSwitchListItem from './SettingsSwitchListItem.svelte'

	const EXAMPLE_VARIABLE = 'var(--color-primary)'
	const GUIDE_URL = 'https://github.com/adidotzip/music/blob/main/CUSTOM_CSS.md'
	const EXAMPLE_CSS = `:root {
  --color-primary: #c4b5fd;
  --radius-xl: 0.5rem;
}

[data-part='mini-player'] {
  border-radius: 1rem;
}`

	let settings: CustomCssSettings = $state.raw(getCustomCssSettings())

	// It can also be turned off from outside of this page.
	$effect(() =>
		watchCustomCss(() => {
			settings = getCustomCssSettings()
		}),
	)

	const update = (changes: Partial<CustomCssSettings>) => {
		settings = { ...settings, ...changes }
		saveCustomCssSettings(settings)
	}
</script>

<SettingsSection title={m.settingsCustomCss()}>
	<div class="flex flex-col gap-3 p-4">
		<p class="text-body-sm text-onSurfaceVariant">
			{m.settingsCustomCssDescription({ example: EXAMPLE_VARIABLE })}
		</p>
		<SettingsSwitchListItem
			title={m.settingsCustomCssEnable()}
			bind:checked={() => settings.enabled, (enabled) => update({ enabled })}
			bottomDivider
		/>
		<textarea
			aria-label={m.settingsCustomCssEditor()}
			bind:value={() => settings.css, (css) => update({ css })}
			spellcheck="false"
			placeholder={EXAMPLE_CSS}
			class="min-h-64 w-full resize-y rounded-xl bg-surfaceContainerHigh p-4 font-mono text-body-sm text-onSurface outline-none focus-visible:ring-2 focus-visible:ring-primary"
		></textarea>
		{#if !isMobile()}
			<p class="text-body-sm text-onSurfaceVariant">
				{m.settingsCustomCssRescue({ shortcut: isMac() ? '⌘ ⌥ C' : 'Ctrl + Alt + C' })}
			</p>
		{/if}
		<div class="flex flex-wrap justify-end gap-2">
			<Button kind="flat" onclick={() => navigateToExternal(GUIDE_URL)}>
				<Icon type="openInNew" class="size-5" />
				{m.settingsCustomCssGuide()}
			</Button>
			<Button kind="toned" onclick={() => update({ css: '', enabled: true })}>
				<Icon type="restore" class="size-5" />
				{m.settingsCustomCssReset()}
			</Button>
		</div>
	</div>
</SettingsSection>
