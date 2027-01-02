<script lang="ts">
	import { hasOnlineCatalog, isAndroidApp } from '#lib/platform/desktop.ts'
	import type { AppMotionOption, VisualEffectsOption } from '#lib/stores/main/store.svelte.ts'
	import CustomCssSection from './CustomCssSection.svelte'
	import LyricsSection from './LyricsSection.svelte'
	import SettingsDisclosure from './SettingsDisclosure.svelte'
	import SettingsSection from './SettingsSection.svelte'
	import SettingsSelectListItem from './SettingsSelectListItem.svelte'
	import SettingsSwitchListItem from './SettingsSwitchListItem.svelte'

	const mainStore = useMainStore()
	const player = usePlayer()

	// The native player of the Android app always plays without gaps.
	const isGaplessPlaybackSupported = 'AudioDecoder' in globalThis && !isAndroidApp()

	const motionOptions: { name: string; value: AppMotionOption }[] = [
		{
			name: m.settingsMotionAuto(),
			value: 'auto',
		},
		{
			name: m.settingsMotionReduced(),
			value: 'reduced',
		},
		{
			name: m.settingsMotionNormal(),
			value: 'normal',
		},
	]

	const visualEffectsOptions: { name: string; value: VisualEffectsOption }[] = [
		{ name: m.settingsVisualEffectsAuto(), value: 'auto' },
		{ name: m.settingsVisualEffectsReduced(), value: 'reduced' },
		{ name: m.settingsVisualEffectsFull(), value: 'full' },
	]
</script>

<SettingsSection>
	<SettingsDisclosure title={m.settingsAdvanced()}>
		{#if isGaplessPlaybackSupported}
			<SettingsSwitchListItem
				title={m.settingsGaplessPlayback()}
				description={m.settingsGaplessPlaybackDescription()}
				tooltip={m.settingsGaplessPlaybackInfo()}
				bind:checked={player.gaplessPlaybackEnabled}
				bottomDivider
			/>
		{/if}

		<SettingsSwitchListItem
			title={m.settingsPreservePitch()}
			description={player.gaplessPlaybackEnabled
				? m.settingsPreservePitchGaplessDescription()
				: m.settingsPreservePitchDescription()}
			disabled={player.gaplessPlaybackEnabled}
			bind:checked={player.preservePitch}
			bottomDivider
		/>

		<SettingsSwitchListItem
			title={m.settingsPauseAfterEachTrack()}
			description={m.settingsPauseAfterEachTrackDescription()}
			bind:checked={player.pauseAfterTrackWhenRepeatIsOff}
			bottomDivider
		/>

		<SettingsSwitchListItem
			title={m.settingsAnimatedArtwork()}
			description={m.settingsAnimatedArtworkDescription()}
			bind:checked={mainStore.animatedArtworkEnabled}
			bottomDivider
		/>

		<SettingsSelectListItem
			title={m.settingsMotion()}
			bind:selected={mainStore.motion}
			items={motionOptions}
			bottomDivider
		/>

		<SettingsSelectListItem
			title={m.settingsVisualEffects()}
			description={m.settingsVisualEffectsDescription()}
			bind:selected={mainStore.visualEffects}
			items={visualEffectsOptions}
			bottomDivider
		/>

		{#if hasOnlineCatalog()}
			<LyricsSection />
		{/if}
		<CustomCssSection />
	</SettingsDisclosure>
</SettingsSection>
