<script lang="ts">
	import { goto } from '$app/navigation'
	import { resolve } from '$app/paths'
	import { page } from '$app/state'
	import BackButton from '#lib/components/BackButton.svelte'
	import Button from '#lib/components/Button.svelte'
	import ConnectedButtons from '#lib/components/ConnectedButtons.svelte'
	import Header from '#lib/components/Header.svelte'
	import IconButton from '#lib/components/IconButton.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import ListDetailsLayout from '#lib/components/ListDetailsLayout.svelte'
	import PlayerDiscoveryActions from '#lib/components/player/buttons/PlayerDiscoveryActions.svelte'
	import PlayerFavoriteButton from '#lib/components/player/buttons/PlayerFavoriteButton.svelte'
	import LyricsSection from '#lib/components/player/LyricsSection.svelte'
	import MainControls from '#lib/components/player/MainControls.svelte'
	import PlayerArtwork from '#lib/components/player/PlayerArtwork.svelte'
	import PlayerBackground from '#lib/components/player/PlayerBackground.svelte'
	import Timeline from '#lib/components/player/Timeline.svelte'
	import ScrollContainer from '#lib/components/ScrollContainer.svelte'
	import Slider from '#lib/components/Slider.svelte'
	import { initPageQueries } from '#lib/db/query/page-query.svelte.ts'
	import { appear } from '#lib/helpers/animations.ts'
	import { getItemLanguage } from '#lib/helpers/utils/text.ts'
	import { clearPlayHistory } from '#lib/library/play-history-actions.ts'
	import type { BuiltinEqPresetKey } from '#lib/stores/player/equalizer.svelte.ts'
	import HistoryList from './HistoryList.svelte'
	import { getLayoutProps } from './layout-props.ts'
	import PhonePlayer from './PhonePlayer.svelte'
	import QueueList from './QueueList.svelte'

	const { data, children } = $props()

	initPageQueries(() => data)

	const player = usePlayer()
	const dialogs = useDialogsStore()
	const nowPlaying = $derived(player.nowPlaying)

	$effect(() => {
		if (!player.hasActiveEntry) {
			void goto(resolve('/(app)/library/[[slug=libraryEntities]]', { slug: 'tracks' }), {
				replace: true,
			})
		}
	})
	let isAudioControlsOpen = $state(false)
	let isLyricsTabOpen = $state(true)
	const isSelectedTabQueue = $derived(
		page.route.id === '/(app)/player' || page.route.id === '/(app)/player/queue',
	)

	type PlayerTab = 'queue' | 'history' | 'lyrics'

	const activePlayerTab: PlayerTab = $derived.by(() => {
		if (isLyricsTabOpen) {
			return 'lyrics'
		}

		return isSelectedTabQueue ? 'queue' : 'history'
	})

	const playerTabs: { value: PlayerTab; label: string }[] = [
		{ value: 'queue', label: m.queue() },
		{ value: 'history', label: m.playerHistory() },
		{ value: 'lyrics', label: m.playerLyrics() },
	]

	const openPlayerTab = (tab: PlayerTab) => {
		isLyricsTabOpen = tab === 'lyrics'
		if (tab === 'queue') {
			void goto(resolve('/(app)/player/queue'), { replace: true })
		} else if (tab === 'history') {
			void goto(resolve('/(app)/player/history'), { replace: true })
		}
	}

	const { isCompactHorizontal, isCompactVertical, layoutMode } = $derived(
		getLayoutProps(page.route.id),
	)

	const toggleAudioControls = () => {
		isAudioControlsOpen = !isAudioControlsOpen
	}

	const equalizerPresetLabel = $derived.by(() => {
		const labels: Record<BuiltinEqPresetKey, string> = {
			flat: m.equalizerPresetFlat(),
			bassBoost: m.equalizerPresetBassBoost(),
			trebleBoost: m.equalizerPresetTrebleBoost(),
			rock: m.equalizerPresetRock(),
			pop: m.equalizerPresetPop(),
			jazz: m.equalizerPresetJazz(),
			classical: m.equalizerPresetClassical(),
			electronic: m.equalizerPresetElectronic(),
			acoustic: m.equalizerPresetAcoustic(),
		}

		const preset = player.equalizer.selectedPreset

		return preset ? labels[preset] : m.equalizerPresetCustom()
	})
