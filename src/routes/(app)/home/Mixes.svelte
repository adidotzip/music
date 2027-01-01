<script lang="ts">
	import { resolve } from '$app/paths'
	import MediaCard from '#lib/components/discovery/MediaCard.svelte'
	import MediaShelf from '#lib/components/discovery/MediaShelf.svelte'
	import { getMixCover } from '#lib/components/discovery/mix-cover.ts'
	import { discoveryHome } from '#lib/discovery/recommendations/home-state.svelte.ts'

	/** Mixes need something to go by, without it no space is kept for them. */
	const { isExpected }: { isExpected: boolean } = $props()

	const mixes = $derived(discoveryHome.home?.mixes)
</script>

{#if mixes && mixes.length > 0}
	<MediaShelf title={m.discoveryMixes()} items={mixes} key={({ number }) => String(number)}>
		{#snippet item(mix)}
			<MediaCard
				title={m.discoveryMix({ number: mix.number })}
				subtitle={mix.artists.join(', ')}
				image={getMixCover(mix)}
				fallbackIcon="playlistMusic"
				href={resolve('/(app)/discovery/mix/[number]', { number: String(mix.number) })}
			/>
		{/snippet}
	</MediaShelf>
{:else if !mixes && discoveryHome.loading && isExpected}
	<!-- As tall as the shelf, so that the sections below stay where they are. -->
	<div class="flex flex-col gap-2" aria-hidden="true">
		<div class="flex h-11 items-center">
			<div class="h-5 w-36 animate-pulse rounded-md bg-surfaceContainerHigh"></div>
		</div>
		<div class="flex h-48 gap-2 overflow-hidden">
			{#each [1, 2, 3] as item (item)}
				<div class="size-48 shrink-0 animate-pulse rounded-4xl bg-surfaceContainerHigh"></div>
			{/each}
		</div>
	</div>
{/if}
