<script lang="ts">
	import { resolve } from '$app/paths'
	import PlayPauseIcon from '#lib/components/animated-icons/PlayPauseIcon.svelte'
	import BackButton from '#lib/components/BackButton.svelte'
	import Button from '#lib/components/Button.svelte'
	import { createSongMenuItems } from '#lib/components/discovery/song-menu-items.ts'
	import { SongsController } from '#lib/components/discovery/songs-controller.svelte.ts'
	import IconButton from '#lib/components/IconButton.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import MenuButton, { type MenuItem } from '#lib/components/MenuButton.svelte'
	import PlayerDiscoveryActions from '#lib/components/player/buttons/PlayerDiscoveryActions.svelte'
	import PlayerFavoriteButton from '#lib/components/player/buttons/PlayerFavoriteButton.svelte'
	import RepeatButton from '#lib/components/player/buttons/RepeatButton.svelte'
	import ShuffleButton from '#lib/components/player/buttons/ShuffleButton.svelte'
	import PlayerArtwork from '#lib/components/player/PlayerArtwork.svelte'
	import Timeline from '#lib/components/player/Timeline.svelte'
	import Slider from '#lib/components/Slider.svelte'
	import { useTrackMenuItems } from '#lib/components/tracks/use-track-menu-items.ts'
	import { songFromTrack } from '#lib/discovery/song.ts'
	import { appear } from '#lib/helpers/animations.ts'
	import { getItemLanguage } from '#lib/helpers/utils/text.ts'

	interface Props {
		/** Volume and equalizer, shown in place of the playback controls. */
		audioControls: Snippet
		isAudioControlsOpen: boolean
		/** Called before the page with the lyrics, or the one with the queue and history opens. */
		onopenlyrics: () => void
		onopenlist: () => void
	}

	let {
		audioControls,
		isAudioControlsOpen = $bindable(),
		onopenlyrics,
		onopenlist,
	}: Props = $props()

	const player = usePlayer()
	const dialogs = useDialogsStore()

	const track = $derived(player.activeTrack)
	const nowPlaying = $derived(player.nowPlaying)
	/** Streamed songs are not in the library, so they have a menu of their own. */
	const streamedSong = $derived(
		track && 'youtubeVideoId' in track ? songFromTrack(track, track.youtubeVideoId) : undefined,
	)

	const streamedSongs = new SongsController(player, () => (streamedSong ? [streamedSong] : []))
	const { getMenuItems } = useTrackMenuItems(
		() => null,
		() => ({}),
	)

	/**
	 * Proportions of the animated cover while there is one. It then fills the top of the page,
	 * and the controls step back to leave the stage to it.
	 */
	let motionRatio = $state<number>()
	const origin = $derived(player.queue.origin)

	const menuItems = (): MenuItem[] => {
		if (streamedSong) {
			return createSongMenuItems(streamedSong, streamedSongs, dialogs)
		}

		return track ? getMenuItems(track, { index: 0, entryId: track.id }) : []
	}

	const views = [
		{ isAudio: false, icon: 'musicNote', label: m.playerPlaybackControls() },
		{ isAudio: true, icon: 'equalizer', label: m.playerAudio() },
	] as const
</script>

