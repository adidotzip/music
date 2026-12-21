<script lang="ts">
	import { onMount } from 'svelte'
	import { goto } from '$app/navigation'
	import { Search } from 'noph-ui'
	import Button from '#lib/components/Button.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import LibraryNavigation from '#lib/components/LibraryNavigation.svelte'
	import {
		downloadInnerTubeTrack,
		getInnerTubePlayer,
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
		genre: string
		year: string
		browseId?: string
	}

	const GENRES = ['Afrobeats', 'R&B', 'Hip-hop', 'Pop', 'Indie', 'Electronic', 'Jazz', 'Lo-fi']
	const player = usePlayer()

	let query = $state('')
	let expanded = $state(false)
	let songs = $state<Song[]>([])
	let resolvingVideo = $state(false)
	let savingTrackIds = $state<string[]>([])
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

	const normalize = (value: string) => value.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\b(official audio|official video|lyrics video|lyric video|lyrics|visualizer|audio|video|hd|4k)\b/g, ' ').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
	const normalizeArtist = (value: string) => normalize(value.replace(/\s+-\s+(topic|vevo)$/i, ''))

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
		artwork: item.thumbnail,
		duration: parseDuration(item.duration),
		genre: 'Music',
		year: '',
		browseId: item.browseId,
	})

	const fetchSongs = async (term: string): Promise<Song[]> =>
		(await searchInnerTube(term)).map(mapSong)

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
			let tracks = await fetchSongs(clean)
			const separator = clean.lastIndexOf(' - ')
			if (separator >= 0) {
				const expectedTitle = normalize(clean.slice(0, separator))
				const expectedArtist = normalizeArtist(clean.slice(separator + 3))
				tracks = tracks.filter((track) => normalize(track.title) === expectedTitle && normalizeArtist(track.artist) === expectedArtist)
			}
			if (current !== requestId) return
			songs = tracks
			if (!tracks.length) error = 'No songs found. Try another search.'
		} catch (cause) {
			if (current !== requestId) return
			error = cause instanceof Error ? cause.message : 'Could not search YouTube Music.'
		} finally {
			if (current === requestId) loading = false
		}
	}

	const loadTrending = async () => {
		loadingTrending = true
		error = ''
		try {
			songs = await fetchSongs('top songs')
			if (!songs.length) error = 'No popular songs were returned by YouTube Music.'
		} catch (cause) {
			error = cause instanceof Error ? cause.message : 'Could not load YouTube Music.'
		} finally {
			loadingTrending = false
		}
	}

	const addToLibrary = async (song: Song) => {
		if (savingTrackIds.includes(song.trackId)) return
		savingTrackIds = [...savingTrackIds, song.trackId]
		error = ''
		try {
			const result = await downloadInnerTubeTrack(song.videoId, song.title, song.artist)
			addedTrackIds = [...new Set([...addedTrackIds, song.trackId])]
			localStorage.setItem('adi-music-discovery-library-v1', JSON.stringify(addedTrackIds))
			return result.path
		} finally {
			savingTrackIds = savingTrackIds.filter((id) => id !== song.trackId)
		}
	}

	const play = async (song: Song) => {
		if (resolvingVideo) return
		resolvingVideo = true
		error = ''
		try {
			const details = await getInnerTubePlayer(song.videoId)
			if (!details.audioUrl) {
				throw new Error('YouTube Music did not return a directly playable audio stream for this track. It may require a signed or SABR stream that is not supported yet.')
			}
			player.playExternalTrack({
				name: song.title,
				artist: song.artist,
				album: song.album,
				artwork: song.artwork,
				duration: details.durationSeconds || song.duration / 1000,
				genre: song.genre,
				streamUrl: details.audioUrl,
			})
		} catch (cause) {
			error = cause instanceof Error ? cause.message : 'Could not play this YouTube Music track.'
		} finally {
			resolvingVideo = false
		}
	}

	onMount(() => {
		if (!isDesktopApp()) {
			void goto('/library/tracks', { replaceState: true })
			return
		}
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
			<p class="mt-2 text-body-md text-onSurfaceVariant">Search YouTube Music directly from the desktop app.</p>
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
									catch (cause) { error = cause instanceof Error ? cause.message : 'Could not download this track.' }
								}}
							>
								{#if savingTrackIds.includes(song.trackId)}
									<Icon type="progress_activity" class="size-4 animate-spin" />
									Downloading
								{:else if addedTrackIds.includes(song.trackId)}
									<Icon type="check" class="size-4" />
									Downloaded
								{:else}
									<Icon type="libraryAdd" class="size-4" />
									Download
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
		Search and track details come directly from YouTube Music through InnerTube. Downloads are saved to a location you choose on your computer. Some streams may be unavailable for direct download.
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
