import { createContext } from 'svelte'

/** Whether a card sits in a carousel, whose items bring their own shape and focus handling. */
const [getShelf, setShelf] = createContext<{ readonly isCarousel: boolean }>()

export const setShelfContext = setShelf

/** Cards are also used on their own, outside of any shelf. */
export const isInCarousel = (): boolean => {
	try {
		return getShelf().isCarousel
	} catch {
		return false
	}
}
