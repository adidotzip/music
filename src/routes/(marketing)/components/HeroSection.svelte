<script lang="ts">
	import { resolve as resolveTyped } from '$app/paths'

	const resolve = resolveTyped as unknown as (...args: unknown[]) => string

	import Button from '#lib/components/Button.svelte'
	import heroImg from '../assets/hero.avif?as=metadata'
</script>

<section
	class="mktg-content-width @container relative mx-auto grid w-full items-center justify-items-center gap-10 overflow-hidden px-6 pt-20 pb-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-14 lg:py-24"
>
	<div class="relative min-w-0 text-center lg:text-left">
		<h1 class="hero-title mb-6 font-bold text-onSurface">
			Your local music player,
			<span class="inline-block text-primary">in the browser.</span>
		</h1>
		<p
			class="mx-auto mb-7 max-w-2xl text-title-md leading-relaxed text-onSurfaceVariant sm:text-title-lg lg:mx-0 lg:max-w-xl"
		>
			Playlists, queue, equalizer, and playback speed â€” no uploads or account needed.
		</p>
		<div class="hero-actions mx-auto flex w-full max-w-120 flex-col gap-4 sm:flex-row lg:mx-0">
			<Button as="a" href={resolve('/library/tracks')} kind="filled" class="min-w-0 flex-1">
				Open Player
			</Button>
			<Button as="a" href="#how-it-works" kind="outlined" class="min-w-0 flex-1"
				>How it works</Button
			>
		</div>
		<div class="mt-4 text-body-md text-onSurfaceVariant">Free â€¢ Works offline â€¢ Open source</div>
	</div>

	<div class="relative grid min-w-0 gap-4 py-5">
		<div class="hero-image-shell">
			<img
				class="hero-image block aspect-7/5 h-auto w-fu¶»§q«^