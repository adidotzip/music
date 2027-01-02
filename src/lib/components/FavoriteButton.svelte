<script lang="ts">
	import IconButton from '#lib/components/IconButton.svelte'
	import { animate, getEasing } from '#lib/helpers/animations.ts'
	import { toggleFavoriteTrack } from '#lib/library/playlists-actions.ts'

	interface FavoriteButtonProps {
		trackId: number
		favorite: boolean
		tabindex?: number
		class?: ClassValue
	}

	const { trackId, favorite, tabindex, class: className }: FavoriteButtonProps = $props()
	const clickHandler = async (e: MouseEvent) => {
		e.stopPropagation()
		const icon = (e.currentTarget as HTMLElement).querySelector('svg')

		const success = await toggleFavoriteTrack(favorite, trackId)
		if (success && icon) {
			animate(
				icon,
				{ transform: ['scale(0.6)', 'scale(1)'] },
				{ duration: 400, easing: getEasing('spatialFast') },
			)
		}
	}
</script>

<IconButton
	{tabindex}
	class={className}
	icon={favorite ? 'favorite' : 'favoriteOutline'}
	tooltip={favorite ? m.trackRemoveFromFavorites() : m.trackAddToFavorites()}
	onclick={clickHandler}
/>
