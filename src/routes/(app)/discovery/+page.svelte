<script lang="ts">
	import { onMount } from 'svelte'
	import { Search } from 'noph-ui'
	import Button from '#lib/components/Button.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import LibraryNavigation from '#lib/components/LibraryNavigation.svelte'

	type Video = {
		type?: string
		videoId: string
		title: string
		author: string
		lengthSeconds?: number
		viewCountText?: string
		publishedText?: string
		videoThumbnails?: { quality?: string; url: string; width?: number; height?: number }[]
	}

	const INSTANCES = [
		'https://inv.nadeko.net',
		'https://invidious.nerdvpn.de',
		'https://yt.chocolatemoo53.com',
		'https://invidious.tiekoetter.com',
	]
	const GENRES = ['Afrobeats', 'R&B', 'Hip-hop', 'Pop', 'Indie', 'Electronic', 'Jazz', 'Lo-fi']
	const SAVED_KEY = 'adi-music-discovery-saved-v1'
	const STOP_WORDS = new Set(['a', 'an', 'and', 'by', 'for', 'from', 'in', 'is', 'live', 'music', 'of', 'official', 'on', 'the', 'to', 'video', 'with', 'song', 'songs', 'audio'])
	const NON_MUSIC_TERMS = new Set(['reaction', 'reacts', 'review', 'explained', 'tutorial', 'interview', 'podcast', 'gameplay', 'lyrics', 'karaoke', 'cover', 'shorts'])

	let query = $state('')
	let expanded = $state(false)
	let videos = $state<Video[]>([])
	let saved = $state<Video[]>([])
	let activeVideo = $state<Video | null>(null)
	let loading = $state(false)
	let loadingTrending = $state(true)
	let error = $state('')
	let source = $state('')
	let requestId = 0

	const normalize = (value: string) =>
		value.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()

	const thumbnail = (video: Video) =>
		video.videoThumbnails?.find((item) => item.quality === 'maxres')?.url ||
		video.videoThumbnails?.find((item) => item.quality === 'high')?.url ||
		`https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`

	const duration = (seconds = 0) => {
		if (!seconds) return '—'
		const minutes = Math.floor(seconds / 60)
		return `${minutes}:${String(seconds % 60).padStart(2, '0')}`
	}

	const matchesSearch = (video: Video, term: string) => {
		const tokens = normalize(term).split(' ').filter((token) => token.length > 1 && !STOP_WORDS.has(token))
		if (!tokens.length) return false

		const title = normalize(video.title)
		const author = normalize(video.author)
		const searchable = new Set(`${title} ${author}`.split(' '))
		const titleWords = new Set(title.split(' '))
		const rejected = [...NON_MUSIC_TERMS].some((token) => titleWords.has(token))
		if (rejected) return false

		// Every meaningful search term must appear in the track title or artist/channel.
		// Partial matches are what allowed unrelated videos into the results.
		if (!tokens.every((token) => searchable.has(token))) return false

		// Artist-only and title-only searches are valid. Combined searches must match both.
		if (tokens.length > 1) {
			const authorWords = new Set(author.split(' '))
			const allInTitle = tokens.every((token) => titleWords.has(token))
			const allInAuthor = tokens.every((token) => authorWords.has(token))
			const splitAcrossBoth = tokens.some((token) => titleWords.has(token)) &&
				tokens.some((token) => authorWords.has(token))
			if (!allInTitle && !allInAuthor && !splitAcrossBoth) return false
		}
		return true
	}

	const fetchFromYoutube = async (term: string) => {
		const params = new URLSearchParams({ q: term, type: 'video', page: '1', sort: 'relevance' })
		let lastError: unknown
		for (const instance of INSTANCES) {
			try {
				const response = await fetch(`${instance}/api/v1/search?${params}`, {
					headers: { Accept: 'application/json' },
					signal: AbortSignal.timeout(9000),
				})
				if (!response.ok) throw new Error(`Search returned ${response.status}`)
				const data = (await response.json()) as Video[]
				const tracks = Array.isArray(data)
					? data.filter((item) =>
							item.type === 'video' &&
							Boolean(item.videoId && item.title && item.author) &&
							matchesSearch(item, term),
						)
					: []
				if (tracks.length) {
					source = new URL(instance).hostname
					return tracks.slice(0, 24)
				}
			} catch (cause) {
				lastError = cause
			}
		}
		if (lastError instanceof Error) throw lastError
		return []
	}

	const search = async (term: string) => {
		const clean = term.trim()
		if (!clean) return
		const searchTerm = clean.toLowerCase() === 'r&b' ? 'rhythm and blues' : clean
		const current = ++requestId
		query = clean
		expanded = false
		loadingTrending = false
		loading = true
		error = ''
		videos = []
		try {
			const found = await fetchFromYoutube(searchTerm)
			if (current !== requestId) return
			videos = found
			if (!found.length) error = 'No matching music videos found. Try a song title or artist.'
		} catch (cause) {
			if (current !== requestId) return
			error = cause instanceof Error ? cause.message : 'Could not search YouTube.'
		} finally {
			if (current === requestId) loading = false
		}
	}

	const loadTrending = async () => {
		const current = ++requestId
		loadingTrending = true
		error = ''
		try {
			const found = await fetchFromYoutube('top songs 2026')
			if (current !== requestId) return
			videos = found
			if (!found.length) error = 'No popular songs found right now. Try searching for an artist or song.'
		} catch (cause) {
			if (current !== requestId) return
			error = cause instanceof Error ? cause.message : 'Could not load music.'
		} finally {
			if (current === requestId) loadingTrending = false
		}
	}

	const isSaved = (video: Video) => saved.some((item) => item.videoId === video.videoId)

	const toggleSaved = (video: Video) => {
		saved = isSaved(video)
			? saved.filter((item) => item.videoId !== video.videoId)
			: [video, ...saved]
		localStorage.setItem(SAVED_KEY, JSON.stringify(saved))
	}

	const play = (video: Video) => {
		activeVideo = video
	}

	onMount(() => {
		try {
			const stored = localStorage.getItem(SAVED_KEY)
			if (stored) saved = JSON.parse(stored) as Video[]
		} catch {
			saved = []
		}
		void loadTrending()
	})
