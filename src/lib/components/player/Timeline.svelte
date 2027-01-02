<script lang="ts">
	import { formatDuration } from '#lib/helpers/utils/format-duration.ts'
	import Slider from '../Slider.svelte'

	interface Props {
		class?: ClassValue
		/** Puts the times below a slim slider instead of next to it. */
		isStacked?: boolean
	}

	const { class: className, isStacked = false }: Props = $props()

	const player = usePlayer()

	const max = 1000
	const KEYBOARD_SEEK_SECONDS = 5

	let seeking = $state(false)
	let seekingValue = $state(0)

	const value = $derived.by(() => {
		const v = (player.currentTime / player.duration) * max

		return Number.isFinite(v) ? v : 0
	})

	const getTime = (percentage: number) => (percentage / max) * player.duration

	const playerSeek = (val: number) => {
		player.seek(getTime(val))
	}

	const currentTime = () => formatDuration(seeking ? getTime(seekingValue) : player.currentTime)

	const getSliderValue = () => (seeking ? seekingValue : value)
	const setSliderValue = (val: number) => {
		if (seeking) {
			seekingValue = val
		} else {
			playerSeek(val)
		}
	}
</script>

<div
	data-part="timeline"
	class={[
		'timeline-container grid w-full items-center text-nowrap tabular-nums',
		isStacked ? 'stacked' : 'gap-2.5',
		className,
	]}
>
	<div class="text-body-sm">
		{currentTime()}
	</div>

	<Slider
		label={m.playerSeek()}
		thin={isStacked}
		disabled={!player.activeTrack}
		{max}
		step="any"
		keyboardStep={player.duration > 0 ? (KEYBOARD_SEEK_SECONDS / player.duration) * max : undefined}
		valueText={`${currentTime()} / ${formatDuration(player.duration)}`}
		bind:value={getSliderValue, setSliderValue}
		onSeekStart={() => {
			if (!seeking) {
				seekingValue = value
			}

			seeking = true
		}}
		onSeekEnd={() => {
			seeking = false

			playerSeek(seekingValue)
		}}
		onSeekCancel={() => {
			seeking = false
		}}
	/>

	<div class="text-right text-body-sm">
		{formatDuration(player.duration)}
	</div>
</div>

<style>
	.timeline-container {
		grid-template-columns: minmax(32px, max-content) 1fr minmax(32px, max-content);
	}

	.stacked {
		grid-template-columns: 1fr 1fr;

		& > :global(.slider) {
			grid-area: 1 / 1 / auto / span 2;
		}
	}
</style>
