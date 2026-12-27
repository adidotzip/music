<script lang="ts">
	const NEWLINE_PATTERN = /\r?\n/
	const LRC_LINE_PATTERN = /^\s*\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]\s*(.*)$/gm

	import { onMount } from 'svelte'
	import { getInnerTubeLyrics, isDesktopApp } from '#lib/discovery/innertube.ts'
	import { formatArtists } from '#lib/helpers/utils/text.ts'
	import Loading from '../Loading.svelte'

	const player = usePlayer()
	const track = $derived(player.activeTrack)

	type LyricsElement = HTMLElement & {
		currentTime: number
		duration: number
		paused: boolean
		songTitle: string
		songArtist: string
		songAlbum?: string
		songDurationMs?: number
		ttml: string
	}

	interface LyricsResponse {
		found?: boolean
		lyrics?: {
			track?: string
			artist?: string
			plainLyrics?: string | null
			syncedLyrics?: string | null
			ttml?: string | null
			provider?: string
			syncLevel?: string
		} | null
		sources?: string[]
		providerStatuses?: Array<{ provider: string; status?: string; ok?: boolean }>
	}

	let lyricsElement = $state<LyricsElement | null>(null)
	let componentReady = $state(false)
	let lyricsData = $state<LyricsResponse | null>(null)
	let loading = $state(false)
	let error = $state(false)

	onMount(() => {
		let active = true
		void import('@uimaxbai/am-lyrics/am-lyrics.js')
			.then(() => {
				if (active) {
					componentReady = true
				}
			})
			.catch((cause: unknown) => {
				console.error('The bundled lyrics renderer could not be loaded:', cause)
				error = true
			})
		return () => {
			active = false¶»§q«^