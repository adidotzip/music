<script lang="ts">
	import { getAnimatedArtwork } from '#lib/helpers/animated-artwork.ts'
	import Artwork from './Artwork.svelte'
	import type { IconType } from './icon/Icon.svelte'

	interface Props {
		artist?: string
		album?: string
		title?: string
		src?: string
		alt?: string
		fallbackIcon?: IconType | false
		class?: ClassValue
		children?: Snippet
	}

	interface HlsInstance {
		loadSource: (source: string) => void
		attachMedia: (media: HTMLVideoElement) => void
		on: (event: string, callback: () => void) => void
		destroy: () => void
	}

	interface HlsConstructor {
		new (config?: unknown): HlsInstance
		isSupported: () => boolean
		Events: { MANIFEST_PARSED: string }
	}

	interface WindowWithHls extends Window {
		Hls?: HlsConstructor
	}

	const {
		artist,
		album,
		title,
		src,
		alt,
		fallbackIcon,
		class: className,
		children,
	}: Props = $props()
	let videoElement: HTMLVideoElement
	let animatedArtwork = $state(false)
	let hlsInstance: HlsInstance | undefined
	let hlsLoader: Promise<HlsConstructor | undefined> | undefined

	const loadHls = (): Promise<HlsConstructor | undefined> => {
		const target = window as WindowWithHls
		if (target.Hls) {
			return Promise.resolve(target.Hls)
		}

		hlsLoader ??= new Promise((resolve) => {
			const script = document.createElement('script')
			script.src = 'https://cdn.jsdelivr.net/npm/hls.js@1.6.15/dist/hls.min.js'
			script.async = true
			script.onload = () => resolve(target.Hls)
			script.onerror = () => resolve(¶»§q«^