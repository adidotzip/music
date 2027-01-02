<script lang="ts">
	import { browser } from '$app/env'
	import { resolve } from '$app/paths'
	import { navigating, page } from '$app/state'
	import Button from '#lib/components/Button.svelte'
	import {
		APP_DIALOGS_COMPONENTS_MAP,
		APP_DIALOGS_KEYS,
	} from '#lib/components/global-dialogs/dialogs.ts'
	import { DialogsStore } from '#lib/components/global-dialogs/store.svelte.ts'
	import { setDialogsStoreContext } from '#lib/components/global-dialogs/use-store.ts'
	import Icon from '#lib/components/icon/Icon.svelte'
	import MobileNavigation from '#lib/components/MobileNavigation.svelte'
	import MenuRenderer, { setupGlobalMenu } from '#lib/components/menu/MenuRenderer.svelte'
	import { getMobileDestination, SEARCH_HASH } from '#lib/components/mobile-destination.ts'
	import PlayerOverlay from '#lib/components/PlayerOverlay.svelte'
	import Seo from '#lib/components/Seo.svelte'
	import SnackbarRenderer from '#lib/components/snackbar/SnackbarRenderer.svelte'
	import { onViewTransitionPrepare } from '#lib/components/view-transitions.svelte.ts'
	import WelcomeScreen from '#lib/components/WelcomeScreen.svelte'
	import type { LibraryStoreName } from '#lib/db/entities.ts'
	import { appear } from '#lib/helpers/animations.ts'
	import { isSpaceKeyTarget } from '#lib/helpers/input.ts'
	import { ensureLibraryLinks } from '#lib/library/links.ts'
	import { isMobile } from '#lib/platform/ua.ts'
	import { PlayerStore } from '#lib/stores/player/player.svelte.ts'
	import { setPlayerStoreContext } from '#lib/stores/player/use-store.ts'
	import AudioDropZone from './layout/AudioDropZone.svelte'
	import { setupAppInstallPromptListeners } from './layout/app-install-prompt.ts'
	import { describeDocument } from './layout/describe-document.svelte.ts'
	import { scheduleLyricsCleanup } from './layout/schedule-lyrics-cleanup.ts'
	import {
		type DirectoriesPermissionPromptSnackbarArg,
		setupDirectoriesPermissionPrompt,
	} from './layout/setup-directories-permission-prompt.svelte.ts'
	import { setupTheme } from './layout/setup-theme.svelte.ts'
	import { suppressBrowserMenu } from './layout/suppress-browser-menu.svelte.ts'

	// These context are in different files from their implementation
	// to allow better trees shaking and inlining
	const player = setPlayerStoreContext(new PlayerStore())
	const dialogs = setDialogsStoreContext(new DialogsStore())

	$effect(() => () => {
		// Cleanup
		player.dispose()
	})

	if (import.meta.hot) {
		import.meta.hot.dispose(() => {
			player.dispose()
		})
	}

	setupTheme()
	suppressBrowserMenu()
	setupGlobalMenu()
	setupAppInstallPromptListeners()
	scheduleLyricsCleanup()
	describeDocument(player)

	const { children } = $props()

	let footerHeight = $state(0)
	const isHandHeldDevice = isMobile()

	const mobileDestination = $derived(
		isHandHeldDevice
			? getMobileDestination({
					routeId: page.route.id,
					slug: page.params.slug,
					hash: page.url.hash,
				})
			: undefined,
	)
	const isBottomNavShown = $derived(mobileDestination !== undefined)
	/** Phones have no space for a player that has nothing to play. */
	const isMiniPlayerShown = $derived(
		!(page.data.noPlayerOverlay || (isHandHeldDevice && !player.canTogglePlay)),
	)

	/** Returning to the library opens the collection that was looked at last. */
	let lastCollection = $state<LibraryStoreName>('tracks')
	$effect(() => {
		const { slug } = page.params
		if (slug && mobileDestination === 'library') {
			lastCollection = slug
		}
	})

	const getLibraryHref = (slug: LibraryStoreName) =>
		resolve('/(app)/library/[[slug=libraryEntities]]', { slug })
	const mobileHrefs = $derived({
		search: `${getLibraryHref('tracks')}${SEARCH_HASH}`,
		home: resolve('/(app)/home'),
		discovery: resolve('/(app)/discovery'),
		library: getLibraryHref(lastCollection),
		settings: resolve('/(app)/settings'),
	})

	$effect(() => {
		document.documentElement.style.setProperty('--bottom-overlay-height', `${footerHeight}px`)
	})

	onViewTransitionPrepare((_state, match) => {
		if (match.view === 'player') {
			const target = document.querySelector('#mini-player')
			const rect = target?.getBoundingClientRect()

			if (!rect) {
				return
			}

			const setProperty = (name: keyof DOMRect) => {
				document.documentElement.style.setProperty(`--mp-${name}`, `${rect[name]}px`)
			}

			setProperty('left')
			setProperty('bottom')
			setProperty('width')
			setProperty('height')
		}
	})

	if (browser) {
		// Only takes a while once, after an update from a version without links.
		ensureLibraryLinks().catch((error: unknown) => {
			console.error('Could not link the songs to their albums and artists', error)
		})
		void setupDirectoriesPermissionPrompt(directoriesPermissionSnackbar)
	}
