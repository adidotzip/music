<script lang="ts">
	import { online } from 'svelte/reactivity/window'
	import { formatDuration } from '#lib/helpers/utils/format-duration.ts'
	import { getItemLanguage } from '#lib/helpers/utils/text.ts'
	import { getRowCoverUrl } from '#lib/helpers/utils/youtube-image.ts'
	import {
		createManagedArtwork,
		getTrackManagedArtworkSource,
	} from '#lib/library/artwork/managed-artwork.svelte.ts'
	import { getSavedYouTubeVideoId, hasStoredAudio } from '#lib/library/discovery-tracks.ts'
	import { formatArtists, formatNameOrUnknown } from '#lib/library/format.ts'
	import { createTrackQuery, type TrackData } from '#lib/library/get/value-queries.ts'
	import { hasHover } from '#lib/platform/ua.ts'
	import Artwork from '../Artwork.svelte'
	import PlayPauseIcon from '../animated-icons/PlayPauseIcon.svelte'
	import FavoriteButton from '../FavoriteButton.svelte'
	import IconButton from '../IconButton.svelte'
	import Icon from '../icon/Icon.svelte'
	import ListItem from '../ListItem.svelte'
	import MenuButton from '../MenuButton.svelte'
	import type { MenuItem } from '../menu/types.ts'
	import PlayingOverlay from '../PlayingOverlay.svelte'

	interface Props {
		trackId: number
		style?: string
		rowIndex: number
		active: boolean
		activePlaying: boolean
		class?: ClassValue
		selectionEnabled: boolean
		selectionHover: boolean
		selected: boolean
		showReorderButton?: boolean
		showFavoriteButton?: boolean
		isNumbered?: boolean
		isUniform?: boolean
		/** There is space for the title only. What would be hidden is not created at all. */
		isNarrow?: boolean
		reorderDragging?: boolean
		reorderInsertBefore?: boolean
		reorderInsertAfter?: boolean
		menuItems?: (track: TrackData) => MenuItem[]
		onclick?: (track: TrackData, e: KeyboardEvent | MouseEvent) => void
		onpointerenter?: (e: PointerEvent) => void
		onReorderPointerDown?: (e: PointerEvent) => void
		toggleSelection?: () => void
	}

	const {
		trackId,
		style,
		active,
		activePlaying,
		class: className,
		selectionEnabled,
		selectionHover,
		selected,
		showReorderButton = false,
		showFavoriteButton = true,
		isNumbered = false,
		isUniform = false,
		isNarrow = false,
		reorderDragging = false,
		reorderInsertBefore = false,
		reorderInsertAfter = false,
		rowIndex: rowIndexProp,
		menuItems,
		onclick,
		onpointerenter,
		onReorderPointerDown,
		toggleSelection,
	}: Props = $props()

	// rowIndexProp rerenders a lot even when it doesn't change
	const rowIndex = $derived(rowIndexProp)

	const canHover = hasHover()
	/** Shown on hover, in place of the duration. With a touch a song is selected by holding it. */
	const isSelectionButtonShown = $derived(selectionEnabled || canHover)

	const player = usePlayer()
	const externalTrack = $derived(player.getExternalTrack(trackId))
	// Queue-only Discovery tracks use negative transient IDs and intentionally
	// have no IndexedDB record. Missing library rows must not become query errors.
	const query = createTrackQuery(() => trackId, { allowEmpty: true })
	const track = $derived(externalTrack ?? query.value)
	const loading = $derived(!externalTrack && query.loading)

	const artworkSrc = createManagedArtwork(() => getTrackManagedArtworkSource(track, 'small'))

	/** The online cover is not worth a request while the stored one is still being read. */
	const coverSrc = $derived(
		artworkSrc() ?? (artworkSrc.isCurrent() ? getRowCoverUrl(track?.artworkUrl) : undefined),
	)

	/** Only tracks with an online source can be in the library without their audio. */
	const onlineState = $derived.by(() => {
		if (isUniform || !track || externalTrack || getSavedYouTubeVideoId(track) === undefined) {
			return undefined
		}

		if (hasStoredAudio(track)) {
			return { icon: 'check', label: m.trackDownloaded() } as const
		}

		if (track.isUnavailable) {
			return { icon: 'alertCircle', label: m.trackUnavailable() } as const
		}

		// Only worth a mark while it matters, otherwise every row of a playlist would have one.
		return online.current === false
			? ({ icon: 'cloud', label: m.trackOnlineOnly() } as const)
			: undefined
	})
	const isPlayable = $derived(onlineState?.icon !== 'alertCircle' && onlineState?.icon !== 'cloud')

	const menu = useMenu()
	const menuItemsWithItem = $derived(track && menuItems?.bind(null, track))
</script>

<ListItem
	{style}
	tabindex={-1}
	class={[
		'track-item-container group relative h-18 text-left',
		!isPlayable && 'opacity-60',
		active ? 'bg-secondaryContainer/70 text-onSecondaryContainer' : 'color-onSurfaceVariant',
		className,
		selected && 'bg-primary/5',
		selectionHover && 'bg-tertiary/10',
		reorderDragging && 'bg-transparent',
		reorderDragging && 'track-item-container-dragging',
	]}
	ariaLabel={m.trackPlay({ name: track?.name ?? '' })}
	{rowIndex}
	onclick={(e) => {
		if (track) {
			onclick?.(track, e)
		}
	}}
	{onpointerenter}
	oncontextmenu={(e) => {
		if (!menuItemsWithItem) {
			return
		}

		e.preventDefault()

		// On mobile, enter selection mode instead of showing context menu
		if (e.pointerType === 'touch') {
			if (!selectionEnabled) {
				// Enter selection mode and select this item
				toggleSelection?.()
			}

			return
		}

		menu.showFromEvent(e, menuItemsWithItem(), {
			anchor: false,
			position: { top: e.y, left: e.x },
		})
	}}
