<script lang="ts">
	import Button from '#lib/components/Button.svelte'
	import Icon, { type IconType } from '#lib/components/icon/Icon.svelte'
	import MenuButton from '#lib/components/MenuButton.svelte'
	import type { MenuItem } from '#lib/components/menu/types.ts'
	import SplitButton from '#lib/components/SplitButton.svelte'
	import type { DiscoverySong } from '#lib/discovery/song.ts'
	import { formatDuration } from '#lib/helpers/utils/format-duration.ts'
	import type { QueueOrigin } from '#lib/stores/player/queue.svelte.ts'
	import SongArtwork from './SongArtwork.svelte'
	import SongList from './SongList.svelte'
	import { getQueueMenuItems } from './song-menu-items.ts'
	import type { SongsController } from './songs-controller.svelte.ts'

	interface Props {
		kind: string
		title: string
		image: string
		/** Line below the title, e.g. the artists of an album. */
		subtitle?: Snippet
		description?: string
		/** Number of songs when it differs from the listed ones. */
		songCount?: number
		songs: readonly DiscoverySong[]
		detail?: 'album' | 'none'
		store: SongsController
		origin: QueueOrigin
		/** Primary way of keeping the collection. */
		save: { label: string; icon: IconType; disabled?: boolean; action: () => void }
		menuItems?: () => MenuItem[]
	}

	const {
		kind,
		title,
		image,
		subtitle,
		description,
		songCount,
		songs,
		detail,
		store,
		origin,
		save,
		menuItems,
	}: Props = $props()

	const duration = $derived(songs.reduce((total, song) => total + song.duration, 0) / 1000)
	const isPartial = $derived(songCount !== undefined && songCount > songs.length)
	const play = (start: number | 'shuffle') => void store.playList(songs, start, origin)
</script>

<header class="@container">
	<div class="flex flex-col items-center gap-6 @xl:flex-row @xl:items-end">
		<div class="size-48 shrink-0 overflow-hidden rounded-3xl bg-surfaceContainerHigh @3xl:size-56">
			<SongArtwork src={image} iconClass="size-16" />
		</div>
		<div
			class="flex min-w-0 grow flex-col items-center gap-1 text-center @xl:items-start @xl:text-left"
		>
			<p class="text-label-lg text-onSurfaceVariant">{kind}</p>
			<h1
				class="line-clamp-3 max-w-full text-headline-md font-semibold break-words text-onSurface @3xl:text-headline-lg"
			>
				{title}
			</h1>
			{#if subtitle}
				<div class="text-body-lg text-onSurfaceVariant">{@render subtitle()}</div>
			{/if}
			<p class="text-body-md text-onSurfaceVariant">
				{m.libraryTracksCount({ count: songCount ?? songs.length })}
				{#if duration > 0 && !isPartial}
					· {formatDuration(duration)}
				{/if}
			</p>
			{#if description}
				<p
					class="mt-1 line-clamp-3 max-w-180 text-body-md whitespace-pre-line text-onSurfaceVariant"
				>
					{description}
				</p>
			{/if}

			<div class="mt-4 flex flex-wrap items-center justify-center gap-2">
				<SplitButton
					label={m.play()}
					icon="play"
					disabled={songs.length === 0}
					onclick={() => play(0)}
					menuItems={getQueueMenuItems(songs, title, store)}
				/>
				<Button kind="toned" disabled={songs.length === 0} onclick={() => play('shuffle')}>
					<Icon type="shuffle" />
					{m.shuffle()}
				</Button>
				<Button
					kind="outlined"
					disabled={save.disabled || songs.length === 0}
					onclick={save.action}
				>
					<Icon type={save.icon} />
					{save.label}
				</Button>
				{#if menuItems}
					<MenuButton tooltip={m.more()} {menuItems} />
				{/if}
			</div>
		</div>
	</div>
</header>

{#if store.error}
	<p
		class="rounded-2xl bg-errorContainer px-4 py-3 text-body-md text-onErrorContainer"
		role="status"
	>
		{store.error}
	</p>
{/if}

<SongList {songs} {store} {detail} onplay={play} />