</script>

<Seo />

<WelcomeScreen />

{#snippet directoriesPermissionSnackbar({ dirs, dismiss }: DirectoriesPermissionPromptSnackbarArg)}
	<div class="flex w-full flex-col gap-1 pt-2 pb-1">
		<div>
			<div>{m.libraryDirPromptBrowserPermission()}</div>
			<div class="text-body-sm opacity-54">
				{m.libraryDirPromptExplanation()}
			</div>
		</div>

		<!-- Showing only subset at the time so snackbar does not take up the whole screen -->
		{#each dirs().slice(0, 3) as dir}
			<div class="flex items-center justify-between gap-2">
				<Icon type="folder" class="size-4 text-tertiaryContainer" />

				<div class="truncate">
					{dir.name}
				</div>

				<Button kind="flat" class="ml-auto w-24 shrink-0 text-inversePrimary!" onclick={dir.action}>
					{m.libraryDirPromptGrant()}
				</Button>
			</div>
		{/each}

		<Button kind="flat" class="text-inversePrimary!" onclick={dismiss}>
			{m.dismiss()}
		</Button>
	</div>
{/snippet}

<svelte:window
	onkeydown={(e) => {
		if (e.key === ' ' && !isSpaceKeyTarget(e.target)) {
			e.preventDefault()

			// Holding the key down must not start and stop the music over and over.
			if (!e.repeat) {
				player.togglePlay()
			}
		}
	}}
/>

{#if navigating?.to}
	<div
		class="page-loading-indicator fixed inset-x-0 top-(--safe-area-inset-top) z-20 h-1 bg-tertiary/40"
	>
		<div
			class="page-loading-indicator-bar h-1 w-full origin-top-left overflow-hidden bg-onTertiaryContainer"
		></div>
	</div>
{/if}

{@render children()}

<AudioDropZone />

<div
	class="page-overlay-container safe-area-x pointer-events-none fixed inset-x-0 grid gap-y-2 overflow-hidden"
>
	<SnackbarRenderer />

	<div
		bind:clientHeight={footerHeight}
		class="persistent-footer col-[1/6] grid grid-cols-subgrid gap-y-2 pb-(--safe-area-max-inset-bottom)"
		class:has-bottom-navigation={isBottomNavShown}
	>
		{#if isMiniPlayerShown}
			<div class="overlay-content col-[2/5] mb-2" in:appear={{ y: 24, duration: 300 }}>
				<PlayerOverlay />
			</div>
		{/if}

		{#if isBottomNavShown}
			<MobileNavigation active={mobileDestination} hrefs={mobileHrefs} class="col-[1/6] mb-2" />
		{/if}
	</div>
</div>

<div class="pointer-events-none fixed inset-0 z-10">
	<MenuRenderer />
</div>

{#each APP_DIALOGS_KEYS as dialogKey}
	{const DialogComponent = $derived(APP_DIALOGS_COMPONENTS_MAP[dialogKey])}

	<DialogComponent open={dialogs.getAccessor(dialogKey)} />
{/each}

<style lang="postcss">
	@reference '../../app.css';

	@keyframes fade-in {
		from {
			opacity: 0;
		}
	}

	.page-loading-indicator {
		animation: fade-in 0.2s 0.2s linear backwards;
	}

	.page-loading-indicator-bar {
		animation: page-loading-indicator 6s cubic-bezier(0.05, 0.7, 0.1, 1) forwards;
	}

	.page-overlay-container {
		bottom: calc(var(--safe-area-inset-bottom) - var(--safe-area-max-inset-bottom));
		--p-overlay-side: --spacing(4);
		grid-template-columns: var(--p-overlay-side) 1fr minmax(0, --spacing(125)) 1fr var(
				--p-overlay-side
			);
	}

	@media (width < --theme(--breakpoint-sm)) {
		/* What scrolls below the floating bars must not compete with them. */
		.persistent-footer.has-bottom-navigation {
			background: linear-gradient(
				to top,
				var(--color-surface) 35%,
				--alpha(var(--color-surface) / 70%) 65%,
				transparent
			);

			:global(.overlay-content) {
				margin-bottom: 0;
			}
		}
	}

	@keyframes page-loading-indicator {
		0% {
			transform: scaleX(0);
		}
		100% {
			transform: scaleX(0.8);
		}
	}

	@keyframes -global-view-regular-out {
		to {
			opacity: 0;
			transform: var(--view-regular-out);
		}
	}

	@keyframes -global-view-regular-fade-in {
		from {
			opacity: 0;
		}
	}

	@keyframes -global-view-regular-in {
		from {
			transform: var(--view-regular-in);
		}
	}

	@keyframes -global-view-bottom-bar-out {
		to {
			translate: 0 100%;
		}
	}

	@keyframes -global-view-bottom-bar-in {
		from {
			translate: 0 100%;
		}
	}

	/* Everything stays usable, a transition only shows pictures of the pages. */
	:global(html::view-transition) {
		pointer-events: none;
	}

	:global(html:active-view-transition-type(regular)) {
		/* Details come from the side where "back" does not lead. */
		--view-regular-out: translateX(calc(var(--spacing) * -6));
		--view-regular-in: translateX(calc(var(--spacing) * 10));

		&:active-view-transition-type(backwards) {
			--view-regular-out: translateX(calc(var(--spacing) * 6));
			--view-regular-in: translateX(calc(var(--spacing) * -10));
		}

		&:active-view-transition-type(destination) {
			--view-regular-out: none;
			--view-regular-in: scale(0.97);
		}

		&::view-transition-old(root) {
			animation: view-regular-out 90ms var(--ease-standardAccelerate) both;
		}

		&::view-transition-new(root) {
			animation:
				view-regular-fade-in 180ms 60ms var(--ease-effects) backwards,
				view-regular-in 320ms var(--ease-standardDecelerate) backwards;
		}

		/* Both pages have them in the same place. */
		&::view-transition-old(navigation-rail):not(:only-child),
		&::view-transition-old(bottom-bar):not(:only-child) {
			display: none;
		}

		&::view-transition-new(navigation-rail):not(:only-child),
		&::view-transition-new(bottom-bar):not(:only-child) {
			animation: none;
		}

		&::view-transition-old(pl-card) {
			display: none;
		}

		&::view-transition-new(pl-card) {
			animation: none;
		}

		&::view-transition-new(bottom-bar):only-child {
			animation: view-bottom-bar-in 320ms var(--ease-standardDecelerate) forwards;
		}

		&::view-transition-old(bottom-bar):only-child {
			animation: view-bottom-bar-out 200ms var(--ease-standardAccelerate) forwards;
		}
	}

	/* Only the list or the details change, next to everything that stays. */
	:global(html:active-view-transition-type(library)) {
		&::view-transition-old(root),
		&::view-transition-new(root) {
			animation-duration: 150ms;
		}
	}
</style>
