<script lang="ts">
	import type { DiscoverySong } from '#lib/discovery/song.ts'
	import SongRow from './SongRow.svelte'
	import type { SongsController } from './songs-controller.svelte.ts'

	interface Props {
		songs: readonly DiscoverySong[]
		store: SongsController
		detail?: 'album' | 'none'
		firstPosition?: number
		isNumbered?: boolean
		/** Plays the song at this index in the context of the list. */
		onplay?: (index: number) => void
	}

	const { songs, store, detail, firstPosition = 1, isNumbered, onplay }: Props = $props()
</script>

<div class="@container flex flex-col gap-1" role="list">
	{#each songs as song, index (song.videoId)}
		<SongRow
			{song}
			{store}
			{detail}
			{isNumbered}
			position={firstPosition + index}
			onplay={onplay && (() => onplay(index))}
		/>
	{/each}
</div>
