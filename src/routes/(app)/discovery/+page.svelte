<script lang="ts">
	import { onMount } from 'svelte'
	import { Card, Carousel, CarouselItem, List, ListItem, Search } from 'noph-ui'
	import Button from '#lib/components/Button.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import LibraryNavigation from '#lib/components/LibraryNavigation.svelte'
	import { getDatabase } from '#lib/db/database.ts'
	import {
		discoveryTrackUuid,
		saveDiscoveryTrack,
		type DiscoveryDownload,
	} from '#lib/discovery/save-track.ts'
	import { usePlayer } from '#lib/stores/player/use-store.ts'

	type AudiusTrack = {
		id?: string | number
		title?: string
		user?: { name?: string }
		is_streamable?: boolean
		is_downloadable?: boolean
		isDownloadable?: boolean
		downloadable?: boolean
		is_download_gated?: boolean
		access?: { stream?: boolean; download?: boolean }
		artwork?: Record<string, string>
		genre?: string
		duration?: number
	}

	type AppleTrack = {
		trackId?: number
		trackName?: string
		artistName?: string
		collectionName?: string
		primaryGenreName?: string
		artworkUrl100?: string
		previewUrl?: string
	}

	type DiscoveryTrack = DiscoveryDownload & {
		previewOnly: boolean
	}

	const API = 'https://api.audius.co/v1'
	const suggestions = ['Afrobeats', 'Electronic', 'Indie pop', 'Hip-hop', 'Jazz', 'Ambient']
	const genres = ['Afrobeats', 'Electronic', 'Hip-hop', 'Indie', 'House', 'Jazz', 'R&B', 'Ambient']
	const player = usePlayer()

	let query = $state('')
	let searchExpanded = $state(false)
	let trending = $state<DiscoveryTrack[]>([])
	let results = $state<DiscoveryTrack[]>([])
	let savedUuids = $state(new Set<string>())
	let savingIds = $state(new Set<string>())
	let loadingTrending = $state(true)
	let loadingResults = $state(false)
	let errorMessage = $state('')
	let statusMessage = $state('')
	let resultSource = $state('Audius')
	let requestVersion = 0

	const formatTime = (seconds: number): string => {
		if (!Number.isFinite(seconds) || seconds <= 0) {
			return '—'
		}
		const minutes = Math.floor(seconds / 60)
		const remaining = Math.floor(seconds % 60).toString().padStart(2, '0')
		return `${minutes}:${remaining}`
	}

	const normalizeAudiusTrack = (track: AudiusTrack): DiscoveryTrack | null => {
		const downloadable =
			track.is_downloadable === true ||
			track.isDownloadable === true ||
			track.downloadable === true
		if (
			!track.id ||
			!downloadable ||
			track.is_streamable === false ||
			track.is_download_gated === true ||
			track.access?.stream === false ||
			track.access?.download === false
		) {
			return null
		}
		const name = String(track.title || '').trim()
		const artist = String(track.user?.name || '').trim()
		if (!name || !artist) {
			return null
		}
		const artwork =
			track.artwork?.['_1000x1000'] ||
			track.artwork?.['1000x1000'] ||
			track.artwork?.['_480x480'] ||
			track.artwork?.['480x480'] ||
			track.artwork?.['_150x150'] ||
			track.artwork?.['150x150']
		return {
			id: String(track.id),
			source: 'audius',
			name,
			artist,
			album: '',
			genre: String(track.genre || ''),
			duration: Number(track.duration) || 0,
			artwork,
			downloadUrl: `${API}/tracks/${encodeURIComponent(String(track.id))}/stream`,
			extension: 'mp3',
			previewOnly: false,
		}
	}

	const searchAudius = async (term: string): Promise<DiscoveryTrack[]> => {
		const params = new URLSearchParams({
			query: term,
			limit: '24',
			only_downloadable: 'true',
		})
		const response = await fetch(`${API}/tracks/search?${params}`)
		if (!response.ok) {
			throw new Error('Audius search is temporarily unavailable.')
		}
		const data = (await response.json()) as { data?: AudiusTrack[] }
		return (Array.isArray(data.data) ? data.data : [])
			.map(normalizeAudiusTrack)
			.filter((track: DiscoveryTrack | null): track is DiscoveryTrack => track !== null)
	}

	const searchApple = async (term: string): Promise<DiscoveryTrack[]> => {
		const params = new URLSearchParams({
			term,
			media: 'music',
			entity: 'song',
			explicit: 'No',
			limit: '24',
		})
		const response = await fetch(`https://itunes.apple.com/search?${params}`)
		if (!response.ok) {
			throw new Error('Search is temporarily unavailable.')
		}
		const data = (await response.json()) as { results?: AppleTrack[] }
		return (Array.isArray(data.results) ? data.results : [])
			.filter(
				(track): track is AppleTrack & {
					trackId: number
					trackName: string
					artistName: string
					previewUrl: string
				} =>
					Boolean(track.trackId && track.previewUrl && track.trackName && track.artistName),
			)
			.map((track): DiscoveryTrack => ({
				id: String(track.trackId),
				source: 'apple',
				name: track.trackName,
				artist: track.artistName,
				album: track.collectionName || '',
				genre: track.primaryGenreName || '',
				duration: 30,
				artwork: String(track.artworkUrl100 || '').replace('100x100', '600x600'),
				downloadUrl: track.previewUrl,
				extension: 'm4a',
				previewOnly: true,
			}))
	}

	const markSavedTracks = async (tracks: DiscoveryTrack[]) => {
		try {
			const db = await getDatabase()
			const matches = await Promise.all(
				tracks.map(async (track) => {
					const uuid = discoveryTrackUuid(track)
					const saved = await db.getFromIndex('tracks', 'uuid', uuid)
					return saved ? uuid : undefined
				}),
			)
			const found = matches.filter((uuid): uuid is string => uuid !== undefined)
			savedUuids = new Set([...savedUuids, ...found])
		} catch (error) {
			console.error('Could not check saved discovery tracks', error)
		}
	}

	const loadTrending = async () => {
		loadingTrending = true
		try {
			const params = new URLSearchParams({
				time: 'week',
				limit: '18',
				only_downloadable: 'true',
			})
			const response = await fetch(`${API}/tracks/trending?${params}`)
			if (!response.ok) {
				throw new Error('Trending tracks are unavailable.')
			}
			const data = (await response.json()) as { data?: AudiusTrack[] }
			trending = (Array.isArray(data.data) ? data.data : [])
				.map(normalizeAudiusTrack)
				.filter((track: DiscoveryTrack | null): track is DiscoveryTrack => track !== null)
				.slice(0, 18)
			void markSavedTracks(trending)
		} catch (error) {
			console.error('Discovery trending request failed', error)
			trending = []
		} finally {
			loadingTrending = false
		}
	}

	const searchTracks = async (term: string) => {
		const cleanTerm = term.trim()
		if (!cleanTerm) {
			return
		}
		requestVersion += 1
		const version = requestVersion
		query = cleanTerm
		searchExpanded = false
		loadingResults = true
		errorMessage = ''
		statusMessage = ''
		results = []

		try {
			let tracks: DiscoveryTrack[] = []
			try {
				tracks = await searchAudius(cleanTerm)
			} catch (error) {
				console.warn('Audius search failed; trying Apple previews', error)
			}
			if (version !== requestVersion) {
				return
			}
			if (tracks.length > 0) {
				resultSource = 'Audius'
			} else {
				tracks = await searchApple(cleanTerm)
				if (version !== requestVersion) {
					return
				}
				resultSource = 'Apple Music previews'
			}
			results = tracks
			void markSavedTracks(tracks)
			if (tracks.length === 0) {
				errorMessage = 'No tracks found. Try another artist, song or genre.'
			}
		} catch (error) {
			if (version !== requestVersion) {
				return
			}
			errorMessage = error instanceof Error ? error.message : 'Something went wrong while searching.'
		} finally {
			if (version === requestVersion) {
				loadingResults = false
			}
		}
	}

	const runSearch = (term: string) => {
		query = term
		searchExpanded = false
		void searchTracks(term)
	}

	const isSaved = (track: DiscoveryTrack) => savedUuids.has(discoveryTrackUuid(track))

	const saveTrack = async (track: DiscoveryTrack, playAfterSave = false) => {
		const key = discoveryTrackUuid(track)
		if (savingIds.has(key)) {
			return
		}
		savingIds = new Set([...savingIds, key])
		statusMessage = track.previewOnly
			? 'Saving the 30-second preview for offline listening…'
			: 'Downloading the track to your library…'
		errorMessage = ''
		try {
			const id = await saveDiscoveryTrack(track)
			savedUuids = new Set([...savedUuids, discoveryTrackUuid(track)])
			statusMessage = track.previewOnly
				? 'Preview saved to your offline library.'
				: 'Track saved. It is ready to play offline.'
			if (playAfterSave) {
				player.playFrom(0, [id])
			}
		} catch (error) {
			errorMessage = error instanceof Error ? error.message : 'Could not save this track.'
			statusMessage = ''
		} finally {
			const next = new Set(savingIds)
			next.delete(key)
			savingIds = next
		}
	}

	const playTrack = async (track: DiscoveryTrack) => {
		if (isSaved(track)) {
			try {
				const db = await getDatabase()
				const saved = await db.getFromIndex('tracks', 'uuid', discoveryTrackUuid(track))
				if (saved) {
					player.playFrom(0, [saved.id])
				}
			} catch {
				errorMessage = 'Could not open this track from your library.'
			}
			return
		}
		await saveTrack(track, true)
	}

	onMount(() => {
		void loadTrending()
	})
