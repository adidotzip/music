<script lang="ts">
	import { innerWidth } from 'svelte/reactivity/window'
	import { resolve } from '$app/paths'
	import PlayPauseIcon from '#lib/components/animated-icons/PlayPauseIcon.svelte'
	import BackButton from '#lib/components/BackButton.svelte'
	import Button from '#lib/components/Button.svelte'
	import { createSongMenuItems } from '#lib/components/discovery/song-menu-items.ts'
	import { SongsController } from '#lib/components/discovery/songs-controller.svelte.ts'
	import IconButton from '#lib/components/IconButton.svelte'
	import MenuButton, { type MenuItem } from '#lib/components/MenuButton.svelte'
	import PlayerFavoriteButton from '#lib/components/player/buttons/PlayerFavoriteButton.svelte'
	import RepeatButton from '#lib/components/player/buttons/RepeatButton.svelte'
	import ShuffleButton from '#lib/components/player/buttons/ShuffleButton.svelte'
	import PlayerArtwork from '#lib/components/player/PlayerArtwork.svelte'
	import Timeline from '#lib/components/player/Timeline.svelte'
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
		// The heart is next to the title already.
		() => ({ addToFavorites: false }),
	)

	/** From here on the cover of a phone could no longer reach both edges of the window. */
	const PHONE_WIDTH = 480
	const isPhoneWidth = $derived((innerWidth.current ?? 0) <= PHONE_WIDTH)

	/** Proportions of the animated cover while there is one. Phones show it from edge to edge. */
	let motionRatio = $state<number>()
	const isImmersive = $derived(isPhoneWidth && motionRatio !== undefined)
	const origin = $derived(player.queue.origin)

	const menuItems = (): MenuItem[] => {
		if (streamedSong) {
			return createSongMenuItems(streamedSong, streamedSongs, dialogs, {
				hasFavoriteButton: true,
			})
		}

		return track ? getMenuItems(track, { index: 0, entryId: track.id }) : []
	}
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
	class:immersive={isImmersive}
	style:--motion-ratio={motionRatio}
>
	<div class="page-header flex h-16 shrink-0 items-center justify-between gap-2">
		<BackButton icon="chevronUp" class="surface rotate-180" />
		{#if origin}
			<span class="min-w-0 truncate text-center text-label-md text-onSurface/70">
				{m.playerPlayingFrom({ name: origin.name })}
			</span>
		{/if}
		<MenuButton {menuItems} class="surface" />
	</div>

	<div data-part="player-artwork" class="artwork-area grid min-h-35 grow place-items-center">
		<PlayerArtwork
			isLarge
			isTall={isPhoneWidth}
			onmotionchange={(ratio) => (motionRatio = ratio)}
			class="artwork rounded-2xl bg-onSecondary active-view-player:view-name-[pl-artwork]"
		/>
	</div>

	<div class="flex min-h-14 shrink-0 items-center gap-3">
		{@render description()}

		<PlayerFavoriteButton class="surface" />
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
						<PlayPauseIcon playing={player.playing} loading={player.loading} />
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
		<ShuffleButton />
		<RepeatButton />
		<IconButton
			icon="equalizer"
			tooltip={m.playerAudio()}
			aria-pressed={isAudioControlsOpen}
			class={isAudioControlsOpen ? 'surface' : undefined}
			onclick={() => (isAudioControlsOpen = !isAudioControlsOpen)}
		/>
		{@render lyricsLink()}
		{@render queueLink()}
	</div>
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

	/* The largest square that fits, on short displays the height is what limits it. */
	.artwork-area {
		container-type: size;
	}

	.artwork-area :global(.artwork) {
		width: min(100cqi, 100cqb);
	}

	/* Behind the header and the description, from edge to edge and up to the top of the display. */
	.immersive {
		/* Buttons have to stand out from any picture. */
		& .page-header :global(.surface) {
			background-color: --alpha(var(--color-surface) / 60%);
		}

		& .page-header > span {
			border-radius: var(--radius-4xl);
			padding: --spacing(1) --spacing(3);
			background-color: --alpha(var(--color-surface) / 60%);
			color: var(--color-onSurface);
		}

		& .artwork-area {
			container-type: normal;
		}

		& .artwork-area :global(.artwork) {
			position: absolute;
			top: 0;
			left: 0;
			z-index: -1;
			width: 100%;
			/* Cropped where there is no space for all of it, so that the edges are always reached. */
			height: min(100vw / var(--motion-ratio), 65dvh);
			aspect-ratio: auto;
			border-radius: 0;
			background: none;
			mask-image: linear-gradient(to bottom, #000 55%, transparent);
			animation: fade-in 400ms var(--ease-standard);
		}
	}
</style>
