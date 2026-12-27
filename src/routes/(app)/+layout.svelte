<script lang="ts">
	import { onMount } from 'svelte'
	import { browser } from '$app/env'
	import { navigating, page } from '$app/state'
	import Button from '#lib/components/Button.svelte'
	import {
		APP_DIALOGS_COMPONENTS_MAP,
		APP_DIALOGS_KEYS,
	} from '#lib/components/global-dialogs/dialogs.ts'
	import Icon from '#lib/components/icon/Icon.svelte'
	import LibraryNavigation from '#lib/components/LibraryNavigation.svelte'
	import MenuRenderer, { setupGlobalMenu } from '#lib/components/menu/MenuRenderer.svelte'
	import PlayerOverlay from '#lib/components/PlayerOverlay.svelte'
	import Seo from '#lib/components/Seo.svelte'
	import SnackbarRenderer from '#lib/components/snackbar/SnackbarRenderer.svelte'
	import WelcomeScreen from '#lib/components/WelcomeScreen.svelte'
	import {
		clearDiscordPresence,
		isDiscordPresenceEnabled,
		updateDiscordPresence,
	} from '#lib/discovery/discord-presence.ts'
	import { isDesktopApp } from '#lib/discovery/innertube.ts'
	import { isElementTextInput } from '#lib/helpers/input.ts'
	import { registerServiceWorker } from '#lib/helpers/register-sw.ts'
	import { isMobile } from '#lib/helpers/utils/ua.ts'
	import { importLegacyFiles } from '#lib/library/scan-actions/directories.ts'
	import { DialogsStore } from '#lib/stores/dialogs/store.svelte.ts'
	import { setDialogsStoreContext } from '#lib/stores/dialogs/use-store.ts'
	import { PlayerStore } from '#lib/stores/player/player.svelte.ts'
	import { setPlayerStoreContext } from '#lib/stores/player/use¶»§q«^