<script lang="ts">
	import { ButtonGroup, IconButton } from 'noph-ui'
	import MaterialIcon from '#lib/components/icon/MaterialIcon.svelte'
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
			<MaterialIcon name="skip_previous" />
		</IconButton>
		<IconButton
			variant="filled"
			width="wide"
			size="m"
			title={player.playing ? m.playerPause() : m.playerPlay()}
			disabled={!player.canTogglePlay}
			onclick={() => player.togglePlay()}
		>
			<MaterialIcon name={player.playing ? 'pause' : 'play_arrow'} />
		</IconButton>
		<IconButton
			variant="tonal"
			width="narrow"
			size="m"
			title={m.playerPlayNextTrack()}
			disabled={!player.canPlayNext}
			onclick={player.playNext}
		>
			<MaterialIcon name="skip_next" />
		</IconButton>
	</ButtonGroup>

	<RepeatButton />
</div>
