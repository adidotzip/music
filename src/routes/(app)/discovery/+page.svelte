<script lang="ts">
	import { onMount } from 'svelte'
	import { Search } from 'noph-ui'
	import Button from '#lib/components/Button.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import LibraryNavigation from '#lib/components/LibraryNavigation.svelte'
	import { saveDiscoveryTrack } from '#lib/discovery/save-track.ts'

	type Song = {
		trackId: number
		title: string
		artist: string
		album: string
		artwork: string
		duration: number
		genre: string
		year: string
		trackUrl?: string
		youtubeVideoId?: string
	}

	type YouTubeVideo = {
		type?: string
		videoId: string
		title: string
		author: string
		lengthSeconds?: number
	}

	const YOUTUBE_INSTANCES = [
		'https://inv.nadeko.net',
		'https://invidious.nerdvpn.de',
		'https://yt.chocolatemoo53.com',
		'https://invidious.tiekoetter.com',
	]

	const GENRES = ['Afrobeats', 'R&B', 'Hip-hop', 'Pop', 'Indie', 'Electronic', 'Jazz', 'Lo-fi']
	const SAVED_KEY = 'adi-music-discovery-saved-v1'

	let query = $state('')
	let expanded = $state(false)
	let songs = $state<Song[]>([])
	let saved = $state<Song[]>([])
	let activeSong = $state<Song | null>(null)
	let resolvingVideo = $state(false)
	let loading = $state(false)
	let loadingTrending = $state(true)
	let error = $state('')
	let addingTrackIds = $state<number[]>([])
	let addedTrackIds = $state<number[]>([])
	let requestId = 0
	let playbackRequestId = 0

	const duration = (milliseconds = 0) => {
		if (!milliseconds) return '—'
		const total = Math.floor(milliseconds / 1000)
		return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
	}

	const normalize = (value: string) => value.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()

	const fetchSongs = async (term: string) => {
		const params = new URLSearchParams({ term, entity: 'song', limit: '30', country: 'US' })
		const response = await fetch(`https://itunes.apple.com/search?${params}`, {
			headers: { Accept: 'application/json' },
			signal: AbortSignal.timeout(10000),
		})
		if (!response.ok) throw new Error('Apple Music search is unavailable right now.')
		const data = await response.json()
		return (data.results || []).filter((item: any) => item.trackId && item.trackName && item.artistName).map((item: any): Song => ({
			trackId: item.trackId,
			title: item.trackName,
			artist: item.artistName,
			album: item.collectionName || 'Single',
			artwork: (item.artworkUrl100 || '').replace('100x100bb', '600x600bb'),
			duration: item.trackTimeMillis || 0,
			genre: item.primaryGenreName || 'Music',
			year: item.releaseDate ? String(item.releaseDate).slice(0, 4) : '',
			trackUrl: item.trackViewUrl,
		}))
	}

	const findYouTubeMatch = async (song: Song): Promise<YouTubeVideo | null> => {
		const params = new URLSearchParams({
			q: `${song.title} ${song.artist} official audio`,
			type: 'video',
			page: '1',
			sort: 'relevance',
		})
		const expectedTitle = normalize(song.title)
		const expectedArtist = normalize(song.artist)
		let lastError: unknown

		for (const instance of YOUTUBE_INSTANCES) {
			try {
				const response = await fetch(`${instance}/api/v1/search?${params}`, {
					headers: { Accept: 'application/json' },
					signal: AbortSignal.timeout(9000),
				})
				if (!response.ok) throw new Error(`YouTube search returned ${response.status}`)
				const results = await response.json() as YouTubeVideo[]
				const match = results.find((video) => {
					if (video.type !== 'video' || !video.videoId || !video.title || !video.author) return false
					const title = normalize(video.title)
					const author = normalize(video.author)
					const hasTitle = title.includes(expectedTitle)
					const hasArtist = title.includes(expectedArtist) || author.includes(expectedArtist)
					return hasTitle && hasArtist
				})
				if (match) return match
			} catch (cause) {
				lastError = cause
			}
		}

		if (lastError && !YOUTUBE_INSTANCES.length) throw lastError
		return null
	}

	const search = async (term: string) => {
		const clean = term.trim()
		if (!clean) return
		const current = ++requestId
		query = clean
		expanded = false
		loading = true
		error = ''
		songs = []
		try {
			const tracks = await fetchSongs(clean)
			if (current !== requestId) return
			songs = tracks
			if (!tracks.length) error = 'No songs found. Try another search.'
		} catch (cause) {
			if (current !== requestId) return
			error = cause instanceof Error ? cause.message : 'Could not search music.'
		} finally {
			if (current === requestId) loading = false
		}
	}

	const loadTrending = async () => {
		loadingTrending = true
		error = ''
		try {
			songs = await fetchSongs('top hits')
		} catch (cause) {
			error = cause instanceof Error ? cause.message : 'Could not load music.'
		} finally {
			loadingTrending = false
		}
	}
	const isSaved = (song: Song) => saved.some((item) => item.trackId === song.trackId)

	const toggleSaved = (song: Song) => {
		saved = isSaved(song)
			? saved.filter((item) => item.trackId !== song.trackId)
			: [song, ...saved]
		localStorage.setItem(SAVED_KEY, JSON.stringify(saved))
	}

	const addToLibrary = async (song: Song) => {
		if (addingTrackIds.includes(song.trackId) || addedTrackIds.includes(song.trackId)) return
		addingTrackIds = [...addingTrackIds, song.trackId]
		error = ''
		try {
			const params = new URLSearchParams({ query: song.title + ' ' + song.artist, limit: '20', only_downloadable: 'true', sort_method: 'relevant' })
			const response = await fetch('https://api.audius.co/v1/tracks/search?' + params, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(12000) })
			if (!response.ok) throw new Error('Could not find a downloadable version right now.')
			const result = await response.json()
			const candidates = Array.isArray(result.data) ? result.data : []
			const title = normalize(song.title)
			const artist = normalize(song.artist)
			const match = candidates.find((track: any) => track.is_downloadable === true && normalize(track.title || '') === title && normalize(track.user?.name || '') === artist)
			if (!match) throw new Error('No exact downloadable match is available on Audius for this song.')
			await saveDiscoveryTrack({ id: String(match.id), source: 'audius', name: song.title, artist: song.artist, album: song.album, genre: song.genre, duration: Math.round((match.duration || 0) * 1000), artwork: song.artwork, downloadUrl: 'https://api.audius.co/v1/tracks/' + encodeURIComponent(match.id) + '/download', extension: 'mp3' })
			addedTrackIds = [...addedTrackIds, song.trackId]
		} catch (cause) {
			error = cause instanceof Error ? cause.message : 'Could not add this song to your offline library.'
		} finally {
			addingTrackIds = addingTrackIds.filter((id) => id !== song.trackId)
		}
	}

	const play = async (song: Song) => {
		if (activeSong?.trackId === song.trackId && song.youtubeVideoId) return
		const current = ++playbackRequestId
		activeSong = null
		resolvingVideo = true
		error = ''
		try {
			const match = await findYouTubeMatch(song)
			if (current !== playbackRequestId) return
			if (!match) throw new Error(`Couldn't find an exact YouTube match for “${song.title}” by ${song.artist}.`)
			activeSong = { ...song, youtubeVideoId: match.videoId }
		} catch (cause) {
			if (current === playbackRequestId) error = cause instanceof Error ? cause.message : 'Could not find this song on YouTube.'
		} finally {
			if (current === playbackRequestId) resolvingVideo = false
		}
	}
	onMount(() => {
		try {
			const stored = localStorage.getItem(SAVED_KEY)
			if (stored) saved = JSON.parse(stored) as Song[]
		} catch {
			saved = []
		}
		void loadTrending()
	})
