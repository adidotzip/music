<script lang="ts">
	import { LinearProgress, Search } from 'noph-ui'
	import { onMount } from 'svelte'
	import { goto } from '$app/navigation'
	import { ripple } from '#lib/attachments/ripple.ts'
	import { tooltip } from '#lib/attachments/tooltip.ts'
	import Button from '#lib/components/Button.svelte'
	import IconButton from '#lib/components/IconButton.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import LibraryNavigation from '#lib/components/LibraryNavigation.svelte'
	import { getDatabase } from '#lib/db/database.ts'
	import { onDatabaseChange } from '#lib/db/events.ts'
	import { discoveryDownloads } from '#lib/discovery/download-manager.svelte.ts'
	import {
		isDesktopApp,
		resolveInnerTubeMetadata,
		searchInnerTube,
		type YtdlpAudioFormat,
	} from '#lib/discovery/innertube.ts'
	import {
		cacheSearchResults,
		cacheSongMetadata,
		type DiscoverySong,
		formatDurationMs,
		getCachedSearchResults,
		hasIncompleteMetadata,
		mapInnerTubeSong,
		mergeSongMetadata,
		normalizeSongArtist,
		normalizeSongTitle,
	} from '#lib/discovery/metadata-cache.ts'
	import {
		type DiscoveryTrackLibraryState,
		getDiscoveryTrackStates,
		saveDiscoveryTrack,
	} from '#lib/discovery/save-track.ts'
	import { toggleFavoriteTrack } from '#lib/library/playlists-actions.ts'

	type DiscoveryTab = 'discover' | 'saved'

	const QUICK_CATEGORIES = [
		{ label: 'Trending', query: 'top songs' },
		{ label: 'Pop', query: 'top pop hits' },
		{ label: 'Hip-Hop', query: 'top hip hop songs'¶»§q«^