</script>

<svelte:head>
	<title>Discover • Adi Music</title>
	<meta name="description" content="Find your next favourite song on YouTube." />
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
			<p class="mt-2 text-body-md text-onSurfaceVariant">Explore music from across YouTube.</p>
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

	{#if activeVideo}
		<section class="mb-8 overflow-hidden rounded-3xl bg-surfaceContainerLow" aria-label="Now playing">
			<div class="aspect-video w-full bg-black">
				<iframe
					class="h-full w-full"
					src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(activeVideo.videoId)}?autoplay=1&rel=0&playsinline=1`}
					title={activeVideo.title}
					allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
					referrerpolicy="strict-origin-when-cross-origin"
					allowfullscreen
				></iframe>
			</div>
			<div class="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
				<div class="min-w-0">
					<p class="truncate text-title-md font-semibold text-onSurface">{activeVideo.title}</p>
					<p class="mt-1 truncate text-body-sm text-onSurfaceVariant">{activeVideo.author}</p>
				</div>
				<div class="flex items-center gap-2">
					<Button kind="outlined" onclick={() => toggleSaved(activeVideo!)}>
						<Icon type={isSaved(activeVideo) ? 'check' : 'libraryAdd'} class="size-4" />
						{isSaved(activeVideo) ? 'In library' : 'Add to library'}
					</Button>
					<a class="rounded-full px-4 py-2 text-label-md text-onSurfaceVariant hover:bg-surfaceContainerHigh" href={`https://www.youtube.com/watch?v=${activeVideo.videoId}`} target="_blank" rel="noreferrer">YouTube <Icon type="openInNew" class="inline size-3.5" /></a>
					<Button kind="toned" onclick={() => (activeVideo = null)}><Icon type="close" class="size-4" /></Button>
				</div>
			</div>
		</section>
	{/if}

	<section aria-labelledby="music-heading">
		<div class="mb-3 flex items-center justify-between gap-3">
			<div>
				<h2 id="music-heading" class="text-title-lg font-semibold text-onSurface">{query ? `Results for “${query}”` : 'Popular songs'}</h2>
				<p class="mt-0.5 text-body-sm text-onSurfaceVariant">{source ? `YouTube · via ${source}` : 'Music videos and songs from YouTube'}</p>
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
		{:else if videos.length}
			<div class="grid gap-x-5 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
				{#each videos as video (video.videoId)}
					<article class="group flex min-w-0 items-center gap-3 rounded-2xl p-2 transition-colors hover:bg-surfaceContainerLow">
						<button class="relative size-20 shrink-0 overflow-hidden rounded-xl bg-surfaceContainerHigh text-left" aria-label={`Play ${video.title}`} onclick={() => play(video)}>
							<img src={thumbnail(video)} alt="" loading="lazy" class="h-full w-full object-cover" />
							<span class="absolute inset-0 grid place-items-center bg-black/0 text-white opacity-0 transition group-hover:bg-black/35 group-hover:opacity-100"><Icon type="play" class="size-7" /></span>
							<span class="absolute bottom-1 right-1 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-white">{duration(video.lengthSeconds)}</span>
						</button>
						<div class="min-w-0 flex-1">
							<button class="block max-w-full text-left text-body-md font-medium leading-snug text-onSurface hover:underline" onclick={() => play(video)}>{video.title}</button>
							<p class="mt-1 truncate text-body-sm text-onSurfaceVariant">{video.author}</p>
							<p class="mt-1 text-label-sm text-onSurfaceVariant">{video.viewCountText || video.publishedText || 'YouTube'}</p>
						</div>
						<div class="flex shrink-0 items-center gap-1">
							<button
								class="grid size-9 place-items-center rounded-full text-onSurfaceVariant hover:bg-surfaceContainerHigh hover:text-onSurface"
								aria-label={isSaved(video) ? 'Remove from library' : 'Add to library'}
								title={isSaved(video) ? 'Saved in your library' : 'Add to library'}
								onclick={() => toggleSaved(video)}
							>
								<Icon type={isSaved(video) ? 'check' : 'libraryAdd'} class="size-5" />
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
				<p class="mt-1 text-body-sm text-onSurfaceVariant">Try another song or artist.</p>
			</div>
		{/if}
	</section>

	{#if saved.length}
		<section class="mt-10 border-t border-outlineVariant/40 pt-7" aria-labelledby="saved-heading">
			<div class="mb-3">
				<h2 id="saved-heading" class="text-title-lg font-semibold text-onSurface">Your library</h2>
				<p class="mt-1 text-body-sm text-onSurfaceVariant">Saved YouTube tracks, ready to play online.</p>
			</div>
			<div class="grid gap-x-5 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
				{#each saved as video (video.videoId)}
					<article class="flex min-w-0 items-center gap-3 rounded-2xl p-2">
						<button class="size-16 shrink-0 overflow-hidden rounded-xl bg-surfaceContainerHigh" onclick={() => play(video)} aria-label={`Play ${video.title}`}>
							<img src={thumbnail(video)} alt="" loading="lazy" class="h-full w-full object-cover" />
						</button>
						<div class="min-w-0 flex-1">
							<button class="block max-w-full truncate text-left text-body-md font-medium text-onSurface" onclick={() => play(video)}>{video.title}</button>
							<p class="truncate text-body-sm text-onSurfaceVariant">{video.author}</p>
						</div>
						<button class="grid size-9 place-items-center rounded-full text-onSurfaceVariant hover:bg-surfaceContainerHigh" onclick={() => toggleSaved(video)} aria-label="Remove from library"><Icon type="close" class="size-4" /></button>
					</article>
				{/each}
			</div>
		</section>
	{/if}

	<p class="mt-8 border-t border-outlineVariant/40 pt-4 text-body-sm text-onSurfaceVariant">
		YouTube tracks are saved to this device's library as online bookmarks. Playback uses the YouTube player and requires an internet connection.
	</p>
</main>