</script>

<svelte:head>
	<title>Discover • Adi Music</title>
	<meta
		name="description"
		content="Discover music from independent artists, explore trending tracks and save music for offline listening."
	/>
</svelte:head>

<LibraryNavigation variant="rail" activeSlug="discovery" layoutMode="list" isWideLayout={false} />

<main
	class="mx-auto flex w-full max-w-(--app-max-content-width) grow flex-col px-4 pt-(--safe-area-inset-top) pb-[calc(var(--bottom-overlay-height)+2rem)] sm:pl-24 sm:pr-8"
>
	<header class="mb-8 flex flex-col gap-6 pt-4 sm:pt-8">
		<div class="max-w-3xl">
			<div class="mb-3 flex items-center gap-2 text-label-md font-semibold uppercase tracking-[0.18em] text-primary">
				<Icon type="compass" class="size-4" />
				<span>Adi Music / Discovery</span>
			</div>
			<h1 class="text-display-small font-semibold tracking-tight text-onSurface sm:text-display-medium">
				Discover something new.
			</h1>
			<p class="mt-3 max-w-2xl text-body-lg text-onSurfaceVariant">
				Fresh sounds, independent artists and tracks worth keeping. Find your next repeat.
			</p>
		</div>

		<div class="w-full max-w-2xl">
			<Search
				bind:value={query}
				bind:expanded={searchExpanded}
				placeholder="Search songs, artists and genres"
				onsearch={(term) => void searchTracks(term)}
				resultsAnnouncement={(count) => `${count} popular searches`}
			>
				<List aria-label="Popular searches">
					{#each suggestions as suggestion (suggestion)}
						<ListItem onclick={() => runSearch(suggestion)}>
							{suggestion}
						</ListItem>
					{/each}
				</List>
			</Search>
		</div>
	</header>

	<section class="mb-10" aria-labelledby="genre-heading">
		<div class="mb-3 flex items-center justify-between gap-3">
			<h2 id="genre-heading" class="text-title-large font-semibold">Explore a sound</h2>
			<span class="text-label-sm text-onSurfaceVariant">Pick a genre</span>
		</div>
		<div class="flex flex-wrap gap-2">
			{#each genres as genre (genre)}
				<Button kind="outlined" onclick={() => runSearch(genre)}>{genre}</Button>
			{/each}
		</div>
	</section>

	<section class="mb-10" aria-labelledby="trending-heading">
		<div class="mb-4 flex items-end justify-between gap-4">
			<div>
				<h2 id="trending-heading" class="text-title-large font-semibold">Trending this week</h2>
				<p class="mt-1 text-body-sm text-onSurfaceVariant">A snapshot of what's moving across Audius.</p>
			</div>
			<span class="shrink-0 text-label-sm text-onSurfaceVariant">Powered by Audius</span>
		</div>

		{#if loadingTrending}
			<div class="flex gap-3 overflow-hidden" aria-label="Loading trending tracks">
				{#each Array.from({ length: 5 }) as _, index (index)}
					<div class="aspect-square w-40 shrink-0 animate-pulse rounded-2xl bg-surfaceContainerHigh"></div>
				{/each}
			</div>
		{:else if trending.length > 0}
			<div class="w-full [--np-carousel-item-height:12rem]">
				<Carousel variant="uncontained" label="Trending tracks">
					{#each trending as track (track.id)}
						<CarouselItem
							label={`${track.name} · ${track.artist}`}
							image={track.artwork}
							aspectRatio={1}
						>
							<div class="flex gap-1">
								<Button kind="toned" onclick={() => void playTrack(track)}>
									<Icon type="play" class="size-4" />
									Play
								</Button>
								<Button
									kind="filled"
									disabled={isSaved(track) || savingIds.has(discoveryTrackUuid(track))}
									onclick={() => void saveTrack(track)}
								>
									<Icon type={isSaved(track) ? 'check' : 'plus'} class="size-4" />
									{isSaved(track) ? 'Saved' : 'Save'}
								</Button>
							</div>
						</CarouselItem>
					{/each}
				</Carousel>
			</div>
		{:else}
			<div class="rounded-3xl border border-outlineVariant/50 bg-surfaceContainerLow px-5 py-6 text-body-md text-onSurfaceVariant">
				Trending music could not load right now. Search for an artist or genre instead.
			</div>
		{/if}
	</section>

	{#if loadingResults || results.length > 0 || errorMessage}
		<section aria-labelledby="results-heading" class="mb-10">
			<div class="mb-4 flex items-end justify-between gap-3">
				<div>
					<h2 id="results-heading" class="text-title-large font-semibold">{query ? `Results for “${query}”` : 'Discover tracks'}</h2>
					<p class="mt-1 text-body-sm text-onSurfaceVariant">{resultSource} · {results.length} tracks</p>
				</div>
			</div>

			{#if loadingResults}
				<div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
					{#each Array.from({ length: 6 }) as _, index (index)}
						<div class="h-56 animate-pulse rounded-3xl bg-surfaceContainerHigh" aria-hidden="true"></div>
					{/each}
				</div>
			{:else if results.length > 0}
				<div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
					{#each results as track (`${track.source}:${track.id}`)}
						<article class="flex min-w-0 flex-col gap-3">
							<Card
								variant="outlined"
								image={track.artwork}
								imageAlt={`Artwork for ${track.name}`}
								headline={track.name}
								subhead={track.artist}
								supportingText={
									`${formatTime(track.duration)} · ${track.previewOnly ? '30-second preview' : track.genre || 'Audius'}`
								}
							/>
							<div class="flex flex-wrap gap-2 px-1">
								<Button kind="outlined" onclick={() => void playTrack(track)}>
									<Icon type="play" class="size-4" />
									{isSaved(track) ? 'Play' : 'Download & play'}
								</Button>
								<Button
									kind={isSaved(track) ? 'flat' : 'filled'}
									disabled={isSaved(track) || savingIds.has(discoveryTrackUuid(track))}
									onclick={() => void saveTrack(track)}
								>
									<Icon
									type={
									isSaved(track)
										? 'check'
										: savingIds.has(discoveryTrackUuid(track))
											? 'cached'
											: 'plus'
								}
									class="size-4"
								/>
									{
										isSaved(track)
											? 'In your library'
											: savingIds.has(discoveryTrackUuid(track))
												? 'Saving…'
												: track.previewOnly
													? 'Save preview'
													: 'Save offline'
									}
								</Button>
							</div>
						</article>
					{/each}
				</div>
			{:else if errorMessage}
				<div class="rounded-3xl border border-outlineVariant/50 bg-surfaceContainerLow px-5 py-6 text-body-md text-onSurfaceVariant">
					{errorMessage}
				</div>
			{/if}
		</section>
	{/if}

	{#if statusMessage}
		<p class="mb-4 text-body-sm text-primary" role="status">{statusMessage}</p>
	{/if}
	{#if errorMessage && results.length > 0}
		<p class="mb-4 text-body-sm text-error" role="alert">{errorMessage}</p>
	{/if}

	<footer class="mt-auto border-t border-outlineVariant/40 pt-4 text-body-sm text-onSurfaceVariant">
		Full tracks are saved as audio files in your local library. Apple Music results are 30-second previews and are labelled before saving.
	</footer>
</main>
