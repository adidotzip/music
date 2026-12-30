<script lang="ts">
	import { CarouselItem } from 'noph-ui'
	import { ripple } from '#lib/attachments/ripple.ts'
	import Icon, { type IconType } from '#lib/components/icon/Icon.svelte'
	import { isInCarousel } from './shelf-context.ts'

	interface Props {
		title: string
		subtitle?: string
		image: string
		fallbackIcon: IconType
		/** Artists are shown as circles, everything else as covers. */
		shape?: 'cover' | 'circle'
		href?: string
		/** Shown as a button on the cover, or for the whole card without a link or in a carousel. */
		onplay?: () => void
		isPlaying?: boolean
		oncontextmenu?: (event: MouseEvent) => void
	}

	const {
		title,
		subtitle,
		image,
		fallbackIcon,
		shape = 'cover',
		href,
		onplay,
		isPlaying = false,
		oncontextmenu,
	}: Props = $props()

	let brokenImage = $state('')
	const isCircle = $derived(shape === 'circle')
	const isCarouselItem = isInCarousel()
	const name = $derived(href ? title : m.trackPlay({ name: title }))
</script>

{#snippet picture()}
	{#if image && image !== brokenImage}
		<img
			src={image}
			alt=""
			loading="lazy"
			decoding="async"
			draggable="false"
			class="size-full object-cover"
			onerror={() => (brokenImage = image)}
		>
	{:else}
		<div class="flex size-full items-center justify-center text-onSurfaceVariant">
			<Icon type={fallbackIcon} class="size-12 opacity-60" />
		</div>
	{/if}
{/snippet}

{#snippet cover()}
	<div
		class={[
			'aspect-square w-full overflow-hidden bg-surfaceContainerHighest',
			isCircle ? 'rounded-full' : 'rounded-xl',
		]}
	>
		{@render picture()}
	</div>
{/snippet}

{#snippet text()}
	<div class={['flex w-full min-w-0 flex-col', isCircle ? 'text-center' : 'text-left']}>
		<span class="truncate text-title-sm text-onSurface" {title}>{title}</span>
		{#if subtitle}
			<span class="truncate text-body-sm text-onSurfaceVariant">{subtitle}</span>
		{/if}
	</div>
{/snippet}

{#snippet content()}
	{@render cover()}
	{@render text()}
{/snippet}

{#if isCarouselItem && isCircle}
	<CarouselItem
		{href}
		aria-label={name}
		onclick={href ? undefined : onplay}
		{oncontextmenu}
		class="flex! flex-col gap-3 p-2!"
	>
		{@render content()}
	</CarouselItem>
{:else if isCarouselItem}
	<CarouselItem
		{href}
		aria-label={[name, subtitle].filter(Boolean).join(', ')}
		onclick={href ? undefined : onplay}
		{oncontextmenu}
		class="media-carousel-item bg-surfaceContainerHighest!"
	>
		{@render picture()}
		<!-- What does not fit wraps and is cut off, so narrow items show no broken words. -->
		<span class="caption" aria-hidden="true">
			<span class="flex flex-col">
				<span class="truncate text-title-sm" {title}>{title}</span>
				{#if subtitle}
					<span class="truncate text-body-sm">{subtitle}</span>
				{/if}
			</span>
		</span>
		{#if isPlaying}
			<span
				class="playing-badge absolute top-2 flex size-8 items-center justify-center rounded-full bg-primary text-onPrimary"
				aria-hidden="true"
			>
				<Icon type="play" class="size-5" />
			</span>
		{/if}
	</CarouselItem>
{:else}
	<article class="group relative min-w-0" {oncontextmenu}>
		{#if href}
			<a
				{href}
				class="interactable flex flex-col gap-3 rounded-2xl p-2 transition-colors hover:bg-onSurface/8"
				{@attach ripple()}
			>
				{@render content()}
			</a>
		{:else}
			<button
				type="button"
				class="interactable flex w-full flex-col gap-3 rounded-2xl p-2 text-left transition-colors hover:bg-onSurface/8"
				aria-label={name}
				{@attach ripple()}
				onclick={onplay}
			>
				{@render content()}
			</button>
		{/if}

		{#if onplay}
			<!-- The square mirrors the cover, so the button sticks to its corner at every size. -->
			<div class="pointer-events-none absolute inset-x-2 top-2 aspect-square">
				<button
					type="button"
					tabindex={href ? 0 : -1}
					aria-hidden={href ? undefined : 'true'}
					aria-label={m.trackPlay({ name: title })}
					class={[
						'interactable pointer-events-auto absolute right-2 bottom-2 flex size-10 items-center justify-center rounded-full bg-primary text-onPrimary shadow-md transition-opacity focus-visible:opacity-100 pointer-coarse:opacity-100',
						isPlaying ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
					]}
					{@attach ripple()}
					onclick={onplay}
				>
					<Icon type={isPlaying ? 'pause' : 'play'} class="size-5" />
				</button>
			</div>
		{/if}
	</article>
{/if}

<style lang="postcss">
	@reference '../../../app.css';

	.caption {
		position: absolute;
		bottom: 0;
		inset-inline: var(--np-carousel-clip, 0px);
		display: flex;
		flex-wrap: wrap;
		height: --spacing(18);
		overflow: hidden;
		pointer-events: none;
		color: var(--color-onSurface);

		&::before {
			content: '';
			width: 1px;
			height: 100%;
		}

		& > * {
			flex: 1 0 --spacing(20);
			width: 0;
			height: 100%;
			justify-content: flex-end;
			padding: --spacing(3);
			background: linear-gradient(to top, --alpha(var(--color-scrim) / 80%), transparent);
		}
	}

	.playing-badge {
		inset-inline-end: calc(var(--np-carousel-clip, 0px) + --spacing(2));
	}
</style>
