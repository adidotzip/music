/**
 * The app takes on the color of this picture for as long as the component is shown.
 * Must be called while a component initializes.
 */
export const usePageArtwork = (getSrc: () => string | undefined): void => {
	const mainStore = useMainStore()

	$effect(() => {
		const src = getSrc() || undefined
		mainStore.pageArtworkSrc = src

		return () => {
			// The page that comes next may have set its own already.
			if (mainStore.pageArtworkSrc === src) {
				mainStore.pageArtworkSrc = undefined
			}
		}
	})
}
