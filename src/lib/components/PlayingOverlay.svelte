<script lang="ts">
	import PlayPauseIcon from './animated-icons/PlayPauseIcon.svelte'

	interface Props {
		playing: boolean
	}

	const { playing }: Props = $props()
</script>

<!-- Marks the current song on its cover, the same way everywhere. Shows what a tap does. -->
<div
	class="pointer-events-none absolute inset-0 isolate flex items-center justify-center bg-scrim/50 text-white"
	aria-hidden="true"
>
	<PlayPauseIcon {playing} />
</div>
