<script lang="ts">
	import Button from './Button.svelte'
	import IconButton from './IconButton.svelte'
	import Icon, { type IconType } from './icon/Icon.svelte'
	import { usePageArtwork } from './page-artwork.svelte.ts'

	interface Props {
		title: string
		/** Has to fill its parent. On narrow pages it reaches up to the edges. */
		cover: Snippet
		/** A placeholder stays small instead. */
		hasCover: boolean
		/** The app takes on the color of this picture. */
		coverSrc: string | undefined
		/** Line below the title, e.g. the artists of an album. */
		subtitle?: Snippet
		/** Short facts, e.g. the number of songs. */
		facts: readonly (string | null | undefined | false)[]
		description?: string
		canPlay: boolean
		onplay: () => void
		onshuffle: () => void
		/** Primary way of keeping the collection. */
		save: {
			label: string
			icon: IconType
			disabled?: boolean
			/** Progress of an action that takes a while. */
			status?: string
			action: () => void
		}
		/** The header of the page floats on top, so next to a cover it needs space. */
		isBelowHeader?: boolean
		/** Lets the cover reach the edges of the page. */
		coverClass?: ClassValue
		actions?: Snippet
	}

	const {
		title,
		cover,
		hasCover,
		coverSrc,
		subtitle,
		facts,
		description,
		canPlay,
		onplay,
		onshuffle,
		save,
		isBelowHeader = false,
		coverClass,
		actions,
	}: Props = $props()

	usePageArtwork(() => coverSrc)
</script>

<header data-part="collection-header" class="@container">
	<div
		class={[
			'collection flex flex-col items-center gap-4 @xl:flex-row @xl:items-end @xl:gap-6',
			isBelowHeader && 'below-header',
		]}
	>
		<div class={['shrink-0 overflow-hidden', hasCover ? ['cover', coverClass] : 'placeholder']}>
			{@render cover()}
		</div>

		<div
			class="flex w-full min-w-0 grow flex-col items-center gap-1 text-center @xl:items-start @xl:text-left"
		>
			<h1
				class="line-clamp-3 max-w-full text-headline-md font-semibold break-words text-onSurface @3xl:text-headline-lg"
			>
				{title}
			</h1>
			{#if subtitle}
				<div class="max-w-full text-title-md text-onSurfaceVariant">{@render subtitle()}</div>
			{/if}
			<p class="text-body-md text-onSurfaceVariant">{facts.filter(Boolean).join(' · ')}</p>
			{#if description}
				<p
					class="mt-1 line-clamp-2 max-w-180 text-body-md whitespace-pre-line text-onSurfaceVariant @xl:line-clamp-3"
				>
					{description}
				</p>
			{/if}

			<div class="mt-4 flex w-full max-w-100 items-center gap-3">
				<IconButton
					icon="shuffle"
					tooltip={m.shuffle()}
					class="size-13! bg-secondaryContainer text-onSecondaryContainer"
					disabled={!canPlay}
					onclick={onshuffle}
				/>
				<Button class="h-13! min-w-0 grow text-title-md" disabled={!canPlay} onclick={onplay}>
					<Icon type="play" />
					{m.play()}
				</Button>
				<IconButton
					icon={save.icon}
					tooltip={save.label}
					class="size-13! bg-secondaryContainer text-onSecondaryContainer"
					disabled={save.disabled || !canPlay}
					onclick={save.action}
				/>
				{@render actions?.()}
			</div>
			{#if save.status}
				<p class="mt-2 text-body-sm text-onSurfaceVariant" role="status">{save.status}</p>
			{/if}
		</div>
	</div>
</header>

<style lang="postcss">
	@reference '../../app.css';

	/* Fades into the page, whatever its color is. */
	.cover {
		align-self: stretch;
		aspect-ratio: 1;
		max-height: 55dvh;
		mask-image: linear-gradient(to bottom, #000 65%, transparent);
	}

	.placeholder {
		width: --spacing(48);
		aspect-ratio: 1;
		margin-top: --spacing(5);
		border-radius: var(--radius-3xl);
	}

	.below-header .placeholder {
		margin-top: var(--app-header-height);
	}

	@container (width >= --theme(--container-xl)) {
		.collection {
			padding-top: --spacing(5);
		}

		.below-header {
			padding-top: calc(var(--app-header-height) + --spacing(2));
		}

		.cover,
		.below-header .placeholder,
		.placeholder {
			align-self: auto;
			width: --spacing(56);
			margin: 0;
			border-radius: var(--radius-3xl);
			mask-image: none;
		}
	}
</style>
