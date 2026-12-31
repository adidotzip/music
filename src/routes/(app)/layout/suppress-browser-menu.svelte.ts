import { isDesktopApp } from '#lib/platform/desktop.ts'

const EDITABLE = 'input, textarea, [contenteditable]'

/**
 * The menu of the web view offers to reload the page or to go back, which no desktop app does.
 * Text fields keep theirs for copy and paste, and so does selected text.
 */
export const suppressBrowserMenu = (): void => {
	if (!isDesktopApp()) {
		return
	}

	$effect(() => {
		const handleContextMenu = (event: Event) => {
			const isEditable = event.target instanceof Element && event.target.closest(EDITABLE)
			if (!(isEditable || window.getSelection()?.toString())) {
				event.preventDefault()
			}
		}
		window.addEventListener('contextmenu', handleContextMenu)

		return () => window.removeEventListener('contextmenu', handleContextMenu)
	})
}