{#snippet description()}
	{#if nowPlaying}
		{#key track?.id}
			<div class="grid min-w-0 grow" lang={getItemLanguage(track?.language)} in:appear={{ y: 8 }}>
				<div class="truncate text-headline-sm font-semibold">{nowPlaying.title}</div>
				<div class="truncate text-body-lg text-onSurface/70">{nowPlaying.artist}</div>
			</div>
		{/key}
	{/if}
{/snippet}

{#snippet queueLink()}
	<IconButton
		as="a"
		href={resolve('/(app)/player/queue')}
		icon="playlistMusic"
		tooltip={m.playerOpenQueue()}
		onclick={onopenlist}
	/>
{/snippet}

{#snippet lyricsLink()}
	<IconButton
		as="a"
		href={resolve('/(app)/player/queue')}
		icon="lyrics"
		tooltip={m.playerLyrics()}
		onclick={onopenlyrics}
	/>
{/snippet}

<div
	data-part="player"
	class="phone-player relative isolate mx-auto flex w-full max-w-120 grow flex-col gap-5 px-5"
	class:immersive={motionRatio !== undefined}
	style:--motion-ratio={motionRatio}
>
	{#if motionRatio !== undefined}
		<div class="flex h-16 shrink-0 justify-center">
			<BackButton class="h-full! w-full! min-w-0 flex-col gap-2 rounded-lg!">
				<span class="h-1 w-9 shrink-0 rounded-full bg-current"></span>
				{#if origin}
					<span class="max-w-full truncate px-4 text-label-md">
						{m.playerPlayingFrom({ name: origin.name })}
					</span>
				{/if}
			</BackButton>
		</div>
	{:else}
		<div class="grid h-16 shrink-0 grid-cols-[1fr_max-content_1fr] items-center">
			<BackButton icon="chevronUp" class="surface rotate-180" />

			<div class="connected" role="group" aria-label={m.playerViews()}>
				{#each views as { isAudio, icon, label } (icon)}
					<IconButton
						{icon}
						tooltip={label}
						aria-pressed={isAudio === isAudioControlsOpen}
						onclick={() => (isAudioControlsOpen = isAudio)}
					/>
				{/each}
			</div>

			<IconButton
				as="a"
				href={resolve('/(app)/player/history')}
				icon="restore"
				tooltip={m.playerOpenHistory()}
				class="surface justify-self-end"
				onclick={onopenlist}
			/>
		</div>
	{/if}

	<div data-part="player-artwork" class="artwork-area grid min-h-35 grow place-items-center">
		<PlayerArtwork
			isLarge
			isTall
			onmotionchange={(ratio) => (motionRatio = ratio)}
			class="artwork rounded-2xl bg-onSecondary active-view-player:view-name-[pl-artwork]"
		/>
	</div>

	{#if motionRatio !== undefined}
		<div class="flex min-h-14 shrink-0 items-center">
			{@render description()}
			<PlayerFavoriteButton />
			<MenuButton {menuItems} />
		</div>

		<Timeline isStacked />

		<div class="flex shrink-0 items-center justify-evenly">
			<IconButton
				tooltip={m.playerPlayPreviousTrack()}
				class="size-16!"
				disabled={!player.canPlayPrev}
				onclick={player.playPrev}
			>
				<Icon type="skipPrevious" class="size-11" />
			</IconButton>
			<IconButton
				tooltip={player.playing ? m.playerPause() : m.playerPlay()}
				class="size-18!"
				disabled={!player.canTogglePlay}
				onclick={player.togglePlay}
			>
				<Icon type={player.playing ? 'pause' : 'play'} class="size-15" />
			</IconButton>
			<IconButton
				tooltip={m.playerPlayNextTrack()}
				class="size-16!"
				disabled={!player.canPlayNext}
				onclick={player.playNext}
			>
				<Icon type="skipNext" class="size-11" />
			</IconButton>
		</div>

		{#if player.canChangeVolume}
			<div class="volume flex shrink-0 items-center gap-3">
				<Icon type="volumeMid" class="size-5" />
				<Slider thin label={m.playerVolume()} bind:value={player.volume} />
				<Icon type="volumeHigh" class="size-5" />
			</div>
		{/if}

		<div class="flex shrink-0 items-center justify-between">
			<ShuffleButton />
			{@render lyricsLink()}
			<IconButton
				icon="equalizer"
				tooltip={m.equalizerTitle()}
				onclick={() => dialogs.openDialog('equalizer')}
			/>
			{@render queueLink()}
			<RepeatButton />
		</div>
	{:else}
		<div class="flex min-h-14 shrink-0 items-center gap-3">
			{@render description()}

			<div class="connected shrink-0">
				<PlayerDiscoveryActions />
				<PlayerFavoriteButton />
			</div>
		</div>

		<div class="flex min-h-38 shrink-0 flex-col justify-center">
			{#if isAudioControlsOpen}
				{@render audioControls()}
			{:else}
				<div class="flex flex-col gap-3" in:appear={{ duration: 140 }}>
					<Timeline isStacked />

					<div class="flex h-17 gap-2">
						<IconButton
							icon="skipPrevious"
							tooltip={m.playerPlayPreviousTrack()}
							class="surface h-full! w-17! max-xs:w-14!"
							disabled={!player.canPlayPrev}
							onclick={player.playPrev}
						/>
						<Button
							kind="blank"
							class={[
								'flex h-full min-w-0 grow items-center justify-center gap-2 rounded-full px-3 bg-onSurface text-title-lg font-semibold text-surface max-xs:text-title-md',
								!player.canTogglePlay && 'opacity-54',
							]}
							disabled={!player.canTogglePlay}
							onclick={player.togglePlay}
						>
							<PlayPauseIcon playing={player.playing} />
							<span class="truncate">{player.playing ? m.playerPause() : m.playerPlay()}</span>
						</Button>
						<IconButton
							icon="skipNext"
							tooltip={m.playerPlayNextTrack()}
							class="surface h-full! w-17! max-xs:w-14!"
							disabled={!player.canPlayNext}
							onclick={player.playNext}
						/>
					</div>
				</div>
			{/if}
		</div>

		<div class="flex shrink-0 items-center justify-between pt-2">
			<div class="connected">
				{@render queueLink()}
				<ShuffleButton />
				{@render lyricsLink()}
				<RepeatButton />
			</div>

			<MenuButton
				{menuItems}
				alignment={{ horizontal: 'right', vertical: 'bottom' }}
				class="surface"
			/>
		</div>
	{/if}
</div>

<style lang="postcss">
	@reference '../../../app.css';

	.phone-player {
		/* The cover colors the page, neutral controls stay readable on all of them. */
		--color-primary: var(--color-onSurface);
		--control-color: --alpha(var(--color-onSurface) / 16%);
		padding-top: var(--safe-area-inset-top);
		padding-bottom: calc(--spacing(6) + var(--safe-area-max-inset-bottom));
	}

	.phone-player :global(.surface) {
		background-color: var(--control-color);
	}

	.connected {
		display: flex;
		gap: --spacing(0.5);

		& > :global(*) {
			width: --spacing(13);
			border-radius: var(--radius-sm);
			background-color: var(--control-color);
		}

		& > :global(:first-child) {
			border-start-start-radius: --spacing(6);
			border-end-start-radius: --spacing(6);
		}

		& > :global(:last-child) {
			border-start-end-radius: --spacing(6);
			border-end-end-radius: --spacing(6);
		}

		& > :global([aria-pressed='true']) {
			background-color: var(--color-onSurface);
			color: var(--color-surface);
		}
	}

	/* The largest square that fits, on short displays the height is what limits it. */
	.artwork-area {
		container-type: size;
	}

	.artwork-area :global(.artwork) {
		width: min(100cqi, 100cqb);
	}

	/* Short displays have no room for it, and phones have buttons for the volume. */
	@media (height < 40rem) {
		.volume {
			display: none;
		}
	}

	/* Behind the header and the description, from edge to edge and up to the top of the display. */
	.immersive {
		& .artwork-area {
			container-type: normal;
		}

		& .artwork-area :global(.artwork) {
			position: absolute;
			top: 0;
			left: 50%;
			z-index: -1;
			translate: -50%;
			width: 100vw;
			aspect-ratio: var(--motion-ratio);
			max-height: 65dvh;
			border-radius: 0;
			background: none;
			mask-image: linear-gradient(to bottom, #000 55%, transparent);
			animation: fade-in 400ms var(--ease-standard);
		}
	}
</style>