>
	{#if reorderInsertBefore || reorderInsertAfter}
		<div
			class={[
				'pointer-events-none absolute right-2 left-2 z-20 h-0.5 bg-primary',
				reorderInsertBefore ? 'top-0' : 'bottom-0',
			]}
		></div>
	{/if}

	<div role="gridcell">
		{#if isNumbered}
			<div
				class="mr-3 flex w-7 items-center justify-center gap-1 text-title-sm text-primary tabular-nums"
			>
				{#if active}
					<PlayPauseIcon playing={activePlaying} />
				{:else}
					<span class="text-onSurfaceVariant">{track?.trackNo || rowIndex + 1}</span>
				{/if}
			</div>
		{:else}
			<Artwork
				src={coverSrc}
				alt={track?.name}
				class={['mr-4 hidden! h-10 w-10 rounded-sm @xs:flex!', loading && 'opacity-50']}
			>
				{#if active}
					<PlayingOverlay playing={activePlaying} />
				{/if}
			</Artwork>
		{/if}
	</div>

	{#if loading}
		<div>
			<div class="mb-2 h-2 rounded-xs bg-onSurface/10"></div>
			<div class="h-1 w-1/8 rounded-xs bg-onSurface/10"></div>
		</div>
	{:else if track}
		<div
			role="gridcell"
			class="track-item grow items-center gap-5"
			lang={getItemLanguage(track.language)}
		>
			<div class="flex flex-col truncate">
				<div class={[active ? 'text-primary' : 'color-onSurface', 'truncate']}>
					{track.name}
				</div>
				<div class="flex items-center gap-1 overflow-hidden">
					{#if onlineState}
						<span role="img" aria-label={onlineState.label} title={onlineState.label}>
							<Icon
								type={onlineState.icon}
								class={['size-4', onlineState.icon === 'cloud' ? 'opacity-60' : 'text-primary']}
							/>
						</span>
					{/if}
					<span class="truncate">{formatArtists(track.artists)}</span>
				</div>
			</div>

			<div class="hidden @3xl:block">
				{formatNameOrUnknown(track.album)}
			</div>
		</div>

		<div role="gridcell" class="flex gap-1">
			{#if showReorderButton && !selectionEnabled}
				<button
					type="button"
					tabindex={-1}
					aria-label={m.trackReorder()}
					class="interactable flex size-11 shrink-0 touch-none items-center justify-center rounded-full"
					onclick={(e) => {
						e.preventDefault()
						e.stopPropagation()
					}}
					onpointerdown={onReorderPointerDown}
				>
					<Icon type="dragHorizontal" />
				</button>
			{/if}

			{#if showFavoriteButton && !isNarrow}
				<FavoriteButton
					class={['hidden @sm:flex', selectionEnabled && 'invisible']}
					trackId={track.id}
					favorite={track.favorite}
					tabindex={-1}
				/>
			{/if}

			<MenuButton
				class={[selectionEnabled && 'invisible']}
				tabindex={-1}
				menuItems={menuItemsWithItem}
			/>

			{#if selectionEnabled || isNumbered || !isNarrow}
				<div
					class={['items-center justify-end gap-1', selectionEnabled || isNumbered ? 'flex' : 'hidden @sm:flex']}
				>
					<div class="relative grid w-11 items-center justify-items-end">
						{#if !selectionEnabled}
							<div
								class={[
									'text-right tabular-nums stack-in-grid',
									isSelectionButtonShown && 'group-focus-within:opacity-0 group-hover:opacity-0',
								]}
							>
								{formatDuration(track.duration)}
							</div>
						{/if}

						{#if isSelectionButtonShown}
							<IconButton
								tabindex={-1}
								tooltip={m.trackSelect()}
								aria-pressed={selected}
								class={[
							'stack-in-grid',
							selectionEnabled
								? ''
								: 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100',
						]}
								onclick={(e) => {
							// If selection is not enabled, enable it
							// otherwise let parent handle toggling
							if (!selectionEnabled) {
								e.stopPropagation()
								toggleSelection?.()
							}
						}}
							>
								<div
									class={[
								'flex size-5 items-center justify-center rounded-sm border-2',
								selected && 'border-primary bg-primary text-onPrimary',
							]}
								>
									{#if selected}
										<Icon type="check" class="size-5" />
									{/if}
								</div>
							</IconButton>
						{/if}
					</div>
				</div>
			{/if}
		</div>
	{:else if query.error}
		<div class="text-error">{m.trackLoadError()}</div>
	{/if}
</ListItem>

<style lang="postcss">
	@reference '../../../app.css';

	:global(.track-item-container-dragging) [role='gridcell'] {
		opacity: 25%;
	}

	.track-item {
		--grid-cols: 1fr;
		display: grid;
		grid-template-columns: var(--grid-cols);
	}

	@container (min-width: theme('container-3xl')) {
		.track-item {
			--grid-cols: 1.5fr minmax(200px, 1fr);
		}
	}
</style>
