import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Slider from '#lib/components/Slider.svelte'

let component: Record<string, unknown> | undefined

afterEach(async () => {
	if (component) {
		await unmount(component)
		component = undefined
	}
	document.body.innerHTML = ''
	vi.clearAllMocks()
})

const render = () => {
	const events = { onSeekStart: vi.fn(), onSeekEnd: vi.fn(), onSeekCancel: vi.fn() }
	component = mount(Slider, {
		target: document.body,
		props: { label: 'Seek', value: 50, keyboardStep: 20, valueText: '0:50', ...events },
	})
	flushSync()
	const input = document.querySelector('input')
	invariant(input)

	return { input, ...events }
}

const dispatch = (input: HTMLInputElement, ...types: string[]) => {
	for (const type of types) {
		input.dispatchEvent(new Event(type, { bubbles: true }))
	}
}

describe('slider', () => {
	it('reports a touch once, although it arrives as two kinds of events', () => {
		const { input, onSeekStart, onSeekEnd, onSeekCancel } = render()
		dispatch(input, 'pointerdown', 'touchstart', 'pointerup', 'touchend')

		expect(onSeekStart).toHaveBeenCalledOnce()
		expect(onSeekEnd).toHaveBeenCalledOnce()
		expect(onSeekCancel).not.toHaveBeenCalled()
	})

	it('lets go when the browser turns the touch into scrolling', () => {
		const { input, onSeekEnd, onSeekCancel } = render()
		dispatch(input, 'pointerdown', 'touchstart', 'pointercancel', 'touchcancel')

		expect(onSeekCancel).toHaveBeenCalledOnce()
		expect(onSeekEnd).not.toHaveBeenCalled()
	})

	it('moves by the given distance and stays within its range', () => {
		const { input } = render()
		const press = (key: string) => {
			input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
			flushSync()
		}
		press('ArrowRight')
		expect(input.value).toBe('70')
		press('ArrowRight')
		press('ArrowRight')
		expect(input.value).toBe('100')
		expect(input.getAttribute('aria-valuetext')).toBe('0:50')
	})
})
