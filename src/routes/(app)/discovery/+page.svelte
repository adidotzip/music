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

	const thumbnail = (video: Video) =>
		video.videoThumbnails?.find((item) => item.quality === 'maxres')?.url ||
		video.videoThumbnails?.find((item) => item.quality === 'high')?.url ||
		`https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`

	const duration = (seconds = 0) => {
		if (!seconds) return '—'
		const minutes = Math.floor(seconds / 60)
		const remainder = String(seconds % 60).padStart(2, '0')
		return `${minutes}:${remainder}`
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
					? data.filter((item) => item.type === 'video' && Boolean(item.videoId && item.title))
					: []
				if (tracks.length) {
					source = new URL(instance).hostname
					return tracks.slice(0, 24)
				}
			} catch (cause) {
				lastError = cause
			}
		}
		throw lastError instanceof Error ? lastError : new Error('YouTube search is unavailable right now.')
	}

	const search = async (term: string) => {
		const clean = term.trim()
		if (!clean) return
		const current = ++requestId
		query = clean
		expanded = false
		loading = true
		error = ''
		videos = []
		try {
			const found = await fetchFromYoutube(clean)
			if (current !== requestId) return
			videos = found
			if (!found.length) error = 'No songs found. Try another search.'
		} catch (cause) {
			if (current !== requestId) return
			error = cause instanceof Error ? cause.message : 'Could not search YouTube.'
		} finally {
			if (current === requestId) loading = false
		}
	}

	const loadTrending = async () => {
		loadingTrending = true
		try {
			const found = await fetchFromYoutube('official music video')
			videos = found
		} catch (cause) {
			error = cause instanceof Error ? cause.message : 'Could not load music.'
		} finally {
			loadingTrending = false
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
					<p class="truncate text-title-medium font-semibold text-onSurface">{activeVideo.title}</p>
					<p class="mt-1 truncate text-body-sm text-onSurfaceVariant">{activeVideo.author}</p>
				</div>
				<div class="flex items-center gap-2">
					<Button kind="outlined" onclick={() => toggleSaved(activeVideo!)}>
						<Icon type={isSaved(activeVideo) ? 'check' : 'favoriteOutline'} class="size-4" />
						{isSaved(activeVideo) ? 'Saved' : 'Save'}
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
				<h2 id="music-heading" class="text-title-lg font-semibold text-onSurface">{query ? `Results for “${query}”` : 'Music to get into'}</h2>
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
						<button class="grid size-9 shrink-0 place-items-center rounded-full text-onSurfaceVariant hover:bg-surfaceContainerHigh hover:text-onSurface" aria-label={isSaved(video) ? 'Remove saved song' : 'Save song'} onclick={() => toggleSaved(video)}>
							<Icon type={isSaved(video) ? 'favorite' : 'favoriteOutline'} class="size-5" />
						</button>
					</article>
				{/each}
			</div>
		{:else if error}
			<div class="rounded-2xl bg-surfaceContainerLow px-5 py-6">
				<p class="text-body-md text-onSurface">{error}</p>
				<p class="mt-1 text-body-sm text-onSurfaceVariant">Public YouTube search mirrors can occasionally be unavailable. Try again in a moment.</p>
			</div>
		{/if}
	</section>

	{#if saved.length}
		<section class="mt-10 border-t border-outlineVariant/40 pt-7" aria-labelledby="saved-heading">
			<div class="mb-3">
				<h2 id="saved-heading" class="text-title-large font-semibold text-onSurface">Saved for later</h2>
				<p class="mt-1 text-body-sm text-onSurfaceVariant">Your saved picks on this device.</p>
			</div>
			<div class="grid gap-x-5 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
				{#each saved as video (video.videoId)}
					<article class="flex min-w-0 items-center gap-3 rounded-2xl p-2">
						<button class="size-16 shrink-0 overflow-hidden rounded-xl bg-surfaceContainerHigh" onclick={() => play(video)} aria-label={`Play ${video.title}`}>
							<img src={thumbnail(video)} alt="" loading="lazy" class="h-full w-full object-cover" />
						</button>
						<div class="min-w-0 flex-1">
							<p class="truncate text-body-md font-medium text-onSurface">{video.title}</p>
							<p class="truncate text-body-sm text-onSurfaceVariant">{video.author}</p>
						</div>
						<button class="grid size-9 place-items-center rounded-full text-onSurfaceVariant hover:bg-surfaceContainerHigh" onclick={() => toggleSaved(video)} aria-label="Remove saved song"><Icon type="close" class="size-4" /></button>
					</article>
				{/each}
			</div>
		</section>
	{/if}

	<p class="mt-8 border-t border-outlineVariant/40 pt-4 text-body-sm text-onSurfaceVariant">
		YouTube songs play through the official YouTube player. Saved picks are bookmarks on this device, not offline audio downloads.
	</p>
</main>