</script>

<svelte:head>
	<title>Discover • Adi Music</title>
	<meta name="description" content="Discover songs from the iTunes catalog." />
</svelte:head>

<LibraryNavigation variant="rail" activeSlug="discovery" layoutMode="list" isWideLayout={false} />

<main class="mx-auto flex w-full max-w-(--app-max-content-width) grow flex-col px-4 pt-(--safe-area-inset-top) pb-[calc(var(--bottom-overlay-height)+2rem)] sm:pl-24 sm:pr-8">
	<header class="flex flex-col gap-5 pb-7 pt-5 sm:pt-9">
		<div class="flex items-center gap-2 text-label-md font-medium text-onSurfaceVariant">
			<Icon type="compass" class="size-4" />
			<span>DISCOVER</span>
		</div>
		<div>
			<h1 class="text-display-small font-semibold tracking-tight text-onSurface">Find your next favourite.</h1>
			<p class="mt-2 text-body-md text-onSurfaceVariant">Discover songs with iTunes metadata and matching YouTube playback.</p>
		</div>
		<div class="w-full max-w-2xl">
			<Search bind:value={query} bind:expanded placeholder="Search songs, artists and mixes" onsearch={(term) => void search(term)} />
		</div>
		<div class="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
			{#each GENRES as genre (genre)}
				<button class="shrink-0 rounded-full border border-outlineVariant/70 bg-surfaceContainerLow px-4 py-2 text-label-md text-onSurfaceVariant transition-colors hover:bg-surfaceContainerHigh hover:text-onSurface" onclick={() => void search(genre)}>{genre}</button>
			{/each}
		</div>
	</header>

	{#if resolvingVideo}
		<section class="mb-8 flex items-center gap-3 rounded-2xl bg-surfaceContainerLow px-4 py-4 text-body-sm text-onSurfaceVariant" aria-live="polite">
			<Icon type="progress_activity" class="size-5 animate-spin" />
			<span>Finding the exact YouTube version…</span>
		</section>
	{/if}

	{#if activeSong}
		<section class="mb-8 overflow-hidden rounded-3xl bg-surfaceContainerLow" aria-label="Now playing">
			<div class="aspect-video w-full bg-black">
				<iframe
					class="h-full w-full"
					src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(activeSong.youtubeVideoId || '')}?autoplay=1&rel=0&playsinline=1`}
					title={`${activeSong.title} by ${activeSong.artist}`}
					allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
					referrerpolicy="strict-origin-when-cross-origin"
					allowfullscreen
				></iframe>
			</div>
			<div class="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
				<div class="min-w-0">
					<p class="truncate text-title-md font-semibold text-onSurface">{activeSong.title}</p>
					<p class="mt-1 truncate text-body-sm text-onSurfaceVariant">{activeSong.artist}</p>
				</div>
				<div class="flex items-center gap-2">
					<Button kind="outlined" onclick={() => toggleSaved(activeSong!)}>
						<Icon type={isSaved(activeSong) ? 'check' : 'favoriteOutline'} class="size-4" />
						{isSaved(activeSong) ? 'Saved' : 'Save'}
					</Button>
					<Button kind="toned" onclick={() => (activeSong = null)}><Icon type="close" class="size-4" /></Button>
				</div>
			</div>
		</section>
	{/if}

	<section aria-labelledby="music-heading">
		<div class="mb-3 flex items-center justify-between gap-3">
			<div>
				<h2 id="music-heading" class="text-title-lg font-semibold text-onSurface">{query ? `Results for “${query}”` : 'Popular songs'}</h2>
				<p class="mt-0.5 text-body-sm text-onSurfaceVariant">iTunes song details · YouTube playback</p>
			</div>
			{#if query}
				<button class="text-label-md text-primary" onclick={() => { query = ''; void loadTrending() }}>Clear</button>
			{/if}
		</div>

		{#if loading || loadingTrending}
			<div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
				{#each Array.from({ length: 6 }) as _, i (i)}
					<div class="flex gap-3 rounded-2xl p-2">
						<div class="size-20 shrink-0 animate-pulse rounded-xl bg-surfaceContainerHigh"></div>
						<div class="flex flex-1 flex-col justify-center gap-2">
							<div class="h-4 w-4/5 animate-pulse rounded bg-surfaceContainerHigh"></div>
							<div class="h-3 w-2/5 animate-pulse rounded bg-surfaceContainerHigh"></div>
						</div>
					</div>
				{/each}
			</div>
		{:else if songs.length}
			<div class="grid gap-x-5 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
				{#each songs as song (song.trackId)}
					<article class="group flex min-w-0 items-center gap-3 rounded-2xl p-2 transition-colors hover:bg-surfaceContainerLow">
						<button class="relative size-20 shrink-0 overflow-hidden rounded-xl bg-surfaceContainerHigh text-left" aria-label={`Play ${song.title} on YouTube`} onclick={() => void play(song)}>
							<img src={song.artwork} alt="" loading="lazy" class="h-full w-full object-cover" />
							<span class="absolute inset-0 grid place-items-center bg-black/0 text-white opacity-0 transition group-hover:bg-black/35 group-hover:opacity-100"><Icon type="play" class="size-7" /></span>
							<span class="absolute bottom-1 right-1 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-white">{duration(song.duration)}</span>
						</button>
						<div class="min-w-0 flex-1">
							<button class="block max-w-full text-left text-body-md font-medium leading-snug text-onSurface hover:underline" onclick={() => void play(song)}>{song.title}</button>
							<p class="mt-1 truncate text-body-sm text-onSurfaceVariant">{song.artist}</p>
							<p class="mt-1 text-label-sm text-onSurfaceVariant">{[song.album, song.year].filter(Boolean).join(' · ')}</p>
						</div>
						<div class="flex shrink-0 items-center gap-1">
							<button
								class="grid size-9 place-items-center rounded-full text-onSurfaceVariant hover:bg-surfaceContainerHigh hover:text-onSurface disabled:opacity-40"
								aria-label={addedTrackIds.includes(song.trackId) ? 'Available offline in library' : 'Download exact audio match for offline listening'}
								title={addedTrackIds.includes(song.trackId) ? 'Available offline in your library' : 'Download an exact Audius audio match for offline listening'}
								disabled={addingTrackIds.includes(song.trackId) || addedTrackIds.includes(song.trackId)}
								onclick={() => void addToLibrary(song)}
							>
								{#if addingTrackIds.includes(song.trackId)}
									<Icon type="progress_activity" class="size-5 animate-spin" />
								{:else}
									<Icon type={addedTrackIds.includes(song.trackId) ? 'check' : 'libraryAdd'} class="size-5" />
								{/if}
							</button>
							<button class="grid size-9 place-items-center rounded-full text-onSurfaceVariant hover:bg-surfaceContainerHigh hover:text-onSurface" aria-label={isSaved(song) ? 'Remove saved song' : 'Save song'} onclick={() => toggleSaved(song)}>
								<Icon type={isSaved(song) ? 'favorite' : 'favoriteOutline'} class="size-5" />
							</button>
						</div>
					</article>
				{/each}
			</div>
			{#if error}
				<p class="mt-3 rounded-xl bg-surfaceContainerLow px-4 py-3 text-body-sm text-onSurfaceVariant">{error}</p>
			{/if}
		{:else if error}
			<div class="rounded-2xl bg-surfaceContainerLow px-5 py-6">
				<p class="text-body-md text-onSurface">{error}</p>
				<p class="mt-1 text-body-sm text-onSurfaceVariant">Try again in a moment.</p>
			</div>
		{/if}
	</section>

	{#if saved.length}
		<section class="mt-10 border-t border-outlineVariant/40 pt-7" aria-labelledby="saved-heading">
			<div class="mb-3">
				<h2 id="saved-heading" class="text-title-lg font-semibold text-onSurface">Saved for later</h2>
				<p class="mt-1 text-body-sm text-onSurfaceVariant">Your saved picks on this device.</p>
			</div>
			<div class="grid gap-x-5 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
				{#each saved as song (song.trackId)}
					<article class="flex min-w-0 items-center gap-3 rounded-2xl p-2">
						<button class="size-16 shrink-0 overflow-hidden rounded-xl bg-surfaceContainerHigh" onclick={() => play(song)} aria-label={`Play ${song.title}`}>
							<img src={song.artwork} alt="" loading="lazy" class="h-full w-full object-cover" />
						</button>
						<div class="min-w-0 flex-1">
							<p class="truncate text-body-md font-medium text-onSurface">{song.title}</p>
							<p class="truncate text-body-sm text-onSurfaceVariant">{song.artist}</p>
						</div>
						<button class="grid size-9 place-items-center rounded-full text-onSurfaceVariant hover:bg-surfaceContainerHigh" onclick={() => toggleSaved(song)} aria-label="Remove saved song"><Icon type="close" class="size-4" /></button>
					</article>
				{/each}
			</div>
		</section>
	{/if}

	<p class="mt-8 border-t border-outlineVariant/40 pt-4 text-body-sm text-onSurfaceVariant">
		Discovery uses iTunes for song metadata and artwork, then matches playback to YouTube by title and artist. Offline downloads are separate audio files from exact-match downloadable Audius tracks, saved directly into your library.
	</p>
</main>
