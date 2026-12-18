<script lang="ts">
	import { onMount } from 'svelte'

	const player = usePlayer()
	const { class: className }: { class?: ClassValue } = $props()

	type KawarpRenderer = {
		loadImage: (source: string) => Promise<void>
		start: () => void
		dispose: () => void
	}

	let canvas: HTMLCanvasElement
	let renderer = $state<KawarpRenderer | null>(null)
	let lastSource = ''

	onMount(() => {
		let disposed = false
		let instance: KawarpRenderer | undefined

		void (async () => {
			const { Kawarp } = (await import(
				/* @vite-ignore */ 'https://cdn.jsdelivr.net/npm/@kawarp/core@1.3.0/+esm'
			)) as {
				Kawarp: new (
					canvas: HTMLCanvasElement,
					options: Record<string, number>,
				) => KawarpRenderer
			}

			if (disposed) return

			instance = new Kawarp(canvas, {
				warpIntensity: 0.58,
				blurPasses: 10,
				animationSpeed: 0.7,
				saturation: 1.2,
				tintIntensity: 0.22,
				scale: 1.15,
			})
			renderer = instance
			instance.start()
		})().catch((error: unknown) => {
			console.warn('Kawarp background could not be initialized:', error)
		})

		return () => {
			disposed = true
			instance?.dispose()
			renderer = null
		}
	})

	$effect(() => {
		const source = player.artworkSrc
		const current = renderer

		if (!current || !source || source === lastSource) return

		lastSource = source
		void current.loadImage(source).catch((error: unknown) => {
			console.warn('Kawarp artwork could not be loaded:', error)
		})
	})
</script>

<div class={['pointer-events-none absolute inset-0 overflow-hidden', className]} aria-hidden="true">
	<canvas bind:this={canvas} class="size-full opacity-55"></canvas>
	<div class="absolute inset-0 bg-secondaryContainerVariant/70"></div>
</div>
