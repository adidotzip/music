<script lang="ts">
	import { ripple } from '#lib/attachments/ripple.ts'
	import Icon, { type IconType } from '#lib/components/icon/Icon.svelte'

	interface Props {
		title: string
		subtitle?: string
		image: string
		fallbackIcon: IconType
		/** Artists are shown as circles, everything else as covers. */
		shape?: 'cover' | 'circle'
		href?: string
		/** Shown as a button on the cover, or for the whole card without a link. */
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
</script>

{#snippet cover()}
	<div
		class={[
			'aspect-square w-full overflow-hidden bg-surfaceContainerHighest',
			isCircle ? 'rounded-full' : 'rounded-xl',
		]}
	>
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
			aria-label={m.trackPlay({ name: title })}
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
