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

const SPACE_KEY_ROLES = '[role^="menuitem"], [role="option"]'

/** Whether the element does something of its own when space is pressed. */
export const isSpaceKeyTarget = (element: Element | EventTarget | undefined | null): boolean =>
	isElementTextInput(element) ||
	(element instanceof HTMLInputElement &&
		(element.type === 'radio' || element.type === 'checkbox')) ||
	(element instanceof Element && element.closest(SPACE_KEY_ROLES) !== null)
