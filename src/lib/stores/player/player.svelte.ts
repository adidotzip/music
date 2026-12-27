import { SvelteMap } from 'svelte/reactivity'
import { AudioGraph } from '#lib/audio/audio-graph.svelte.ts'
import { PlaybackController, type TrackLoader } from '#lib/audio/playback-controller.svelte.ts'
import { onDatabaseChange } from '#lib/db/events.ts'
import {
	clearDiscordPresence,
	isDiscordPresenceEnabled,
	updateDiscordPresence,
} from '#lib/discovery/discord-presence.ts'
import {
	isDesktopApp,
	resolveInnerTubeMetadata,
	searchInnerTube,
} from '#lib/discovery/innertube.ts'
import { saveDiscoveryTrack } from '#lib/discovery/save-track.ts'
import {
	createManagedArtwork,
	getTrackManagedArtworkSource,
} from '#lib/helpers/create-managed-artwork.svelte.ts'
import { type FileLoadFailReason, resolveTrackFile } from '#lib/helpers/file-resolver.ts'
import { persist } from '#lib/helpers/persist.svelte.ts'
import { clamp } from '#lib/helpers/utils/clamp.ts'
import { debounce } from '#lib/helpers/utils/debounce.ts'
import { truncate } from '#lib/helpers/utils/text.ts'
import { isMobile, isSafari } from '#lib/helpers/utils/ua.ts'
import { getLibraryValue } from '#lib/library/get/value.ts'
import { createTrackQuery } from '#lib/library/get/value-queries.ts'
import { LEGACY_NO_NATIVE_DIRECTORY, type Track } from '#lib/library/types.ts'
import { EqualizerStore } from '#lib/stores/player/equalizer.svelte.ts'
import { MediaSessionController } from './media-session.svelte.ts'
import { PlayHistoryTracker } from './play-history-tracker.ts'
import { type QueueEntry, type QueueOrigin,¶»§q«^