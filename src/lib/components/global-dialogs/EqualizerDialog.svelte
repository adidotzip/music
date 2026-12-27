<script lang="ts" module>
	import { EQ_BANDS, EQ_MAX_GAIN, EQ_MIN_GAIN } from '#lib/audio/eq-bands.ts'
	import Button from '#lib/components/Button.svelte'
	import Dialog, { type DialogOpenAccessor } from '#lib/components/dialog/Dialog.svelte'
	import Separator from '#lib/components/Separator.svelte'
	import Slider from '#lib/components/Slider.svelte'
	import Switch from '#lib/components/Switch.svelte'
	import type { BuiltinEqPresetKey } from '#lib/stores/player/equalizer.svelte.ts'

	export interface EqualizerDialogProps {
		open: DialogOpenAccessor<boolean>
	}
</script>

<script lang="ts">
	let { open }: EqualizerDialogProps = $props()

	const player = usePlayer()
	const eq = $derived(player.equalizer)

	const presets: [BuiltinEqPresetKey, string][] = [
		['flat', m.equalizerPresetFlat()],
		['bassBoost', m.equalizerPresetBassBoost()],
		['trebleBoost', m.equalizerPresetTrebleBoost()],
		['rock', m.equalizerPresetRock()],
		['pop', m.equalizerPresetPop()],
		['jazz', m.equalizerPresetJazz()],
		['classical', m.equalizerPresetClassical()],
		['electronic', m.equalizerPresetElectronic()],
		['acoustic', m.equalizerPresetAcoustic()],
	]
</script>

<Dialog {open} class="[--dialog-width:--spacing(160)]">
	{#snippet header()}
		<header data-dialog-header class="flex items-center justify-between px-6 py-6">
			<div class="text-headline-sm">{m.equalizerTitle()}</div>

			<Switch bind:checked={eq.enabled} label={m.equalizerTitle()} />
		</header>
	{/snippet}

	{#snippet children({ cl¶»§q«^