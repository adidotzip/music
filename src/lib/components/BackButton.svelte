<script lang="ts">
	import { goto } from '$app/navigation'
	import { resolve } from '$app/paths'
	import IconButton from './IconButton.svelte'
	import type { IconType } from './icon/Icon.svelte'

	interface Props {
		class?: ClassValue
		icon?: IconType
		/** Shown instead of the icon. */
		children?: Snippet
	}

	const { class: className, icon = 'backArrow', children }: Props = $props()

	const canGoBack = () => {
		if (window.navigation !== undefined) {
			return window.navigation.canGoBack
		}

		// This will not be a reliable check, but better than nothing
		return window.history.length > 1
	}

	const handleBackClick = () => {
		if (canGoBack()) {
			window.history.back()
		} else {
			void goto(resolve('/(app)/library/[[slug=libraryEntities]]', { slug: 'tracks' }))
		}
	}
</script>

<IconButton tooltip={m.goBack()} {icon} {children} class={className} onclick={handleBackClick} />
