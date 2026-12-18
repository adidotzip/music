<script lang="ts">
	import { onMount } from 'svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import PlayerBackground from '#lib/components/player/PlayerBackground.svelte'
	import { formatArtists } from '#lib/helpers/utils/text.ts'

	const player = usePlayer()
	const track = $derived(player.activeTrack)

	type LyricsResult = {
		track?: string | null
		artist?: string | null
		album?: string | null
		duration?: number | null
		plainLyrics?: string | null
		syncedLyrics?: string | null
		ttml?: string | null
		provider?: string | null
	}

	type LyricsElement = HTMLElement & {
		currentTime: number
		duration: number
		paused: boolean
		ttml?: string
		songTitle?: string
		songArtist?: string
		songAlbum?: string
		songDuration?: number
	}

	let lyricsElement = $state<LyricsElement | null>(null)
	let lyricsTtml = $state<string | null>(null)
	let plainLyrics = $state<string | null>(null)
	let status = $state<'loading' | 'ready' | 'empty' | 'error'>('loading')
	let componentReady = $state(false)

	function escapeXml(value: string): string {
		return value.replace(/[&<>"']/g, (character) => {
			switch (character) {
				case '&': return '&amp;'
				case '<': return '&lt;'
				case '>': return '&gt;'
				case '"': return '&quot;'
				default: return '&apos;'
			}
		})
	}

	function lrcToTtml(value: string, duration: number): string | null {
		const entries: Array<{ time: number; text: string }> = []

		for (const line of value.split(/\r?\n/)) {
			const timestamps = [...line.matchAll(/\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g)]
			const text = line.replace(/\[[^\]]+\]/g, '').trim()
			if (!text) continue

			for (const match of timestamps) {
				const fraction = Number((match[3] ?? '0').padEnd(3, '0').slice(0, 3))
				const time = (Number(match[1]) * 60 + Number(match[2])) * 1000 + fraction
				if (Number.isFinite(time)) entries.push({ time, text })
			}
		}

		entries.sort((a, b) => a.time - b.time)
		if (entries.length === 0) return null

		const paragraphs = entries.map((entry, index) => {
			const next = entries[index + 1]?.time
			const end = Math.max(entry.time + 250, next ?? (duration * 1000 || entry.time + 5000))
			return `<p begin="${(entry.time / 1000).toFixed(3)}s" end="${(end / 1000).toFixed(3)}s">${escapeXml(entry.text)}</p>`
		})

		return `<tt xmlns="http://www.w3.org/ns/ttml"><body><div>${paragraphs.join('')}</div></body></tt>`
	}

	onMount(() => {
		let active = true
		void import('@uimaxbai/am-lyrics/am-lyrics.js').then(() => {
			if (active) componentReady = true
		}).catch((error: unknown) => {
			console.error('The bundled lyrics renderer could not be loaded:', error)
			if (active) status = 'error'
		})

		return () => {
			active = false
		}
	})

	$effect(() => {
		const activeTrack = track
		if (!activeTrack) {
			status = 'empty'
			lyricsTtml = null
			plainLyrics = null
			return
		}

		const controller = new AbortController()
		status = 'loading'
		lyricsTtml = null
		plainLyrics = null

		void (async () => {
			const params = new URLSearchParams({
				track: activeTrack.name,
				artist: formatArtists(activeTrack.artists),
				duration: String(Math.round(activeTrack.duration)),
				prefer: 'word',
			})
			if (activeTrack.album && !activeTrack.album.startsWith('~')) {
				params.set('album', activeTrack.album)
			}

			const response = await fetch(`https://lyrics.adi.rest/api/lyrics?${params}`, {
				signal: controller.signal,
			})
			if (!response.ok) throw new Error(`Lyrics API returned HTTP ${response.status}`)

			const payload = (await response.json()) as {
				found?: boolean
				lyrics?: LyricsResult | null
				best?: LyricsResult | null
			}
			const result = payload.found === false ? null : payload.lyrics ?? payload.best
			if (!result) {
				status = 'empty'
				return
			}

			lyricsTtml = result.ttml || (result.syncedLyrics
				? lrcToTtml(result.syncedLyrics, activeTrack.duration)
				: null)
			plainLyrics = lyricsTtml ? null : result.plainLyrics ?? null
			status = lyricsTtml || plainLyrics ? 'ready' : 'empty'
		})().catch((error: unknown) => {
			if (controller.signal.aborted) return
			console.error('Lyrics API request failed:', error)
			status = 'error'
		})

		return () => controller.abort()
	})

	$effect(() => {
		const element = lyricsElement
		const activeTrack = track
		const currentTime = player.currentTime
		const playing = player.playing
		const ttml = lyricsTtml

		if (!element || !activeTrack) return

		element.songTitle = activeTrack.name
		element.songArtist = formatArtists(activeTrack.artists)
		element.songAlbum = activeTrack.album
		element.songDuration = activeTrack.duration * 1000
		element.duration = activeTrack.duration * 1000
		element.ttml = ttml ?? undefined
		element.currentTime = currentTime * 1000
		element.paused = !playing
	})

	$effect(() => {
		const element = lyricsElement
		if (!element) return

		const handleLineClick = (event: Event) => {
			const timestamp = (event as CustomEvent<{ timestamp?: number }>).detail?.timestamp
			if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) return
			player.seek(timestamp / 1000)
			if (!player.playing) player.play()
		}

		element.addEventListener('line-click', handleLineClick)
		return () => element.removeEventListener('line-click', handleLineClick)
	})
