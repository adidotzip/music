<script lang="ts">
	import { online } from 'svelte/reactivity/window'
	import Button from '#lib/components/Button.svelte'
	import { importPlaylistWithFeedback } from '#lib/components/discovery/save-collection.ts'
	import Icon from '#lib/components/icon/Icon.svelte'
	import type { PlaylistSource } from '#lib/db/entities.ts'
	import { createQuery } from '#lib/db/query/query.ts'
	import { playlistDownloads } from '#lib/discovery/playlist-downloads.svelte.ts'
	import { getPlaylistDownloadState } from '#lib/discovery/playlist-import.ts'
	import { formatProgress, playlistImports } from '#lib/discovery/playlist-imports.svelte.ts'
	import { hasOnlineCatalog } from '#lib/platform/desktop.ts'

	interface Props {
		playlistId: number
		source?: PlaylistSource
	}

	const { playlistId, source }: Props = $props()

	const canDownload = hasOnlineCatalog()
	const isOffline = $derived(online.current === false)

	const downloadState = createQuery({
		key: () => [playlistId],
		fetcher: ([id]) => getPlaylistDownloadState(id),
		onDatabaseChange: (changes, { refetch }) => {
			const isAffected = changes.some(
				(change) =>
					change.storeName === 'tracks' ||
					(change.storeName === 'playlistEntries' && change.value.playlistId === playlistId),
			)
			if (isAffected) {
				void refetch()
			}
		},
	})
	const total = $derived(downloadState.value?.total ?? 0)
	const downloaded = $derived(downloadState.value?.downloaded ?? 0)
	const download = $derived(playlistDownloads.get(playlistId))
	const importProgress = $derived(source && playlistImports.getProgress(source.id))
</script>

{#if total > 0 || source}
	<div
		class="flex flex-col gap-3 rounded-3xl bg-surfaceContainerHigh px-5 py-4 @xl:flex-row @xl:items-center"
	>
		<div class="flex min-w-0 grow flex-col gap-2">
			<div class="text-body-md text-onSurface" role="status">
				{#if download}
					{download.isCancelling
						? m.youtubePlaylistDownloadCancelling()
						: m.youtubePlaylistDownloading({
								completed: download.completed,
								total: download.total || total,
							})}
				{:else}
					{m.playlistDownloadState({ downloaded, total })}
				{/if}
			</div>
			{#if download || downloaded > 0}
				{const completed = $derived(download ? download.completed : downloaded)}
				<div class="h-1 overflow-hidden rounded-full bg-surfaceContainerHighest" aria-hidden="true">
					<div
						class="h-full origin-left bg-primary transition-transform"
						style:transform={`scaleX(${total > 0 ? completed / total : 0})`}
					></div>
				</div>
			{/if}
			{#if source?.isComplete === false}
				<p class="text-body-sm text-onSurfaceVariant">{m.youtubeImportIncomplete()}</p>
			{/if}
			{#if source?.unavailableCount}
				<p class="text-body-sm text-onSurfaceVariant">
					{m.youtubeImportUnavailable({ count: source.unavailableCount })}
				</p>
			{/if}
		</div>

		<div class="flex shrink-0 flex-wrap items-center gap-2">
			{#if source}
				{#if importProgress}
					<Button kind="flat" onclick={() => playlistImports.cancel(source.id)}>
						{m.libraryCancel()}
						· {formatProgress(importProgress)}
					</Button>
				{:else}
					<Button
						kind={source.isComplete === false ? 'filled' : 'flat'}
						tooltip={m.playlistUpdateExplanation()}
						disabled={isOffline}
						onclick={() => void importPlaylistWithFeedback(source.id)}
					>
						<Icon type="cached" />
						{source.isComplete === false ? m.playlistResumeImport() : m.playlistUpdate()}
					</Button>
				{/if}
			{/if}
			{#if download}
				<Button
					kind="outlined"
					disabled={download.isCancelling}
					onclick={() => playlistDownloads.cancel(playlistId)}
				>
					<Icon type="close" />
					{m.youtubePlaylistDownloadCancel()}
				</Button>
			{:else if canDownload && downloaded < total}
				<Button
					kind="toned"
					disabled={isOffline}
					onclick={() => void playlistDownloads.start(playlistId)}
				>
					<Icon type="download" />
					{m.youtubePlaylistDownload()}
				</Button>
			{/if}
		</div>
	</div>
{/if}
