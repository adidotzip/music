<script lang="ts">
	import { ButtonGroup, IconButton } from 'noph-ui'
	import { Icon } from 'noph-ui/icons'
	import RepeatButton from './buttons/RepeatButton.svelte'
	import ShuffleButton from './buttons/ShuffleButton.svelte'

	const { class: className }: { class?: ClassValue } = $props()
	const player = usePlayer()
</script>

<div class={['flex items-center gap-2', className]}>
	<ShuffleButton />

	<ButtonGroup aria-label="Playback">
		<IconButton
			variant="tonal"
			width="narrow"
			size="m"
			title={m.playerPlayPreviousTrack()}
			disabled={!player.canPlayPrev}
			onclick={player.playPrev}
		>
			<Icon>skip_previous</Icon>
		</IconButton>
		<IconButton
			variant="filled"
			width="wide"
			size="m"
			title={player.playing ? m.playerPause() : m.playerPlay()}
			disabled={!player.canTogglePlay}
			onclick={() => player.togglePlay()}
		>
			<Icon>{player.playing ? 'pause' : 'play_arrow'}</Icon>
		</IconButton>
		<IconButton
			variant="tonal"
			width="narrow"
			size="m"
			title={m.playerPlayNextTrack()}
			disabled={!player.canPlayNext}
			onclick={player.playNext}
		>
			<Icon>skip_next</Icon>
		</IconButton>
	</ButtonGroup>

	<RepeatButton />
</div>
