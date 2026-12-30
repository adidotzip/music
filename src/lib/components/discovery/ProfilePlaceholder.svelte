<script lang="ts">
	import SongsPlaceholder from './SongsPlaceholder.svelte'
</script>

<div class="flex animate-pulse items-center gap-6" aria-hidden="true">
	<div class="size-32 shrink-0 rounded-full bg-surfaceContainerHigh"></div>
	<div class="flex grow flex-col gap-3">
		<div class="h-8 w-1/2 rounded-md bg-surfaceContainerHigh"></div>
		<div class="h-4 w-1/4 rounded-md bg-surfaceContainerHigh"></div>
	</div>
</div>
<SongsPlaceholder />
