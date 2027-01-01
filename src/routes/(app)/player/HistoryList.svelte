<script lang="ts">
	import { TRACK_ROW_HEIGHT } from '#lib/components/tracks/row-height.ts'
	import TracksListContainer, {
		type TrackListSource,
	} from '#lib/components/tracks/TracksListContainer.svelte'
	import type { PlayHistoryEntry } from '#lib/db/entities.ts'
	import { dbRemoveFromPlayHistory } from '#lib/library/play-history-actions.ts'
	import EmptyListMessage from './EmptyListMessage.svelte'
	import StreamedHistoryRow from './StreamedHistoryRow.svelte'

	interface Props {
		/** Newest first. */
		items: readonly PlayHistoryEntry[]
	}

	const { items }: Props = $props()
	const player = usePlayer()

	const rows = $derived(items.filter((item) => item.trackId > 0 || item.snapshot !== undefined))

	/** Streamed songs are no library tracks, they are custom rows that look the same. */
	const source: TrackListSource = {
		get count() {
			return rows.length
		},
		trackAt: (index) => {
			const trackId = rows[index]?.trackId ?? 0

			return trackId > 0 ? { trackId, entryId: trackId } : undefined
		},
		isRowActive: ({ trackId }) => player.activeTrack?.id === trackId,
		onItemClick: ({ track }) => player.playTrackId(track.id),
		size: TRACK_ROW_HEIGHT,
		keyAt: (index) => {
			const row = rows[index]
			invariant(row, 'history row index out of range')

			return row.trackId > 0 ? row.trackId : `stream:${row.id}`
		},
	}
</script>

{#snippet streamedRow(index: number)}
	{const entry = $derived(rows[index])}
	{#if entry?.snapshot}
		<StreamedHistoryRow {entry} snapshot={entry.snapshot} />
	{/if}
{/snippet}

{#if rows.length === 0}
	<EmptyListMessage title={m.playerHistoryEmpty()} />
{:else}
	<TracksListContainer
		{source}
		customRow={streamedRow}
		showFavoriteButton={false}
		isUniform
		menuItems={(item) => [
			{
				label: m.playerRemoveFromHistory(),
				action: () => void dbRemoveFromPlayHistory(item.id),
			},
		]}
	/>
{/if}
