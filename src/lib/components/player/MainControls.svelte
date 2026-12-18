<script lang="ts">
	import Button from '#lib/components/Button.svelte'
	import IconButton from '#lib/components/IconButton.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import RepeatButton from './buttons/RepeatButton.svelte'
	import ShuffleButton from './buttons/ShuffleButton.svelte'

	const { class: className }: { class?: ClassValue } = $props()
	const player = usePlayer()
</script>

<div class={['flex items-center gap-2', className]}>
	<ShuffleButton class="bg-secondaryContainer text-onSecondaryContainer" />

	<div class="flex items-center gap-1" role="group" aria-label="Playback">
		<IconButton
			class="bg-secondaryContainer text-onSecondaryContainer"
			tooltip={m.playerPlayPreviousTrack()}
			disabled={!player.canPlayPrev}
			onclick={player.playPrev}
		>
			<Icon type="skipPrevious" />
		</IconButton>
		<Button
			kind="filled"
			class="size-11 !p-0"
			tooltip={player.playing ? m.playerPause() : m.playerPlay()}
			disabled={!player.canTogglePlay}
			onclick={() => player.togglePlay()}
		>
			<Icon type={player.playing ? 'pause' : 'play'} />
		</Button>
		<IconButton
			class="bg-secondaryContainer text-onSecondaryContainer"
			tooltip={m.playerPlayNextTrack()}
			disabled={!player.canPlayNext}
			onclick={player.playNext}
		>
			<Icon type="skipNext" />
		</IconButton>
	</div>

	<RepeatButton class="bg-secondaryContainer text-onSecondaryContainer" />
</div>
