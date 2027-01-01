<script lang="ts">
	import { ripple } from '#lib/attachments/ripple.ts'
	import { getLibraryItemIds } from '#lib/library/get/ids.ts'
	import type { RecentPlay } from '#lib/library/play-history-actions.ts'
	import SpeedDialTile from './SpeedDialTile.svelte'

	interface Props {
		plays: readonly RecentPlay[]
		trackIds: readonly number[]
		/** Shuffling the library needs songs in it. */
		canShuffle: boolean
	}

	const { plays, trackIds, canShuffle }: Props = $props()

	/** Three rows of three, including the shuffle tile. */
	const PHONE_ITEMS = 8

	const player = usePlayer()
	const headingId = $props.id()

	const shuffleLibrary = async () => {
		try {
			const ids = await getLibraryItemIds('tracks', { sort: 'name' })
			player.playFrom('shuffle', ids, { type: 'tracks', name: m.tracks() })
		} catch (error) {
			snackbar.unexpectedError(error)
		}
	}
</script>

<section data-part="speed-dial" class="flex flex-col gap-3" aria-labelledby={headingId}>
	<h2 id={headingId} class="text-title-lg font-semibold text-onSurface">{m.homeSpeedDial()}</h2>

	<div role="list" class="grid grid-cols-3 gap-2 sm:gap-3 md:grid-cols-6">
		{#each plays as play, index (play.entry.id)}
			<div role="listitem" class={['min-w-0', index >= PHONE_ITEMS && 'max-md:hidden']}>
				<SpeedDialTile {play} {trackIds} />
			</div>
		{/each}

		{#if canShuffle}
			<div role="listitem" class="min-w-0">
				<button
					type="button"
					class="interactable aspect-square w-full rounded-xl bg-secondaryContainer text-onSecondaryContainer"
					aria-label={m.homeShuffleLibrary()}
					title={m.homeShuffleLibrary()}
					{@attach ripple()}
					onclick={shuffleLibrary}
				>
					<span class="die" aria-hidden="true">
						{#each ['a', 'b', 'c', 'd', 'e'] as pip (pip)}
							<span style:grid-area={pip}></span>
						{/each}
					</span>
				</button>
			</div>
		{/if}
	</div>
</section>

<style lang="postcss">
	@reference '../../../app.css';

	.die {
		display: grid;
		grid-template: 'a . b' 1fr '. c .' 1fr 'd . e' 1fr / 1fr 1fr 1fr;
		gap: 8%;
		width: 52%;
		aspect-ratio: 1;
		margin: auto;

		& > span {
			border-radius: 50%;
			background-color: currentColor;
		}
	}
</style>
