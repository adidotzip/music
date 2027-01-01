<script lang="ts">
	import Button from '#lib/components/Button.svelte'
	import IconButton from '#lib/components/IconButton.svelte'
	import Icon from '#lib/components/icon/Icon.svelte'
	import { usePageArtwork } from '#lib/components/page-artwork.svelte.ts'
	import { getSquareBannerUrl } from '#lib/helpers/utils/youtube-image.ts'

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
		/** Plays songs similar to those of the artist. */
		onradio?: () => void
		/** The header of the page floats on top, so without a picture it needs space. */
		isBelowHeader?: boolean
		/** Lets the picture reach the edges of the page. */
		pictureClass?: ClassValue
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
		onradio,
		isBelowHeader = false,
		pictureClass,
		actions,
	}: Props = $props()

	const LONG_DESCRIPTION_LENGTH = 220

	let brokenImages = $state.raw<readonly string[]>([])
	let isExpanded = $state(false)

	const hasBanner = $derived(banner !== '' && !brokenImages.includes(banner))
	const picture = $derived(
		[banner, image].find((url) => url !== '' && !brokenImages.includes(url)) ?? '',
	)
	usePageArtwork(() => picture)

	const squareBanner = $derived(hasBanner ? getSquareBannerUrl(banner) : undefined)
	const shownFacts = $derived(facts.filter(Boolean))
	const isLongDescription = $derived(description.length > LONG_DESCRIPTION_LENGTH)
</script>

<header data-part="artist-header" class="@container flex flex-col">
	{#if picture}
		<!-- A portrait is too small for wide pages, there it becomes a circle. -->
		<picture
			class={[
				'picture block shrink-0 overflow-hidden',
				hasBanner ? 'banner' : ['portrait', isBelowHeader ? 'below-header' : '@xl:mt-5'],
				pictureClass,
			]}
		>
			{#if squareBanner}
				<source srcset={squareBanner} media="(width < 40rem)">
			{/if}
			<img
				src={picture}
				alt={name}
				decoding="async"
				draggable="false"
				class="size-full object-cover object-top"
				onerror={() => (brokenImages = [...brokenImages, picture])}
			>
		</picture>
	{:else}
		<div
			class={[
				'grid size-32 place-items-center rounded-full bg-surfaceContainerHigh @xl:size-40',
				isBelowHeader ? 'mt-(--app-header-height)' : 'mt-5',
			]}
		>
			<Icon type="person" class="size-16 text-onSurfaceVariant" />
		</div>
	{/if}

	<div
		class="mt-4 flex flex-col gap-5 @xl:flex-row @xl:flex-wrap @xl:items-end @xl:justify-between"
	>
		<div class="flex min-w-0 flex-col gap-1">
			<h1
				class="flex max-w-full items-center gap-2 text-headline-lg font-semibold text-onSurface @4xl:text-display-md"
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
			{#each shownFacts as fact (fact)}
				<p class="text-body-lg text-onSurfaceVariant">{fact}</p>
			{/each}
		</div>

		<div class="flex items-center gap-2">
			<div class="connected grow">
				{#if onradio}
					<IconButton icon="radio" tooltip={m.artistRadio()} onclick={onradio} />
				{/if}
				<IconButton icon="shuffle" tooltip={m.shuffle()} disabled={!canPlay} onclick={onshuffle} />
				<Button
					kind="blank"
					class={['play', !canPlay && 'opacity-54']}
					disabled={!canPlay}
					onclick={onplay}
				>
					<Icon type="play" class="size-7" />
					<span class="text-title-md">{m.play()}</span>
				</Button>
			</div>
			{@render actions?.()}
		</div>
	</div>

	{#if description}
		<div class="mt-5 max-w-180 text-body-md text-onSurfaceVariant select-text">
			<p
				class={['whitespace-pre-line', !isExpanded && isLongDescription && 'line-clamp-2 @xl:line-clamp-3']}
			>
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

<style lang="postcss">
	@reference '../../../app.css';

	/* Fades into the page, whatever its color is. */
	.picture {
		mask-image: linear-gradient(to bottom, #000 60%, transparent);
	}

	.banner,
	.portrait {
		aspect-ratio: 1;
		max-height: 55dvh;
	}

	@container (width >= --theme(--container-xl)) {
		.banner {
			aspect-ratio: auto;
			max-height: none;
			height: clamp(--spacing(70), 45dvh, --spacing(110));
		}

		.portrait {
			width: --spacing(40);
			margin-inline: 0;
			border-radius: 50%;
			mask-image: none;
		}

		.below-header {
			margin-top: var(--app-header-height);
		}
	}

	.connected {
		display: flex;
		gap: --spacing(0.5);

		& > :global(*) {
			width: --spacing(14);
			height: --spacing(13);
			border-radius: var(--radius-sm);
			background-color: var(--color-secondaryContainer);
			color: var(--color-onSecondaryContainer);
		}

		& > :global(:first-child) {
			border-start-start-radius: --spacing(6.5);
			border-end-start-radius: --spacing(6.5);
		}

		& > :global(.play) {
			flex-grow: 1;
			justify-content: center;
			gap: --spacing(2);
			min-width: --spacing(40);
			border-start-end-radius: --spacing(6.5);
			border-end-end-radius: --spacing(6.5);
			background-color: var(--color-primary);
			color: var(--color-onPrimary);
		}
	}
</style>
