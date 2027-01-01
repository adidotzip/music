import { errorMessage, SongsController } from '#lib/components/discovery/songs-controller.svelte.ts'
import { onDatabaseChange } from '#lib/db/events.ts'
import {
	type ArtistProfile,
	findQueriedArtist,
	getArtistProfile,
	searchArtists,
} from '#lib/discovery/catalog.ts'
import {
	type InnerTubeEntitySearchKind,
	type InnerTubeSearchEntity,
	searchInnerTube,
	searchInnerTubeEntities,
} from '#lib/discovery/innertube.ts'
import {
	cacheSearchResults,
	getCachedSearchResults,
	mapInnerTubeSongs,
} from '#lib/discovery/metadata-cache.ts'
import { discoveryHome } from '#lib/discovery/recommendations/home-state.svelte.ts'
import { getSavedDiscoveryTracks } from '#lib/discovery/save-track.ts'
import {
	type DiscoverySong,
	hasIncompleteMetadata,
	normalizeSongArtist,
	normalizeSongTitle,
	songFromSavedTrack,
} from '#lib/discovery/song.ts'
import {
	type DiscoveryCategoryId,
	FOR_YOU_CATEGORY,
	getCategoryQuery,
	isDiscoveryCategoryId,
} from './categories.ts'

export type DiscoveryTab = 'discover' | 'saved'
export type DiscoverySearchKind = 'songs' | InnerTubeEntitySearchKind

const SESSION_KEY = 'adi-discovery.session.v1'
const MAX_RESULTS = 20
const MAX_ENRICHED_SONGS = 6
const TITLE_ARTIST_SEPARATOR = ' - '

interface DiscoverySession {
	query?: string
	activeCategory?: string
	activeTab?: DiscoveryTab
	searchKind?: DiscoverySearchKind
	scrollY?: number
}

const readSession = (): DiscoverySession => {
	try {
		return JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? '{}') as DiscoverySession
	} catch {
		return {}
	}
}

const writeSession = (session: DiscoverySession): void => {
	try {
		sessionStorage.setItem(SESSION_KEY, JSON.stringify(session))
	} catch {
		// Restoring the visit is only a convenience.
	}
}

/** The next visit shows this category instead of continuing the previous one. */
export const openDiscoveryWithCategory = (category: DiscoveryCategoryId): void =>
	writeSession({ activeCategory: category })

/** A `title - artist` query asks for one song, so only its exact matches are kept. */
const narrowToExactMatches = (query: string, songs: DiscoverySong[]): DiscoverySong[] => {
	const separator = query.lastIndexOf(TITLE_ARTIST_SEPARATOR)
	if (separator < 0) {
		return songs
	}

	const title = normalizeSongTitle(query.slice(0, separator))
	const artist = normalizeSongArtist(query.slice(separator + TITLE_ARTIST_SEPARATOR.length))
	const matches = songs.filter(
		(song) =>
			normalizeSongTitle(song.title) === title && normalizeSongArtist(song.artist) === artist,
	)

	return matches.length > 0 ? matches : songs
}

export class DiscoveryStore extends SongsController {
	activeTab: DiscoveryTab = $state('discover')
	searchKind: DiscoverySearchKind = $state('songs')
	/** Null while showing the results of a search. */
	category: DiscoveryCategoryId | null = $state(FOR_YOU_CATEGORY)
	query = $state('')
	isOnline = $state(navigator.onLine)

	#queriedArtist: ArtistProfile | null | undefined = $state.raw()
	#queriedArtistQuery = ''
	#results: DiscoverySong[] = $state.raw([])
	#entities: InnerTubeSearchEntity[] = $state.raw([])
	#saved: DiscoverySong[] = $state.raw([])
	#isSearching = $state(false)
	#isSearchingEntities = $state(false)
	#isLoadingSaved = $state(false)

	/** Changes with every search, results of an older one are discarded. */
	#searchId = 0

