<script lang="ts">
	import { onMount } from 'svelte'
	import { Search } from 'noph-ui'
	import Button from '#lib/components/Button.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import LibraryNavigation from '#lib/components/LibraryNavigation.svelte'
	import { saveDiscoveryTrack } from '#lib/discovery/save-track.ts'

	type Song = {
		trackId: string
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
		videoThumbnails?: { url: string }[]
	}

	const YOUTUBE_INSTANCES = [
		'https://inv.nadeko.net',
		'https://invidious.nerdvpn.de',
		'https://yt.chocolatemoo53.com',
		'https://invidious.tiekoetter.com',
	]

	const GENRES = ['Afrobeats', 'R&B', 'Hip-hop', 'Pop', 'Indie', 'Electronic', 'Jazz', 'Lo-fi']

	let query = $state('')
	let expanded = $state(false)
	let songs = $state<Song[]>([])
	let resolvingVideo = $state(false)
	let savingTrackIds = $state<string[]>([])
	const player = usePlayer()
	let loading = $state(false)
	let loadingTrending = $state(true)
	let error = $state('')
	let addedTrackIds = $state<string[]>([])
	let requestId = 0

	const duration = (milliseconds = 0) => {
		if (!milliseconds) return '—'
		const total = Math.floor(milliseconds / 1000)
		return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
	}

	const normalize = (value: string) => value
		.toLowerCase()
		.replace(/\\b(official audio|official video|lyrics video|lyric video|lyrics|visualizer|audio|video|hd|4k)\\b/g, ' ')
		.replace(/[^a-z0-9 ]/g, ' ')
		.replace(/\\s+/g, ' ')
		.trim()

	const normalizeArtist = (value: string) => normalize(value.replace(/\\s+-\\s+(topic|vevo)$/i, ''))

	type ITunesTrack = {
		trackId: number
		trackName: string
		artistName: string
		collectionName?: string
		artworkUrl100?: string
		trackTimeMillis?: number
		releaseDate?: string
		primaryGenreName?: string
		trackViewUrl?: string
	}

	const fetchSongs = async (term: string): Promise<Song[]> => {
		const params = new URLSearchParams({ term, entity: 'song', limit: '50', country: 'US' })
		const response = await fetch(`https://itunes.apple.com/search?${params}`, {
			headers: { Accept: 'application/json' },
			signal: AbortSignal.timeout(12000),
		})
		if (!response.ok) throw new Error(`Apple Music metadata search returned ${response.status}`)
		const data = await response.json() as { results?: ITunesTrack[] }
		const separator = term.lastIndexOf(' - ')
		const expectedTitle = separator >= 0 ? normalize(term.slice(0, separator)) : ''
		const expectedArtist = separator >= 0 ? normalizeArtist(term.slice(separator + 3)) : ''
		const tracks = (data.results || []).filter((track) => {
			if (!track.trackName || !track.artistName) return false
			if (expectedTitle && normalize(track.trackName) !== expectedTitle) return false
			if (expectedArtist && normalizeArtist(track.artistName) !== expectedArtist) return false
			if (!expectedTitle && normalizeArtist(track.artistName) !== normalizeArtist(term)) return false
			return true
		})
		if (!tracks.length) return []

		const youtubeParams = new URLSearchParams({ q: term, type: 'video', page: '1', sort: 'relevance' })
		let videos: YouTubeVideo[] = []
		let lastError: unknown
		for (const instance of YOUTUBE_INSTANCES) {
			try {
				const youtubeResponse = await fetch(`${instance}/api/v1/search?${youtubeParams}`, {
					headers: { Accept: 'application/json' },
					signal: AbortSignal.timeout(9000),
				})
				if (!youtubeResponse.ok) throw new Error(`YouTube search returned ${youtubeResponse.status}`)
				videos = await youtubeResponse.json() as YouTubeVideo[]
				if (videos.length) break
			} catch (cause) {
				lastError = cause
			}
		}

		return tracks.flatMap((track): Song[] => {
			const title = normalize(track.trackName)
			const artist = normalizeArtist(track.artistName)
			const match = videos.find((video) =>
				video.type === 'video'
				&& Boolean(video.videoId)
				&& normalize(video.title) === title
				&& normalizeArtist(video.author || '') === artist
			)
			if (!match) return []
			return [{
				trackId: String(track.trackId),
				title: track.trackName,
				artist: track.artistName,
				album: track.collectionName || 'Single',
				artwork: (track.artworkUrl100 || '').replace('100x100bb', '600x600bb'),
				duration: track.trackTimeMillis || (match.lengthSeconds || 0) * 1000,
				genre: track.primaryGenreName || 'Music',
				year: track.releaseDate ? track.releaseDate.slice(0, 4) : '',
				trackUrl: track.trackViewUrl,
				youtubeVideoId: match.videoId,
			}]
		})
	}

	const findPlayableYouTubeAudio = async (song: Song) => {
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
				const results: YouTubeVideo[] = song.youtubeVideoId
					? [{ type: 'video', videoId: song.youtubeVideoId, title: song.title, author: song.artist, lengthSeconds: song.duration / 1000 }]
					: await (async () => {
						const searchResponse = await fetch(`${instance}/api/v1/search?${params}`, {
							headers: { Accept: 'application/json' },
							signal: AbortSignal.timeout(9000),
						})
						if (!searchResponse.ok) throw new Error(`YouTube search returned ${searchResponse.status}`)
						return await searchResponse.json() as YouTubeVideo[]
					})()
				const candidates = results.filter((video) => {
					if (video.type !== 'video' || !video.videoId || !video.title || !video.author) return false
					if (song.youtubeVideoId) return video.videoId === song.youtubeVideoId
					const title = normalize(video.title)
					const author = normalize(video.author)
					return title.includes(expectedTitle)
						&& (title.includes(expectedArtist) || author.includes(expectedArtist))
				})
				for (const video of candidates.slice(0, 5)) {
					try {
						const detailsResponse = await fetch(`${instance}/api/v1/videos/${encodeURIComponent(video.videoId)}`, {
							headers: { Accept: 'application/json' },
							signal: AbortSignal.timeout(12000),
						})
						if (!detailsResponse.ok) throw new Error(`Audio source returned ${detailsResponse.status}`)
						const details = await detailsResponse.json()
						const formats = Array.isArray(details.adaptiveFormats) ? details.adaptiveFormats : []
						const audioFormats = formats.filter((format: any) => {
							const mimeType = String(format.type || format.mimeType || '').toLowerCase()
							return typeof format.url === 'string' && mimeType.startsWith('audio/')
						})
						const format = audioFormats.find((item: any) => String(item.type || item.mimeType).toLowerCase().includes('audio/mp4'))
							|| audioFormats.find((item: any) => String(item.type || item.mimeType).toLowerCase().includes('audio/webm'))
						if (!format) continue
						const mimeType = String(format.type || format.mimeType).toLowerCase()
						return {
							video,
							url: format.url as string,
							extension: mimeType.includes('audio/webm') ? 'webm' as const : 'm4a' as const,
						}
					} catch (cause) {
						lastError = cause
					}
				}
			} catch (cause) {
				lastError = cause
			}
		}

		if (lastError instanceof Error) throw new Error(`YouTube audio couldn't be resolved: ${lastError.message}`)
		throw new Error(`No playable YouTube audio stream was found for “${song.title}”.`)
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
	const addToLibrary = async (song: Song): Promise<number> => {
		if (savingTrackIds.includes(song.trackId)) throw new Error('This song is already being saved.')
		savingTrackIds = [...savingTrackIds, song.trackId]
		error = ''
		try {
			const audio = await findPlayableYouTubeAudio(song)
			const trackId = await saveDiscoveryTrack({
				id: audio.video.videoId,
				source: 'youtube',
				name: song.title,
				artist: song.artist,
				album: song.album,
				genre: song.genre,
				duration: Math.round((audio.video.lengthSeconds || song.duration / 1000) * 1000),
				artwork: song.artwork,
				downloadUrl: audio.url,
				extension: audio.extension,
			})
			addedTrackIds = [...new Set([...addedTrackIds, song.trackId])]
			localStorage.setItem('adi-music-discovery-library-v1', JSON.stringify(addedTrackIds))
			return trackId
		} finally {
			savingTrackIds = savingTrackIds.filter((id) => id !== song.trackId)
		}
	}

	const play = async (song: Song) => {
		if (resolvingVideo) return
		resolvingVideo = true
		error = ''
		try {
			if (!song.youtubeVideoId) throw new Error('No exact YouTube audio match was found for this track.')
			player.playYouTubeTrack({
				videoId: song.youtubeVideoId,
				name: song.title,
				artist: song.artist,
				album: song.album,
				artwork: song.artwork,
				duration: song.duration / 1000,
				genre: song.genre,
			})
		} catch (cause) {
			error = cause instanceof Error ? cause.message : 'Could not play this song on YouTube.'
		} finally {
			resolvingVideo = false
		}
	}

	onMount(() => {
		try {
			const downloaded = localStorage.getItem('adi-music-discovery-library-v1')
			if (downloaded) addedTrackIds = (JSON.parse(downloaded) as unknown[]).filter((id): id is string => typeof id === 'string')
		} catch {
			addedTrackIds = []
		}
		void loadTrending()
	})
