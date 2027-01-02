<script lang="ts">
	import { isMobile } from '#lib/platform/ua.ts'

	interface Props {
		/** Albums and playlists center what is below their cover. */
		isCentered?: boolean
	}

	const { isCentered = false }: Props = $props()

	const ROWS = [1, 2, 3, 4, 5]
</script>

<!-- Arranged like the page that follows, so that nothing moves once it is loaded. -->
<div class="@container" aria-busy="true">
	<div
		class={[
			'picture -mr-4 animate-pulse bg-surfaceContainerHigh sm:-mr-8',
			isMobile() && 'max-sm:-ml-4',
		]}
	></div>
	<div class={['mt-4 flex animate-pulse flex-col gap-3', isCentered && 'max-sm:items-center']}>
		<div class="h-8 w-1/2 max-w-80 rounded-md bg-surfaceContainerHigh"></div>
		<div class="h-4 w-1/3 max-w-60 rounded-md bg-surfaceContainerHigh"></div>
		<div class="mt-4 h-13 w-full max-w-100 rounded-full bg-surfaceContainerHigh"></div>
	</div>
</div>
<div class="flex animate-pulse flex-col gap-3" aria-hidden="true">
	{#each ROWS as row (row)}
		<div class="flex items-center gap-4 px-3 py-2.5">
			<div class="size-13 shrink-0 rounded-xl bg-surfaceContainerHigh"></div>
			<div class="flex flex-1 flex-col gap-2">
				<div class="h-4 w-48 rounded-md bg-surfaceContainerHigh"></div>
				<div class="h-3 w-32 rounded-md bg-surfaceContainerHigh"></div>
			</div>
		</div>
	{/each}
</div>

<style lang="postcss">
	@reference '../../../app.css';

	.picture {
		aspect-ratio: 1;
		max-height: 55dvh;
		mask-image: linear-gradient(to bottom, #000 60%, transparent);
	}

	@container (width >= --theme(--container-xl)) {
		.picture {
			aspect-ratio: auto;
			max-height: none;
			height: clamp(--spacing(70), 45dvh, --spacing(110));
		}
	}
</style>