	readonly songs = $derived(this.activeTab === 'saved' ? this.#saved : this.#results)
	readonly entities = $derived(this.#entities)
	readonly savedCount = $derived(this.#saved.length)
	readonly isLoading = $derived(
		this.activeTab === 'saved'
			? this.#isLoadingSaved
			: this.searchKind === 'songs'
				? this.#isSearching
				: this.#isSearchingEntities,
	)

	/** The artist the query names. Undefined while unknown, null when there is none. */
	readonly queriedArtist = $derived(this.#queriedArtist)
	readonly isHome = $derived(
		this.activeTab === 'discover' && !this.query && this.category === FOR_YOU_CATEGORY,
	)

	/** Restores the previous visit and keeps the lists current until the returned cleanup runs. */
	mount(): () => void {
		const session = readSession()
		this.query = session.query ?? ''
		this.activeTab = session.activeTab === 'saved' ? 'saved' : 'discover'
		this.searchKind =
			session.searchKind === 'artists' ||
			session.searchKind === 'albums' ||
			session.searchKind === 'playlists'
				? session.searchKind
				: 'songs'
		if (this.query) {
			this.category = null
		} else if (isDiscoveryCategoryId(session.activeCategory)) {
			this.category = session.activeCategory
		}

		window.addEventListener('online', this.#handleOnline)
		window.addEventListener('offline', this.#handleOffline)
		const unsubscribe = onDatabaseChange((changes) => {
			if (
				changes.some(
					({ storeName }) => storeName === 'tracks' || storeName === 'playlistEntries',
				)
			) {
				void this.#loadSaved()
			}
		})

		void this.#loadSaved()
		if (this.isOnline) {
			if (this.activeTab === 'discover') {
				void this.#loadSearch()
			}
			const top = Math.max(0, session.scrollY ?? 0)
			requestAnimationFrame(() => window.scrollTo({ top, behavior: 'instant' }))
		} else {
			this.activeTab = 'saved'
		}

		return () => {
			this.#searchId += 1
			this.#saveSession()
			window.removeEventListener('online', this.#handleOnline)
			window.removeEventListener('offline', this.#handleOffline)
			unsubscribe()
		}
	}

	search = (term: string): void => {
		const query = term.trim()
		if (!query) {
			return
		}

		this.activeTab = 'discover'
		this.category = null
		this.query = query
		void this.#loadSearch()
	}

	selectSearchKind = (kind: DiscoverySearchKind): void => {
		this.searchKind = kind
		if (this.query) {
			void this.#loadSearch()
		}
	}

	selectCategory = (category: DiscoveryCategoryId): void => {
		this.activeTab = 'discover'
		this.category = category
		this.query = ''
		this.searchKind = 'songs'
		this.#queriedArtist = null
		this.#queriedArtistQuery = ''
		if (category === FOR_YOU_CATEGORY) {
			this.#showNothing()
		} else {
			void this.#load()
		}
	}

	/** Home brings its own content. Results still on their way belong to another view. */
	#showNothing(): void {
		this.#searchId += 1
		this.error = ''
		this.#results = []
		this.#entities = []
		this.#isSearching = false
		this.#isSearchingEntities = false
	}

	showSaved = (): void => {
		this.activeTab = 'saved'
		this.error = ''
		void this.#loadSaved()
	}

	refresh = (): void => {
		if (this.isHome) {
			discoveryHome.refresh()
		} else if (this.query && this.searchKind !== 'songs') {
			void this.#loadEntities()
		} else {
			void this.#load({ force: true })
		}
	}

	protected override getListedSongs(): readonly DiscoverySong[] {
		return [...this.#results, ...this.#saved, ...(this.#queriedArtist?.songs ?? [])]
	}

	/**
	 * Search results stream while online even if they are downloaded, because only streams
	 * continue with similar songs.
	 */
	protected override playDownloaded(song: DiscoverySong): boolean {
		const isStreamPreferred = this.isOnline && this.activeTab === 'discover'
		if (!this.getLibraryState(song)?.isDownloaded || isStreamPreferred) {
			return false
		}

		this.playDownloadedFrom(song, this.songs)

		return true
	}

	protected override replaceSong(song: DiscoverySong): void {
		this.#results = this.#results.map((other) =>
			other.videoId === song.videoId ? song : other,
		)
	}

	async #enrichIncomplete(songs: readonly DiscoverySong[], searchId: number): Promise<void> {
		const incomplete = songs
			.filter((song) => !song.metadataResolved && hasIncompleteMetadata(song))
			.slice(0, MAX_ENRICHED_SONGS)
		// One by one, as this is a background task that should not slow down playback.
		for (const song of incomplete) {
			if (searchId !== this.#searchId) {
				return
			}

			try {
				await this.enrich(song)
			} catch {
				// The song stays usable with what is already known about it.
			}
		}
	}

	async #load({ force = false } = {}): Promise<void> {
		const query = this.query || getCategoryQuery(this.category ?? FOR_YOU_CATEGORY)
		this.#searchId += 1
		const searchId = this.#searchId
		this.error = ''
		this.#entities = []
		this.#isSearchingEntities = false
		if (!(this.isOnline && query)) {
			this.#results = []
			this.#isSearching = false

			return
		}

		const cached = getCachedSearchResults(query)
		this.#results = cached ?? []
		if (cached && !force) {
			this.#isSearching = false
			void this.#enrichIncomplete(cached, searchId)

			return
		}

		this.#isSearching = true
		try {
			const found = mapInnerTubeSongs(await searchInnerTube(query))
			if (searchId !== this.#searchId) {
				return
			}

			const songs = narrowToExactMatches(query, found).slice(0, MAX_RESULTS)
			this.#results = songs
			if (songs.length === 0) {
				this.error = m.discoveryEmptySearch()
			}
			cacheSearchResults(query, songs)
			void this.#enrichIncomplete(songs, searchId)
		} catch (error) {
			if (searchId === this.#searchId) {
				this.error = errorMessage(error, m.discoveryErrorSearch())
			}
		} finally {
			if (searchId === this.#searchId) {
				this.#isSearching = false
			}
		}
	}

	#loadSearch(): Promise<void> {
		void this.#loadQueriedArtist()

		return this.searchKind === 'songs' ? this.#load() : this.#loadEntities()
	}

	/** The profile complements the results, so they neither wait for it nor fail with it. */
	async #loadQueriedArtist(): Promise<void> {
		const { query } = this
		if (this.#queriedArtistQuery === query) {
			return
		}

		this.#queriedArtistQuery = query
		this.#queriedArtist = undefined
		if (!(query && this.isOnline)) {
			this.#queriedArtist = null

			return
		}

		let profile: ArtistProfile | null = null
		try {
			const artist = await findQueriedArtist(query)
			profile = artist ? await getArtistProfile(artist.id) : null
		} catch (error) {
			console.warn('Failed to look up the searched artist', error)
		}
		if (this.#queriedArtistQuery === query) {
			this.#queriedArtist = profile
		}
	}

	async #loadEntities(): Promise<void> {
		const query = this.query
		const kind = this.searchKind
		if (!query || kind === 'songs') {
			this.#entities = []
			return
		}

		this.#searchId += 1
		const searchId = this.#searchId
		this.error = ''
		this.#entities = []
		this.#isSearching = false
		if (!this.isOnline) {
			this.#isSearchingEntities = false
			return
		}

		this.#isSearchingEntities = true
		try {
			const entities =
				kind === 'artists'
					? await searchArtists(query)
					: await searchInnerTubeEntities(query, kind)
			if (searchId !== this.#searchId) {
				return
			}

			this.#entities = entities.slice(0, MAX_RESULTS)
			if (this.#entities.length === 0) {
				this.error = m.discoveryEmptySearch()
			}
		} catch (error) {
			if (searchId === this.#searchId) {
				this.error = errorMessage(error, m.discoveryErrorSearch())
			}
		} finally {
			if (searchId === this.#searchId) {
				this.#isSearchingEntities = false
			}
		}
	}

	async #loadSaved(): Promise<void> {
		// Only the first load shows a placeholder, later ones update the visible list.
		this.#isLoadingSaved = this.#saved.length === 0
		try {
			this.#saved = (await getSavedDiscoveryTracks())
				.map(songFromSavedTrack)
				.filter((song) => song !== undefined)
		} catch (error) {
			this.error = errorMessage(error, m.discoveryErrorLoadSaved())
		} finally {
			this.#isLoadingSaved = false
		}
	}

	#handleOnline = (): void => {
		this.isOnline = true
		if (
			this.activeTab === 'discover' &&
			(this.searchKind === 'songs' ? this.#results.length === 0 : this.#entities.length === 0)
		) {
			void this.#loadSearch()
		}
	}

	#handleOffline = (): void => {
		this.isOnline = false
		this.#searchId += 1
		this.#isSearching = false
		this.#isSearchingEntities = false
	}

	#saveSession(): void {
		writeSession({
			query: this.query,
			activeCategory: this.category ?? undefined,
			activeTab: this.activeTab,
			searchKind: this.searchKind,
			scrollY: window.scrollY,
		})
	}
}