</script>

<svelte:head>
	<title>Discover • Adi Music</title>
	<meta name="description" content="Discover songs from YouTube Music." />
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
			<p class="mt-2 text-body-md text-onSurfaceVariant">Discover songs from the YouTube Music catalogue.</p>
		</div>
		<div class="discovery-search w-full max-w-2xl">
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
			<span>Connecting to YouTube…</span>
		</section>
	{/if}

	<section aria-labelledby="music-heading">
		<div class="mb-3 flex items-center justify-between gap-3">
			<div>
				<h2 id="music-heading" class="text-title-lg font-semibold text-onSurface">{query ? `Results for “${query}”` : 'Popular songs'}</h2>
				<p class="mt-0.5 text-body-sm text-onSurfaceVariant">YouTube Music · song details</p>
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
							<Button
								kind="toned-low"
								class="shrink-0 gap-1.5"
								disabled={savingTrackIds.includes(song.trackId) || addedTrackIds.includes(song.trackId)}
								onclick={async () => {
									try { await addToLibrary(song) }
									catch (cause) { error = cause instanceof Error ? cause.message : 'Could not save this song offline.' }
								}}
							>
								{#if savingTrackIds.includes(song.trackId)}
									<Icon type="progress_activity" class="size-4 animate-spin" />
									Saving
								{:else if addedTrackIds.includes(song.trackId)}
									<Icon type="check" class="size-4" />
									Offline
								{:else}
									<Icon type="libraryAdd" class="size-4" />
									Save to library
								{/if}
							</Button>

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

	<p class="mt-8 border-t border-outlineVariant/40 pt-4 text-body-sm text-onSurfaceVariant">
		Apple iTunes supplies track metadata and artwork. Playback uses the exact matching YouTube recording. Save to library when you want an offline copy.
	</p>
</main>

<style>
	.discovery-search :global(:focus),
	.discovery-search :global(:focus-visible),
	.discovery-search :global(:focus-within) {
		outline: none !important;
		box-shadow: none !important;
	}
</style>
