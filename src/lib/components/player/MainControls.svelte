<script lang="ts">
	import { ButtonGroup, IconButton } from 'noph-ui'
	import { sharedAxisTransition } from 'm3-svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import RepeatButton from './buttons/RepeatButton.svelte'
	import ShuffleButton from './buttons/ShuffleButton.svelte'

	const { class: className }: { class?: ClassValue } = $props()
	const player = usePlayer()
</script>

<div
	style="--np-color-primary: var(--color-primary); --np-color-on-primary: var(--color-onPrimary); --np-color-primary-container: var(--color-primaryContainer); --np-color-on-primary-container: var(--color-onPrimaryContainer); --np-color-secondary: var(--color-secondary); --np-color-on-secondary: var(--color-onSecondary); --np-color-secondary-container: var(--color-secondaryContainer); --np-color-on-secondary-container: var(--color-onSecondaryContainer);"
	class={['flex items-center gap-2', className]}
>
	<ShuffleButton />

	<ButtonGroup aria-label="Playback">
		<IconButton
			variant="tonal"
			width="narrow"
			size="m"
			class="!bg-secondaryContainer !text-onSecondaryContainer"
			title={m.playerPlayPreviousTrack()}
			disabled={!player.canPlayPrev}
			onclick={player.playPrev}
		>
			<Icon type="skipPrevious" class="!text-onSecondaryContainer" />
		</IconButton>
		<IconButton
			variant="filled"
			width="wide"
			size="m"
			title={player.playing ? m.playerPause() : m.playerPlay()}
			disabled={!player.canTogglePlay}
			onclick={() => player.togglePlay()}
		>
			{#if player.playing}
				<span
					class="inline-flex size-6 items-center justify-center"
					transition:sharedAxisTransition={{ direction: 'Y', rightSeam: false }}
				>
					<Icon type="pause" />
				</span>
			{:else}
				<span
					class="inline-flex size-6 items-center justify-center"
					transition:sharedAxisTransition={{ direction: 'Y', rightSeam: true }}
				>
					<Icon type="play" />
				</span>
			{/if}
		</IconButton>
		<IconButton
			variant="tonal"
			width="narrow"
			size="m"
			class="!bg-secondaryContainer !text-onSecondaryContainer"
			title={m.playerPlayNextTrack()}
			disabled={!player.canPlayNext}
			onclick={player.playNext}
		>
			<Icon type="skipNext" class="!text-onSecondaryContainer" />
		</IconButton>
	</ButtonGroup>

	<RepeatButton />
</div>
