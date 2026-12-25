<script lang="ts">
	import { onMount } from 'svelte'
	import { goto } from '$app/navigation'
	import { Carousel, CarouselItem, Card } from 'noph-ui'
	import { Search } from 'noph-ui'
	import Button from '#lib/components/Button.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import LibraryNavigation from '#lib/components/LibraryNavigation.svelte'
	import { getDatabase } from '#lib/db/database.ts'
	import { saveDiscoveryTrack } from '#lib/discovery/save-track.ts'
	import { FAVORITE_PLAYLIST_ID, toggleFavoriteTrack } from '#lib/library/playlists-actions.ts'
	import {
		downloadInnerTubeTrack,
		downloadInnerTubeFile,
		isDesktopApp,
		searchInnerTube,
		type InnerTubeSong,
	} from '#lib/discovery/innertube.ts'

	type Song = {
		trackId: string
		videoId: string
		title: string
		artist: string
		album: string
		artwork: string
		duration: number
		browseId?: string
		year?: string
		releaseDate?: string
		genre?: string
		isExplicit: boolean
	}

	const player = usePlayer()
	const dialogs = useDialogsStore()
	let query = $state('')
	let expanded = $state(false)
	let songs = $state<Song[]>([])
	let resolvingVideo = $state(false)
	let savingTrackIds = $state<string[]>([])
	let downloadingTrackIds = $state<string[]>([])
	let loading = $state(false)
	let loadingTrending = $state(true)
	let error = $state('')
	let favoriteTrackIds = $state<string[]>([])
	let isOnline = $state(typeof navigator === 'undefined' ? true : navigator.onLine)
	let requestId = 0

	const duration = (milliseconds = 0) => {
		if (!milliseconds) return ''
		const total = Math.floor(milliseconds / 1000)
		return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
	}

	const normalize = (value: string) =>
		value
			.toLowerCase()
			.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
			.replace(/\b(official audio|official video|lyrics video|lyric video|lyrics|visualizer|audio|video|hd|4k)\b/g, ' ')
			.replace(/[^a-z0-9 ]/g, ' ')
			.replace(/\s+/g, ' ')
			.trim()
	const normalizeArtist = (value: string) =>
		normalize(value.replace(/\s+-\s+(topic|vevo)$/i, ''))
	const parseDuration = (value: string) => {
		const parts = value.split(':').map(Number)
		if (!parts.length || parts.some((part) => !Number.isFinite(part))) return 0
		return parts.reduce((total, part) => total * 60 + part, 0) * 1000
	}

	const mapSong = (item: InnerTubeSong): Song => ({
		trackId: item.videoId,
		videoId: item.videoId,
		title: item.title,
		artist: item.artist || 'Unknown artist',
		album: item.album || 'Single',
		// Exact iTunes matches already replace thumbnail with the iTunes cover in the Rust metadata fallback.
		// Otherwise keep YouTube Music's own thumbnail instead of the generic app icon.
		artwork: item.thumbnail || '/icons/adi-music.svg',
		duration: parseDuration(item.duration),
		browseId: item.browseId,
		year: item.year,
		releaseDate: item.releaseDate,
		genre: item.genre,
		isExplicit: item.isExplicit,
	})

	const fetchSongs = async (term: string): Promise<Song[]> =>
		(await searchInnerTube(term)).map(mapSong)

	const refreshSavedStates = async (items: Song[], request: number) => {
		try {
			const db = await getDatabase()
			const favoriteIds: string[] = []
			await Promise.all(items.map(async (song) => {
				const saved = await db.getFromIndex('tracks', 'uuid', `discovery:youtube:${song.videoId}`)
				if (!saved) return
				const favorite = await db.getFromIndex('playlistEntries', 'playlistTrack', [
					FAVORITE_PLAYLIST_ID,
					saved.id,
				])
				if (favorite) favoriteIds.push(song.trackId)
			}))
			if (request !== requestId) return
			favoriteTrackIds = favoriteIds
		} catch {
			error = 'Could not check your saved Discovery tracks.'
		}
	}

	const search = async (term: string) => {
		const clean = term.trim()
		if (!clean) return
		if (!isOnline) {
			error = 'Connect to the internet to search Discovery.'
			return
		}
		const current = ++requestId
		query = clean
		loading = true
		error = ''
		songs = []
		try {
			let tracks = await fetchSongs(clean)
			const separator = clean.lastIndexOf(' - ')
			if (separator >= 0) {
				const expectedTitle = normalize(clean.slice(0, separator))
				const expectedArtist = normalizeArtist(clean.slice(separator + 3))
				tracks = tracks.filter((track) => normalize(track.title) === expectedTitle && normalizeArtist(track.artist) === expectedArtist)
			}
			if (current !== requestId) return
			songs = tracks.slice(0, 10)
			await refreshSavedStates(songs, current)
			if (!songs.length) error = 'No songs found.'
		} catch (cause) {
			if (current !== requestId) return
			error = cause instanceof Error ? cause.message : 'Could not search YouTube Music.'
		} finally {
			if (current === requestId) loading = false
		}
	}

	const loadTrending = async () => {
		if (!isOnline) {
			loadingTrending = false
			error = 'Connect to the internet to use Discovery.'
			return
		}
		const current = ++requestId
		loadingTrending = true
		error = ''
		try {
			const tracks = await fetchSongs('top songs')
			if (current !== requestId) return
			songs = tracks.slice(0, 10)
			await refreshSavedStates(songs, current)
			if (!songs.length) error = 'No popular songs found.'
		} catch (cause) {
			if (current !== requestId) return
			error = cause instanceof Error ? cause.message : 'Could not load YouTube Music.'
		} finally {
			if (current === requestId) loadingTrending = false
		}
	}

	const toggleSongFavorite = async (song: Song) => {
		if (savingTrackIds.includes(song.trackId)) return
		const alreadyFavorite = favoriteTrackIds.includes(song.trackId)
		savingTrackIds = [...savingTrackIds, song.trackId]
		error = ''
		try {
			const db = await getDatabase()
			let saved = await db.getFromIndex('tracks', 'uuid', `discovery:youtube:${song.videoId}`)
			let trackId = saved?.id
			if (saved) {
				await saveDiscoveryTrack({
					id: song.videoId,
					source: 'youtube',
					name: song.title,
					artist: song.artist,
					album: song.album,
					year: song.year,
					genre: song.genre,
					duration: song.duration / 1000,
					artwork: song.artwork.startsWith('https://') ? song.artwork : undefined,
					audioData: '',
					mimeType: 'audio/mp4',
					extension: 'm4a',
				})
			}
			if (trackId === undefined) {
				if (!isOnline || !navigator.onLine) {
					isOnline = false
					throw new Error('Connect to the internet to download a new Discovery song.')
				}
				const download = await downloadInnerTubeTrack(song.videoId)
				trackId = await saveDiscoveryTrack({
					id: song.videoId,
					source: 'youtube',
					name: song.title,
					artist: song.artist,
					album: song.album,
					year: song.year,
					genre: song.genre,
					duration: download.durationSeconds || song.duration / 1000,
					artwork: song.artwork.startsWith('https://') ? song.artwork : undefined,
					audioData: download.data,
					mimeType: download.mimeType,
					extension: download.mimeType.includes('webm') ? 'webm' : 'm4a',
				})
				saved = await db.get('tracks', trackId)
				if (!saved) throw new Error('The downloaded track could not be verified in your library.')
			}

			const success = await toggleFavoriteTrack(alreadyFavorite, trackId)
			if (!success) throw new Error('Could not update Favourites.')
			favoriteTrackIds = alreadyFavorite
				? favoriteTrackIds.filter((id) => id !== song.trackId)
				: [...new Set([...favoriteTrackIds, song.trackId])]
		} catch (cause) {
			error = cause instanceof Error ? cause.message : 'Could not save this track to Favourites.'
		} finally {
			savingTrackIds = savingTrackIds.filter((id) => id !== song.trackId)
		}
	}

	const addSongToPlaylist = async (song: Song) => {
		if (savingTrackIds.includes(song.trackId)) return
		savingTrackIds = [...savingTrackIds, song.trackId]
		error = ''
		try {
			const db = await getDatabase()
			let saved = await db.getFromIndex('tracks', 'uuid', `discovery:youtube:${song.videoId}`)
			let trackId = saved?.id
			if (saved) {
				await saveDiscoveryTrack({
					id: song.videoId,
					source: 'youtube',
					name: song.title,
					artist: song.artist,
					album: song.album,
					year: song.year,
					genre: song.genre,
					duration: song.duration / 1000,
					artwork: song.artwork.startsWith('https://') ? song.artwork : undefined,
					audioData: '',
					mimeType: 'audio/mp4',
					extension: 'm4a',
				})
			}
			if (trackId === undefined) {
				if (!isOnline || !navigator.onLine) {
					isOnline = false
					throw new Error('Connect to the internet to download a new Discovery song.')
				}
				const download = await downloadInnerTubeTrack(song.videoId)
				trackId = await saveDiscoveryTrack({
					id: song.videoId,
					source: 'youtube',
					name: song.title,
					artist: song.artist,
					album: song.album,
					year: song.year,
					genre: song.genre,
					duration: download.durationSeconds || song.duration / 1000,
					artwork: song.artwork.startsWith('https://') ? song.artwork : undefined,
					audioData: download.data,
					mimeType: download.mimeType,
					extension: download.mimeType.includes('webm') ? 'webm' : 'm4a',
				})
				saved = await db.get('tracks', trackId)
				if (!saved) throw new Error('The downloaded track could not be verified in your library.')
			}
			dialogs.openDialog('addToPlaylist', [trackId])
		} catch (cause) {
			error = cause instanceof Error ? cause.message : 'Could not prepare this song for a playlist.'
		} finally {
			savingTrackIds = savingTrackIds.filter((id) => id !== song.trackId)
		}
	}

	const downloadSong = async (song: Song) => {
		if (downloadingTrackIds.includes(song.trackId)) return
		if (!isOnline || !navigator.onLine) {
			isOnline = false
			error = 'Connect to the internet to download a Discovery song.'
			return
		}
		downloadingTrackIds = [...downloadingTrackIds, song.trackId]
		error = ''
		try {
			const result = await downloadInnerTubeFile(song.videoId, song.title, song.artist)
			if (!result.bytes) throw new Error('The downloaded file was empty.')
		} catch (cause) {
			error = cause instanceof Error ? cause.message : 'Could not download this song.'
		} finally {
			downloadingTrackIds = downloadingTrackIds.filter((id) => id !== song.trackId)
		}
	}

	const play = (song: Song) => {
		if (!isOnline || !navigator.onLine) {
			isOnline = false
			error = 'Connect to the internet to stream Discovery songs.'
			return
		}
		error = ''
		player.playYouTubeTrack({
			videoId: song.videoId,
			name: song.title,
			artist: song.artist,
			album: song.album,
			artwork: song.artwork,
			duration: song.duration / 1000,
			genre: song.genre || 'Music',
			year: song.year || '',
		})
	}

	const handleOnline = () => {
		isOnline = true
		if (!query) void loadTrending()
	}
	const handleOffline = () => {
		isOnline = false
		requestId += 1
		loading = false
		loadingTrending = false
		songs = []
		error = 'Discovery is unavailable offline.'
	}

	onMount(() => {
		if (!isDesktopApp()) {
			void goto('/library/tracks', { replaceState: true })
			return
		}
		window.addEventListener('online', handleOnline)
		window.addEventListener('offline', handleOffline)
		favoriteTrackIds = []
		if (isOnline) void loadTrending()
		else {
			loadingTrending = false
			error = 'Discovery is unavailable offline.'
		}
		return () => {
			window.removeEventListener('online', handleOnline)
			window.removeEventListener('offline', handleOffline)
		}
	})