</script>

{#snippet audioControls()}
	<div class="flex min-h-38 flex-col justify-center gap-2 px-4" in:appear={{ duration: 140 }}>
		{#if player.canChangeVolume}
			<div class="grid grid-cols-[max-content_minmax(0,1fr)_max-content] items-center gap-2">
				<IconButton
					icon="volumeMid"
					tooltip={m.playerDecreaseVolume()}
					onclick={() => (player.volume -= 10)}
				/>

				<Slider label={m.playerVolume()} bind:value={player.volume} />

				<IconButton
					icon="volumeHigh"
					tooltip={m.playerIncreaseVolume()}
					onclick={() => (player.volume += 10)}
				/>
			</div>

			<div class="border-t border-onSecondaryContainer/10"></div>
		{/if}

		<Button
			kind="blank"
			class="flex h-10 w-full items-center gap-1 rounded-lg pl-2 text-body-md"
			onclick={() => {
				dialogs.openDialog('equalizer')
			}}
		>
			<div>{m.equalizerTitle()}</div>

			<div class="ml-auto text-onSecondaryContainer">{equalizerPresetLabel}</div>

			<Icon type="chevronRight" />
		</Button>
	</div>
{/snippet}

{#snippet phonePlayerSnippet()}
	<PhonePlayer
		{audioControls}
		bind:isAudioControlsOpen
		onopenlyrics={() => (isLyricsTabOpen = true)}
		onopenlist={() => (isLyricsTabOpen = false)}
	/>
{/snippet}

{#snippet playerSnippet()}
	<div
		data-part="player"
		class={[
			layoutMode === 'both' && 'w-100 2xl:w-[28dvw]',
			layoutMode === 'list' && 'mx-auto w-full',
			'player-content safe-area-x relative isolate z-0 grow items-center gap-x-6 overflow-clip pb-6',
			isCompactVertical && !isCompactHorizontal && 'player-content-horizontal',
		]}
	>
		<div
			class={[
				isCompactVertical && !isCompactHorizontal ? 'absolute top-(--safe-area-inset-top) left-0 h-14' : 'h-16',
				'relative z-1 flex w-full items-center justify-between gap-2 px-4 [grid-area:header]',
			]}
		>
			<BackButton />

			<div class="absolute inset-0 m-auto flex size-max items-center text-title-lg">
				{m.player()}
			</div>
		</div>

		<div
			data-part="player-artwork"
			class="player-artwork-section relative z-1 h-full w-full px-4 [grid-area:artwork]"
		>
			<div class="artwork-area grid size-full place-items-center">
				<PlayerArtwork
					isLarge
					class="artwork rounded-3xl bg-onSecondary active-view-player:view-name-[pl-artwork]"
				/>
			</div>

			<div class="flex min-h-18 w-full shrink-0 items-center">
				{#if nowPlaying}
					<div class="grid overflow-hidden" lang={getItemLanguage(player.activeTrack?.language)}>
						<div class="truncate text-title-lg">{nowPlaying.title}</div>
						<div class="truncate text-body-md text-onSecondaryContainer">
							{[nowPlaying.artist, nowPlaying.album].filter(Boolean).join(' · ')}
						</div>
					</div>
				{/if}

				<div class="ml-auto flex gap-1">
					<PlayerDiscoveryActions />
					<PlayerFavoriteButton />
				</div>
			</div>
		</div>

		<div class="relative z-1 mt-2 flex w-full flex-col [grid-area:controls]">
			<div class="controls-switcher">
				{#if isAudioControlsOpen}
					{@render audioControls()}
				{:else}
					<div class="flex flex-col gap-6 px-4 py-5" in:appear={{ duration: 140 }}>
						<Timeline class="w-full" />

						<MainControls class="w-full justify-between" />
					</div>
				{/if}
			</div>

			<div
				class="player-controls-footer grid grid-cols-[minmax(0,max-content)_minmax(0,1fr)_minmax(0,max-content)] items-center gap-2 border-t border-onSecondaryContainer/10 px-3 pt-4 sm:px-4 sm:pt-5"
			>
				<Button kind={isAudioControlsOpen ? 'toned' : 'toned-low'} onclick={toggleAudioControls}>
					{#if isAudioControlsOpen}
						<Icon type="musicNote" />

						{m.playerPlaybackControls()}
					{:else}
						<Icon type="volumeHigh" />

						{m.playerAudio()}
					{/if}
				</Button>

				{#if layoutMode === 'list'}
					<Button
						as="a"
						href={resolve('/(app)/player/queue')}
						kind="toned-low"
						class="col-start-2 min-w-0 gap-1 px-3 text-label-md [&_svg]:size-5"
						onclick={() => (isLyricsTabOpen = true)}
					>
						{m.playerLyrics()}
						<Icon type="musicNote" />
					</Button>
					<Button
						as="a"
						href={resolve('/(app)/player/queue')}
						kind="toned-low"
						class="col-start-3 min-w-0 gap-1 px-3 text-label-md [&_svg]:size-5"
						onclick={() => (isLyricsTabOpen = false)}
					>
						{m.playerNextUp()}
						<Icon type="trayFull" />
					</Button>
				{/if}
			</div>
		</div>
	</div>
{/snippet}

{#snippet queueSnippet()}
	<!--
		For view transition to work correctly we need to clip the captured element size
		so we can't use root scroller here.
	-->
	<ScrollContainer
		class="flex h-dvh scroll-pt-(--app-header-height) scrollbar-gutter-stable flex-col overflow-auto contain-strict"
	>
		<Header
			mode="sticky"
			isCentered
			noBackButton={layoutMode !== 'details'}
			class={(isElevated) => [
				'border-b !bg-transparent !backdrop-blur-none',
				isElevated ? 'border-outlineVariant/20' : 'border-transparent',
			]}
		>
			<div class="flex min-w-0 grow justify-center">
				<ConnectedButtons
					label={m.playerViews()}
					items={playerTabs}
					value={activePlayerTab}
					onchange={openPlayerTab}
					class="min-w-0"
				/>
			</div>

			{#if !isSelectedTabQueue}
				<IconButton
					tooltip={m.playerClearHistory()}
					disabled={data.historyTrackIds.value.length === 0}
					icon="trayRemove"
					onclick={() => void clearPlayHistory()}
				/>
			{:else if layoutMode === 'details'}
				<!-- Keeps the tabs in the center, and in place when the history opens. -->
				<div class="w-11 shrink-0"></div>
			{/if}
		</Header>

		<!-- Lyrics scroll on their own and must fit, the lists scroll with this container. -->
		<div class={['flex w-full grow flex-col', isLyricsTabOpen && 'min-h-0']}>
			<div
				class="flex min-h-0 grow p-4 pb-[calc(calc(var(--spacing, 0.25rem) * 4)+var(--safe-area-max-inset-bottom))]"
			>
				{#if isLyricsTabOpen}
					<div class="min-h-0 w-full flex-1">
						<LyricsSection />
					</div>
				{:else if isSelectedTabQueue}
					<QueueList />
				{:else}
					<HistoryList items={data.historyTrackIds.value} />
				{/if}
			</div>
		</div>
	</ScrollContainer>
{/snippet}

<div class="relative isolate flex min-h-dvh w-full flex-col overflow-hidden">
	<PlayerBackground class="fixed inset-0 z-0" {layoutMode} />
	<div class="relative z-1 flex min-h-dvh w-full flex-1 flex-col">
		<ListDetailsLayout
			id="full-player"
			mode={layoutMode}
			class={[
		'relative z-1 grow active-view-player:view-name-[pl-card]',
	]}
			list={isCompactHorizontal ? phonePlayerSnippet : playerSnippet}
			details={queueSnippet}
			noListStableGutter
			noPlayerOverlayPadding
		/>
	</div>
</div>

<!-- Only used to prevent "tag missing — inner content will not be rendered" build warning -->
{@render children?.()}

<style lang="postcss">
	@reference '../../../app.css';

	.player-content {
		padding-top: var(--safe-area-inset-top);
		padding-bottom: calc(calc(var(--spacing, 0.25rem) * 6) + var(--safe-area-max-inset-bottom));
		display: grid;
		/* The cover takes what the controls leave, so that all of them stay on the display. */
		height: 100dvh;
		min-height: --spacing(120);
		grid-template-columns: 1fr;
		grid-template-rows: max-content minmax(calc(var(--spacing, 0.25rem) * 35), 1fr) auto;
		grid-template-areas: 'header' 'artwork' 'controls';
	}

	.player-content-horizontal {
		min-height: --spacing(70);
		grid-template-columns: 1fr minmax(0, calc(var(--spacing, 0.25rem) * 75)) minmax(
				0,
				calc(var(--spacing, 0.25rem) * 125)
			) 1fr;
		grid-template-rows: max-content 1fr;
		grid-template-areas:
			'header header header header'
			'. artwork controls .';
	}

	.player-artwork-section {
		min-height: 0;
		display: grid;
		grid-template-rows: minmax(0, 1fr) max-content;
		align-content: center;
		gap: calc(var(--spacing, 0.25rem) * 4);
	}

	.artwork-area {
		container-type: size;
	}

	.artwork-area :global(.artwork) {
		width: min(100cqi, 100cqb, --spacing(90));
	}

	.player-artwork-section > :last-child {
		min-width: 0;
	}

	.controls-switcher {
		min-height: calc(var(--spacing, 0.25rem) * 38);
	}

	.player-controls-footer {
		column-gap: 0.5rem;
		min-width: 0;
		margin-top: clamp(calc(var(--spacing, 0.25rem) * 4), 3dvh, calc(var(--spacing, 0.25rem) * 6));
	}

	@keyframes -global-view-player-container-rounded {
		from {
			border-radius: var(--vt-pl-card-from-radius);
		}
		to {
			border-radius: var(--vt-pl-card-to-radius);
		}
	}

	@keyframes -global-view-player-card-morph-enter {
		from {
			width: var(--mp-width);
			height: var(--mp-height);
			translate: var(--mp-left) calc(var(--mp-bottom) - var(--mp-height));
		}
		to {
			width: 100dvw;
			height: 100dvh;
			translate: 0 0;
		}
	}

	@keyframes -global-view-player-card-morph-exit {
		from {
			width: 100dvw;
			height: 100dvh;
			translate: 0 0;
		}
		to {
			width: var(--mp-width);
			height: var(--mp-height);
			translate: var(--mp-left) calc(var(--mp-bottom) - var(--mp-height));
		}
	}

	:global(html:active-view-transition-type(player)) {
		--vt-pl-card-radius: var(--radius-2xl);
		@media (width >= 40rem) {
			--vt-pl-card-radius: var(--radius-3xl);
		}

		&::view-transition-group(pl-card) {
			overflow: clip;
			background: var(--color-secondaryContainer);
			top: 0;
			left: 0;
			transform: none;
			height: 100%;
			animation:
				view-player-container-rounded 400ms var(--ease-standard) forwards,
				var(--vt-pl-card-morph-ani) 400ms var(--ease-standard) forwards;
		}

		&::view-transition-old(pl-card),
		&::view-transition-new(pl-card) {
			overflow: clip;
		}

		&::view-transition-old(pl-card) {
			animation: fade-out 75ms linear forwards;
		}

		&::view-transition-new(pl-card) {
			animation: fade-in 325ms 75ms linear both;
		}

		&:active-view-transition-type(forwards) {
			--vt-pl-card-from-radius: var(--vt-pl-card-radius);
			--vt-pl-card-to-radius: 0;
			--vt-pl-card-morph-ani: view-player-card-morph-enter;

			&::view-transition-old(pl-card) {
				object-fit: contain;
			}

			&::view-transition-new(pl-card) {
				object-fit: cover;
			}
		}

		&:active-view-transition-type(backwards) {
			--vt-pl-card-from-radius: 0;
			--vt-pl-card-to-radius: var(--vt-pl-card-radius);
			--vt-pl-card-morph-ani: view-player-card-morph-exit;

			&::view-transition-old(pl-card) {
				object-fit: cover;
			}

			&::view-transition-new(pl-card) {
				object-fit: contain;
			}
		}

		&::view-transition-group(pl-artwork) {
			animation-duration: 400ms;
			animation-timing-function: var(--ease-standard);
		}
	}
</style>