</script>

<section class="lyrics-panel relative isolate flex h-full min-h-0 w-full flex-col overflow-hidden rounded-3xl">
	<PlayerBackground class="z-0 opacity-100" />
	<div class="lyrics-scrim pointer-events-none absolute inset-0 z-0"></div>
	<div class="relative z-1 flex h-full min-h-0 flex-col">

		{#if status === 'loading' || (status === 'ready' && !componentReady)}
			<div class="grid min-h-0 flex-1 place-items-center text-body-md text-onSecondaryContainer">
				<span>{m.playerLyricsLoading()}</span>
			</div>
		{:else if status === 'error'}
			<div class="grid min-h-0 flex-1 place-items-center text-body-md text-onSecondaryContainer">
				<span>{m.errorUnexpected()}</span>
			</div>
		{:else if status === 'empty'}
			<div class="grid min-h-0 flex-1 place-items-center text-body-md text-onSecondaryContainer">
				<span>{m.libraryNoResults()}</span>
			</div>
		{:else if plainLyrics}
			<div class="min-h-0 flex-1 overflow-y-auto px-2 pb-4 text-headline-sm leading-relaxed whitespace-pre-line">
				{plainLyrics}
			</div>
		{:else if lyricsTtml}
			<am-lyrics
				bind:this={lyricsElement}
				class="block min-h-0 flex-1 overflow-hidden"
				highlight-color="var(--color-primary)"
				font-family="Allo, sans-serif"
				autoscroll
				interpolate
			></am-lyrics>
		{/if}
	</div>
</section>

<style lang="postcss">
	@reference '../../../app.css';

	 .lyrics-panel {
		background: color-mix(in srgb, var(--color-secondaryContainer) 34%, transparent);
	}

	.lyrics-scrim {
		background: linear-gradient(
			90deg,
			color-mix(in srgb, var(--color-surface) 14%, transparent),
			color-mix(in srgb, var(--color-surface) 38%, transparent)
		);
		backdrop-filter: blur(1px);
	}

	am-lyrics {
		display: block;
		width: 100%;
		height: 100%;
		min-height: 0;
		color: var(--color-onSurface);
		font-family: 'Allo', var(--font-sans);
		--am-lyrics-highlight-color: var(--color-onSurface);
		--highlight-color: var(--color-onSurface);
		--am-lyrics-highlight-surface: transparent;
		--am-lyrics-highlight-radius: 0px;
		--am-lyrics-inline-padding: 0px;
		--lyplus-font-size-base: clamp(30px, 2.35vw, 48px);
		--am-lyrics-wide-font-size: clamp(30px, 2.35vw, 48px);
		--am-lyrics-line-height: 1.35;
		--am-lyrics-line-spacing: clamp(18px, 1.6vw, 32px);
		--am-lyrics-wide-line-spacing: clamp(18px, 1.6vw, 32px);
		--am-lyrics-wide-selected-position: 20%;
		--lyrics-scroll-padding-top: 20%;
	}

	@media (max-width: 900px) {
		am-lyrics {
			--lyplus-font-size-base: clamp(24px, 4vw, 32px);
			--am-lyrics-compact-font-size: clamp(24px, 4vw, 32px);
			--am-lyrics-compact-line-spacing: 20px;
		}
	}
</style>
