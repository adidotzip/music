<script lang="ts">
	import Button from '#lib/components/Button.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import type { MenuActionItem } from '#lib/components/menu/types.ts'
	import SplitButton from '#lib/components/SplitButton.svelte'

	interface Props {
		name: string
		/** Portrait, empty when there is none. */
		image?: string
		banner?: string
		isVerified?: boolean
		/** Short facts, e.g. the number of listeners. */
		facts?: readonly (string | null | undefined | false)[]
		description?: string
		canPlay: boolean
		onplay: () => void
		onshuffle: () => void
		/** Other ways of playing the artist. */
		playMenuItems?: readonly MenuActionItem[]
		actions?: Snippet
	}

	const {
		name,
		image = '',
		banner = '',
		isVerified = false,
		facts = [],
		description = '',
		canPlay,
		onplay,
		onshuffle,
		playMenuItems,
		actions,
	}: Props = $props()

	const LONG_DESCRIPTION_LENGTH = 220

	let brokenImage = $state('')
	let brokenBanner = $state('')
	let isExpanded = $state(false)

	const hasBanner = $derived(banner !== '' && banner !== brokenBanner)
	const shownFacts = $derived(facts.filter(Boolean))
	const isLongDescription = $derived(description.length > LONG_DESCRIPTION_LENGTH)
</script>

<header class="@container flex flex-col">
	{#if hasBanner}
		<div class="h-36 overflow-hidden rounded-3xl bg-surfaceContainerHigh @xl:h-56 @4xl:h-72">
			<img
				src={banner}
				alt=""
				decoding="async"
				draggable="false"
				class="size-full object-cover object-top"
				onerror={() => (brokenBanner = banner)}
			>
		</div>
	{/if}

	<div
		class={[
			'flex flex-col items-center gap-4 @xl:flex-row @xl:flex-wrap @xl:items-end @xl:gap-x-6',
			hasBanner ? '-mt-14 @xl:px-6' : 'pt-2',
		]}
	>
		<div
			class={[
				'grid size-32 shrink-0 place-items-center overflow-hidden rounded-full bg-surfaceContainerHigh @xl:size-40',
				hasBanner && 'ring-4 ring-surface',
			]}
		>
			{#if image && image !== brokenImage}
				<img
					src={image}
					alt={name}
					decoding="async"
					draggable="false"
					class="size-full object-cover"
					onerror={() => (brokenImage = image)}
				>
			{:else}
				<Icon type="person" class="size-16 text-onSurfaceVariant" />
			{/if}
		</div>

		<div
			class="flex min-w-0 flex-1 flex-col items-center gap-1 text-center @xl:items-start @xl:text-left"
		>
			<h1
				class="flex max-w-full items-center gap-2 text-headline-md font-semibold text-onSurface @4xl:text-display-sm"
			>
				<span class="line-clamp-2 min-w-0 break-words">{name}</span>
				{#if isVerified}
					<span
						class="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-onPrimary"
						role="img"
						aria-label={m.artistVerified()}
						title={m.artistVerified()}
					>
						<Icon type="check" class="size-4" />
					</span>
				{/if}
			</h1>
			{#if shownFacts.length > 0}
				<p class="text-body-md text-onSurfaceVariant">{shownFacts.join(' · ')}</p>
			{/if}
		</div>

		<div
			class="flex flex-wrap items-center justify-center gap-2 @xl:w-full @xl:justify-start @4xl:w-auto"
		>
			{#if playMenuItems}
				<SplitButton
					label={m.play()}
					icon="play"
					disabled={!canPlay}
					onclick={onplay}
					menuItems={playMenuItems}
				/>
			{:else}
				<Button kind="filled" disabled={!canPlay} onclick={onplay}>
					<Icon type="play" />
					{m.play()}
				</Button>
			{/if}
			<Button kind="toned" disabled={!canPlay} onclick={onshuffle}>
				<Icon type="shuffle" />
				{m.shuffle()}
			</Button>
			{@render actions?.()}
		</div>
	</div>

	{#if description}
		<div class="mt-5 max-w-180 text-body-md text-onSurfaceVariant select-text">
			<p class={['whitespace-pre-line', !isExpanded && isLongDescription && 'line-clamp-3']}>
				{description}
			</p>
			{#if isLongDescription}
				<button
					type="button"
					class="interactable mt-1 rounded-sm text-label-lg text-primary"
					aria-expanded={isExpanded}
					onclick={() => (isExpanded = !isExpanded)}
				>
					{isExpanded ? m.showLess() : m.showMore()}
				</button>
			{/if}
		</div>
	{/if}
</header>