</script>

<svelte:head>
	<title>Discover • Adi Music</title>
	<meta name="description" content="Discover music and add songs to your library." />
</svelte:head>

<LibraryNavigation variant="rail" activeSlug="discovery" layoutMode="list" isWideLayout={false} />

<main class="mx-auto flex w-full max-w-(--app-max-content-width) grow flex-col px-4 pt-(--safe-area-inset-top) pb-[calc(var(--bottom-overlay-height)+2rem)] sm:pl-24 sm:pr-8">
	<header class="flex flex-col gap-5 pb-8 pt-5 sm:pt-9">
		<h1 class="text-headline-large font-semibold tracking-tight text-onSurface">Discover</h1>
		<div class="discovery-search w-full max-w-2xl">
			<Search bind:value={query} bind:expanded placeholder="Search songs and artists" onsearch={(term) => void search(term)} />
		</div>
	</header>

	{#if resolvingVideo}
		<div class="mb-5 flex items-center gap-2 text-body-sm text-onSurfaceVariant" aria-live="polite">
			<Icon type="cached" class="size-4 animate-spin" />
			Playing…
		</div>
	{/if}

	{#if !isOnline}
		<p class="mb-5 rounded-2xl bg-surfaceContainerLow px-4 py-5 text-body-md text-onSurfaceVariant" role="status">
			Discovery needs an internet connection. Your downloaded library remains available offline.
		</p>
	{/if}

	<section aria-labelledby="top-ten-heading">
		<div class="mb-4 flex items-center justify-between gap-3">
			<h2 id="top-ten-heading" class="text-title-large font-semibold text-onSurface">{query ? 'Top results' : 'Top 10'}</h2>
			{#if query}
				<Button kind="flat" onclick={() => { query = ''; void loadTrending() }}>Clear</Button>
			{/if}
		</div>

		{#if loading || loadingTrending}
			<div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
				{#each Array.from({ length: 10 }) as _, index (index)}
					<div class="aspect-square animate-pulse rounded-2xl bg-surfaceContainerHigh"></div>
				{/each}
			</div>
		{:else if songs.length}
			<div class="top-ten-carousel">
				<Carousel variant="uncontained" label="Top ten songs">
					{#each songs as song, index (song.trackId)}
						<CarouselItem
							type="button"
							label={`#${index + 1} · ${song.title}`}
							image={song.artwork}
							aspectRatio={1}
							onclick={() => void play(song)}
							disabled={!isOnline}
						/>
					{/each}
				</Carousel>
			</div>
			<div class="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
				{#each songs as song, index (song.trackId)}
					<Card type="text" variant="outlined" image={song.artwork} headline={song.title} subhead={[song.artist, song.album, song.year].filter(Boolean).join(' · ')}>
						{#snippet action()}
							<div class="flex items-center justify-between gap-2">
								<div class="flex items-center gap-2 text-label-sm text-onSurfaceVariant">
									<span>#{index + 1}{#if song.duration} · {duration(song.duration)}{/if}</span>
									{#if song.isExplicit}<span class="rounded-md bg-surfaceContainerHigh px-1.5 py-0.5 font-semibold text-onSurface" role="img" aria-label={m.discoveryExplicit()} title={m.discoveryExplicit()}>E</span>{/if}
								</div>
								<div class="flex items-center gap-2">
								<Button
									kind="toned-low"
									class="size-10 !min-w-10 !rounded-full !p-0"
									ariaLabel="Add to playlist"
									disabled={savingTrackIds.includes(song.trackId) || !isOnline}
									onclick={() => void addSongToPlaylist(song)}
								>
									<Icon type="addPlaylist" class="size-5" />
								</Button>
								<Button
									kind="toned-low"
									class="size-10 !min-w-10 !rounded-full !p-0"
									ariaLabel="Download song to your computer"
									disabled={downloadingTrackIds.includes(song.trackId) || !isOnline}
									onclick={() => void downloadSong(song)}
								>
									{#if downloadingTrackIds.includes(song.trackId)}
										<Icon type="cached" class="size-5 animate-spin" />
									{:else}
										<Icon type="download" class="size-5" />
									{/if}
								</Button>
								<Button
									kind="toned-low"
									class="size-10 !min-w-10 !rounded-full !p-0"
									ariaLabel={favoriteTrackIds.includes(song.trackId) ? 'Remove from Favourites' : 'Save to Favourites and offline library'}
									disabled={savingTrackIds.includes(song.trackId) || (!isOnline && !favoriteTrackIds.includes(song.trackId))}
									onclick={() => void toggleSongFavorite(song)}
								>
									{#if savingTrackIds.includes(song.trackId)}
										<Icon type="cached" class="size-5 animate-spin" />
									{:else}
										<Icon type={favoriteTrackIds.includes(song.trackId) ? 'favorite' : 'favoriteOutline'} class="size-5" />
									{/if}
								</Button>
								</div>
							</div>
						{/snippet}
					</Card>
				{/each}
			</div>
		{:else if error}
			<p class="rounded-2xl bg-surfaceContainerLow px-4 py-5 text-body-md text-onSurfaceVariant">{error}</p>
		{/if}
	</section>

	{#if error && songs.length}
		<p class="mt-4 text-body-sm text-error" role="status">{error}</p>
	{/if}
</main>

<style>
	.top-ten-carousel {
		--np-carousel-item-width: 11rem;
		--np-carousel-item-height: 11rem;
		max-width: 100%;
	}

	.discovery-search :global(:focus),
	.discovery-search :global(:focus-visible),
	.discovery-search :global(:focus-within) {
		outline: none !important;
		box-shadow: none !important;
	}
</style>
