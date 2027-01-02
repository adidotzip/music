const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'url', 'password', 'number'])

/**
 * Checks if the given element is a text input or textarea.
 */
export const isElementTextInput = (element: Element | EventTarget | undefined | null) => {
	if (
		(element instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(element.type)) ||
		element instanceof HTMLTextAreaElement
	) {
		return true
	}

	return false
}

/**
 * `:focus-visible` cannot tell how a button was focused: once any key is pressed, browsers match
 * it for buttons that were clicked as well.
 */
let isNavigatingWithKeys = false

if (!import.meta.env.SSR) {
	const options = { capture: true, passive: true }
	document.addEventListener(
		'pointerdown',
		() => {
			isNavigatingWithKeys = false
		},
		options,
	)
	document.addEventListener(
		'keydown',
		({ key }) => {
			if (key === 'Tab' || key.startsWith('Arrow')) {
				isNavigatingWithKeys = true
			}
		},
		options,
	)
}

const SPACE_KEY_ROLES = '[role^="menuitem"], [role="option"]'

/**
 * Whether the element does something of its own when space is pressed. Buttons only do for
 * those who reach them with the keyboard: after a click the next space should still pause.
 */
export const isSpaceKeyTarget = (element: Element | EventTarget | undefined | null): boolean =>
	isElementTextInput(element) ||
	(element instanceof HTMLInputElement &&
		(element.type === 'radio' || element.type === 'checkbox')) ||
	(element instanceof Element &&
		(element.closest(SPACE_KEY_ROLES) !== null ||
			(isNavigatingWithKeys && element.matches('button'))))
