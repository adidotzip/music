<script lang="ts">
	import { resolve } from '$app/paths'
	import MediaCard from '#lib/components/discovery/MediaCard.svelte'
	import MediaShelf from '#lib/components/discovery/MediaShelf.svelte'
	import { getMixCover } from '#lib/components/discovery/mix-cover.ts'
	import { getQueueMenuItems } from '#lib/components/discovery/song-menu-items.ts'
	import { SongsController } from '#lib/components/discovery/songs-controller.svelte.ts'
	import type { HomeMix } from '#lib/discovery/recommendations/home.ts'
	import { discoveryHome } from '#lib/discovery/recommendations/home-state.svelte.ts'
	import { appear } from '#lib/helpers/animations.ts'

	/** Mixes need something to go by, without it no space is kept for them. */
	const { isExpected }: { isExpected: boolean } = $props()

	const menu = useMenu()
	const mixes = $derived(discoveryHome.home?.mixes)
	const store = new SongsController(usePlayer())

	const showMenu = (event: MouseEvent, { number, songs }: HomeMix) => {
		event.preventDefault()
		const title = m.discoveryMix({ number })
		const items = [
			{
				label: m.play(),
				action: () => void store.playList(songs, 0, { type: 'playlist', name: title }),
			},
			...getQueueMenuItems(songs, title, store),
		]
		menu.showFromEvent(event, items, {
			anchor: false,
			position: { top: event.y, left: event.x },
		})
	}

	$effect(() => {
		if (store.error) {
			snackbar({ id: 'mix-error', message: store.error })
		}
	})
</script>

{#if mixes && mixes.length > 0}
	<div in:appear={{ duration: 300 }}>
		<MediaShelf
			isDeferred
			title={m.discoveryMixes()}
			items={mixes}
			key={({ number }) => String(number)}
		>
			{#snippet item(mix)}
				<MediaCard
					title={m.discoveryMix({ number: mix.number })}
					subtitle={mix.artists.join(', ')}
					image={getMixCover(mix)}
					fallbackIcon="playlistMusic"
					href={resolve('/(app)/discovery/mix/[number]', { number: String(mix.number) })}
					oncontextmenu={(event) => showMenu(event, mix)}
				/>
			{/snippet}
		</MediaShelf>
	</div>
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
