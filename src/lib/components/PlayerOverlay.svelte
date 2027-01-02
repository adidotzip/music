<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity'
	import { goto } from '$app/navigation'
	import { resolve } from '$app/paths'
	import { appear } from '#lib/helpers/animations.ts'
	import { getItemLanguage } from '#lib/helpers/utils/text.ts'
	import Button from './Button.svelte'
	import Icon from './icon/Icon.svelte'
	import PlayerFavoriteButton from './player/buttons/PlayerFavoriteButton.svelte'
	import PlayNextButton from './player/buttons/PlayNextButton.svelte'
	import PlayToggleButton from './player/buttons/PlayToggleButton.svelte'
	import MainControls from './player/MainControls.svelte'
	import PlayerArtwork from './player/PlayerArtwork.svelte'
	import Timeline from './player/Timeline.svelte'
	import VolumeSlider from './player/VolumeSlider.svelte'

	const player = usePlayer()

	/**
	 * The same as the `roomy` variant in `app.css`. What only fits there is not created elsewhere,
	 * where its seek bar would be updated all the time without being seen.
	 */
	const isRoomy = new MediaQuery('(width >= 40rem) and (height >= 30rem)')

	const track = $derived(player.activeTrack)
	const nowPlaying = $derived(player.nowPlaying)
</script>

<div
	id="mini-player"
	data-part="mini-player"
	class="pointer-events-auto mx-auto w-full max-w-225 min-w-0 justify-between overflow-hidden rounded-2xl border border-primary/10 bg-secondaryContainer text-onSecondaryContainer contain-content view-name-[pl-card] roomy:h-auto roomy:rounded-3xl active-view-player:border-transparent"
>
	<div
		class="flex size-full min-w-0 flex-col items-center justify-between gap-3 roomy:px-4 roomy:pt-2 roomy:pb-4"
	>
		{#if isRoomy.current}
			<Timeline />
		{/if}
		<div
			class="grid h-min w-full min-w-0 grow grid-cols-[minmax(0,1fr)_max-content] items-center gap-2 roomy:grid-cols-[minmax(0,1fr)_max-content_minmax(0,1fr)]"
		>
			<div class="flex min-w-0 items-center">
				<Button
					as="a"
					href={resolve('/(app)/player')}
					onclick={(event) => {
						event.preventDefault()
						void goto(resolve('/(app)/player'))
					}}
					kind="blank"
					disabled={!track}
					tooltip={m.playerOpenFullPlayer()}
					ariaLabel={nowPlaying ? undefined : m.playerOpenFullPlayer()}
					class="group flex min-w-0 grow items-center rounded-lg pr-2 cramped:p-2 roomy:h-11 roomy:max-w-45"
				>
					<div
						class="relative -z-1 size-11 shrink-0 overflow-hidden rounded-lg bg-onSecondary active-view-player:view-name-[pl-artwork]"
					>
						{#if track}
							<PlayerArtwork class="size-full" />
						{/if}

						<Icon
							type="chevronUp"
							class={[
								'absolute inset-0 m-auto shrink-0 active-view-player:view-name-[pl-chevron-up]',
								track &&
									'scale-0 rounded-full bg-tertiary text-onTertiary transition-[transform,opacity] duration-200 [.group:hover_&]:scale-100',
							]}
						/>
					</div>

					{#if track && nowPlaying}
						{#key track.id}
							<div
								class="mr-1 ml-3 grid min-w-0 flex-1"
								lang={getItemLanguage(track.language)}
								in:appear={{ y: 6 }}
							>
								<div class="truncate text-body-md">
									{nowPlaying.title}
								</div>
								<div class="truncate text-body-sm">{nowPlaying.artist}</div>
							</div>
						{/key}
					{/if}
				</Button>

				<PlayerFavoriteButton />
			</div>

			{#if isRoomy.current}
				<MainControls class="justify-self-center" />

				<div class="ml-auto flex min-w-0 items-center justify-end gap-2">
					{#if player.canChangeVolume}
						<VolumeSlider />
					{/if}
				</div>
			{:else}
				<div class="ml-auto flex shrink-0 items-center gap-1.5 pr-1">
					<PlayToggleButton />

					<PlayNextButton class="max-xss:hidden" />
				</div>
			{/if}
		</div>
	</div>
</div>

<style lang="postcss">
	@reference '../../app.css';

	::view-transition-old(pl-chevron-up) {
		display: none;
	}

	@keyframes -global-view-pl-chevron-up-fade-in {
		from {
			opacity: 0;
			transform: scale(0);
		}
	}

	::view-transition-new(pl-chevron-up) {
		animation: view-pl-chevron-up-fade-in 125ms 225ms linear backwards;
	}
</style>
