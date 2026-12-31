<script lang="ts" module>
	import CommonDialog from '#lib/components/dialog/CommonDialog.svelte'
	import type { DialogOpenAccessor } from '#lib/components/dialog/Dialog.svelte'

	export interface ImportYouTubePlaylistDialogProps {
		open: DialogOpenAccessor<boolean>
	}
</script>

<script lang="ts">
	import Button from '#lib/components/Button.svelte'
	import TextField from '#lib/components/TextField.svelte'
	import { parseYouTubeMusicPlaylistId } from '#lib/discovery/playlist-import.ts'
	import {
		formatProgress,
		getImportMessage,
		isAbortError,
		playlistImports,
	} from '#lib/discovery/playlist-imports.svelte.ts'
	import { isDesktopApp } from '#lib/platform/desktop.ts'

	let { open }: ImportYouTubePlaylistDialogProps = $props()
	let playlistUrl = $state('')
	let sourceId = $state<string>()
	const busy = $derived(sourceId !== undefined)
	const progress = $derived(
		sourceId === undefined ? undefined : playlistImports.getProgress(sourceId),
	)
	let error = $state('')

	/** Native commands reject with plain strings. */
	const getReason = (cause: unknown): string => {
		if (typeof cause === 'string' && cause) {
			return cause
		}

		return cause instanceof Error ? cause.message : m.youtubeImportErrorGeneric()
	}

	const onSubmitHandler = async (event: SubmitEvent) => {
		if (busy) {
			return
		}

		const formData = new FormData(event.target as HTMLFormElement)
		const value = String(formData.get('playlistUrl') ?? '')
		error = ''

		try {
			sourceId = parseYouTubeMusicPlaylistId(value)
			const imported = await playlistImports.start(sourceId)
			snackbar({
				id: `youtube-playlist-import-${imported.playlistId}`,
				message: getImportMessage(imported),
				duration: 8000,
			})
			playlistUrl = ''
			open.close()
		} catch (cause) {
			// Closing the dialog keeps the import running, only cancelling ends it.
			if (!isAbortError(cause)) {
				error = getReason(cause)
			}
		} finally {
			sourceId = undefined
		}
	}
</script>

<CommonDialog
	{open}
	icon="playlist"
	title={m.youtubeImportTitle()}
	buttons={() => [
		{ title: busy ? m.dismiss() : m.libraryCancel() },
		{
			title: busy ? m.youtubeImportInProgress() : m.youtubeImportSubmit(),
			type: 'submit',
		},
	]}
	onsubmit={onSubmitHandler}
>
	<div class="flex flex-col gap-3">
		<TextField
			bind:value={playlistUrl}
			name="playlistUrl"
			placeholder={m.youtubeImportPlaceholder()}
			required
		/>
		<p class="text-body-sm text-onSurfaceVariant">
			{isDesktopApp() ? m.youtubeImportExplanation() : m.androidImportExplanation()}
		</p>
		{#if sourceId !== undefined && progress}
			{const id = sourceId}
			<div class="flex flex-col gap-2" role="status">
				<progress
					class="import-progress"
					max={progress.total ?? 1}
					value={progress.total === undefined ? undefined : progress.completed}
					aria-label={m.youtubeImportInProgress()}
				></progress>
				<div class="flex items-center justify-between gap-2 text-body-md">
					{formatProgress(progress)}
					<Button kind="flat" onclick={() => playlistImports.cancel(id)}>
						{m.youtubeImportCancel()}
					</Button>
				</div>
			</div>
		{/if}
		{#if error}
			<p role="alert" class="text-body-sm text-error">{error}</p>
		{/if}
	</div>
</CommonDialog>

<style lang="postcss">
	@reference '../../../../app.css';

	.import-progress {
		appearance: none;
		width: 100%;
		height: --spacing(1);
		border: none;
		border-radius: --spacing(1);
		overflow: hidden;
		background: var(--color-surfaceContainerHighest);
		accent-color: var(--color-primary);

		&::-webkit-progress-bar {
			background: transparent;
		}

		&::-webkit-progress-value {
			background: var(--color-primary);
			transition: width 0.2s;
		}

		&::-moz-progress-bar {
			background: var(--color-primary);
		}
	}
</style>
