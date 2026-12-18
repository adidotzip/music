<script lang="ts">
	import { ButtonGroup, IconButton } from 'noph-ui'
	import Icon from '#lib/components/icon/Icon.svelte'
	import RepeatButton from './buttons/RepeatButton.svelte'
	import ShuffleButton from './buttons/ShuffleButton.svelte'

	const { class: className }: { class?: ClassValue } = $props()
	const player = usePlayer()
</script>

<div class={['flex items-center gap-2', className]}>
	<ShuffleButton class="bg-[var(--color-secondaryContainer)] text-[var(--color-onSecondaryContainer)]" />

	<ButtonGroup aria-label="Playback">
		<IconButton
			variant="tonal"
			class="!bg-[var(--color-secondaryContainer)] !text-[var(--color-onSecondaryContainer)]"
			width="narrow"
			size="m"
			title={m.playerPlayPreviousTrack()}
			disabled={!player.canPlayPrev}
			onclick={player.playPrev}
		>
			<Icon type="skipPrevious" />
		</IconButton>
		<IconButton
			variant="filled"
			class="!bg-[var(--color-primary)] !text-[var(--color-onPrimary)]"
			width="wide"
			size="m"
			title={player.playing ? m.playerPause() : m.playerPlay()}
			disabled={!player.canTogglePlay}
			onclick={() => player.togglePlay()}
		>
			<Icon type={player.playing ? 'pause' : 'play'} />
		</IconButton>
		<IconButton
			variant="tonal"
			width="narrow"
			size="m"
			title={m.playerPlayNextTrack()}
			disabled={!player.canPlayNext}
			onclick={player.playNext}
		>
			<Icon type="skipNext" />
		</IconButton>
	</ButtonGroup>

	<RepeatButton class="bg-[var(--color-secondaryContainer)] text-[var(--color-onSecondaryContainer)]" />
</div>
