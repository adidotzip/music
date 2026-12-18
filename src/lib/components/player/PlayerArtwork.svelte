<script lang="ts">
	import Artwork from '../Artwork.svelte'
	import type { IconType } from '../icon/Icon.svelte'

	interface Props {
		fallbackIcon?: IconType | null
		class?: ClassValue
		children?: Snippet
	}

	interface HlsInstance {
		loadSource(source: string): void
		attachMedia(media: HTMLMediaElement): void
		destroy(): void
	}

	interface HlsConstructor {
		new (): HlsInstance
		isSupported(): boolean
	}

	interface WindowWithHls extends Window {
		Hls?: HlsConstructor
	}

	interface ArtworkResponse {
		url?: string | null
		url_tall?: string | null
	}

	const { fallbackIcon, ...props }: Props = $props()
	const player = usePlayer()

	let videoElement: HTMLVideoElement
	let animatedArtwork = $state(false)
	let hlsInstance: HlsInstance | undefined

	let hlsLoader: Promise<HlsConstructor | undefined> | undefined

	const loadHls = (): Promise<HlsConstructor | undefined> => {
		const target = window as WindowWithHls
		if (target.Hls) return Promise.resolve(target.Hls)

		hlsLoader ??= new Promise((resolve) => {
			const script = document.createElement('script')
			script.src = 'https://cdn.jsdelivr.net/npm/hls.js@1.6.15/dist/hls.min.js'
			script.async = true
			script.onload = () => resolve(target.Hls)
			script.onerror = () => resolve(undefined)
			document.head.append(script)
		})

		return hlsLoader
	}

	$effect(() => {
		const track = player.activeTrack
		const artist = track?.artists.filter((value) => value && !value.includes('unknown')).join(', ')
		const album = track?.album

		animatedArtwork = false
		hlsInstance?.destroy()
		hlsInstance = undefined

		if (!track || !artist || !album || album.includes('unknown')) return

		let cancelled = false
		void (async () => {
			try {
				const params = new URLSearchParams({ artist, album, title: track.name })
				const response = await fetch(`https://artwork.m8tec.top/api/v1/artwork/search?${params}`)
				if (!response.ok) return

				const data = (await response.json()) as ArtworkResponse
				if (cancelled || !data.url || !videoElement) return

				const Hls = await loadHls()
				if (cancelled || !Hls || !Hls.isSupported()) return

				const instance = new Hls()
				instance.loadSource(data.url)
				instance.attachMedia(videoElement)
				hlsInstance = instance
				animatedArtwork = true
				void videoElement.play().catch(() => {
					animatedArtwork = false
				})
			} catch {
				animatedArtwork = false
			}
		})()

		return () => {
			cancelled = true
			hlsInstance?.destroy()
			hlsInstance = undefined
			animatedArtwork = false
		}
	})
</script>

<div class={['relative overflow-hidden', props.class]}>
	<Artwork
		src={player.artworkSrc}
		fallbackIcon={fallbackIcon ?? (player.activeTrack ? undefined : false)}
		alt={player.activeTrack?.name}
		fallbackIcon={player.activeTrack ? undefined : false}
		noFallbackBg
		class="size-full"
	>
		<video
			bind:this={videoElement}
			class={['absolute inset-0 size-full object-cover transition-opacity duration-300', animatedArtwork ? 'opacity-100' : 'opacity-0']}
			muted
			loop
			playsinline
			aria-hidden="true"
		/>
		{#if props.children}
			{@render props.children()}
		{/if}
	</Artwork>
</div>
