<script lang="ts">
	import { browser } from '$app/env'
	import { resolve as resolveTyped } from '$app/paths'

	const resolve = resolveTyped as unknown as (...args: unknown[]) => string

	import Button from '#lib/components/Button.svelte'
	import IconButton from '#lib/components/IconButton.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import PlainLayout from '#lib/components/PlainLayout.svelte'
	import Slider from '#lib/components/Slider.svelte'
	import Spinner from '#lib/components/Spinner.svelte'
	import { isDatabaseOperationPending } from '#lib/db/lock-database.ts'
	import { initPageQueries } from '#lib/db/query/page-query.svelte.ts'
	import { isDesktopApp } from '#lib/discovery/innertube.ts'
	import { Debounced } from '#lib/helpers/debounced.svelte.ts'
	import { isFileSystemAccessSupported } from '#lib/helpers/file-system.ts'
	import type { AppMotionOption } from '#lib/stores/main/store.svelte.ts'
	import {
		PLAYER_PLAYBACK_RATE_MAX,
		PLAYER_PLAYBACK_RATE_MIN,
	} from '#lib/stores/player/player.svelte.ts'
	import { getLocale, type Locale, setLocale } from '#i18n/runtime'
	import DirectoriesList from './components/DirectoriesList.svelte'
	import InstallAppBanner from './components/InstallAppBanner.svelte'
	import MissingFsApiBanner from './components/MissingFsApiBanner.svelte'
	import SettingsListItem from './components/SettingsListItem.svelte'
	import SettingsSelectListItem from './components/SettingsSelectListItem.svelte'
	import SettingsSwitchListItem f¶»§q«^