import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ConnectedButtons from '#lib/components/ConnectedButtons.svelte'
import SplitButton from '#lib/components/SplitButton.svelte'
import { isSpaceKeyTarget } from '#lib/helpers/input.ts'

let component: Record<string, unknown> | undefined

afterEach(async () => {
	if (component) {
		await unmount(component)
		component = undefined
	}
	document.body.innerHTML = ''
})

describe('connected buttons', () => {
	it('is a named group of radio buttons with one selected', () => {
		const onchange = vi.fn()
		component = mount(ConnectedButtons, {
			target: document.body,
			props: {
				label: 'Views',
				items: [
					{ value: 'queue', label: 'Queue' },
					{ value: 'lyrics', label: 'Lyrics' },
				],
				value: 'queue',
				onchange,
			},
		})
		flushSync()

		const group = document.querySelector('[role="radiogroup"]')
		const [queue, lyrics] = document.querySelectorAll('input')
		expect(group?.getAttribute('aria-label')).toBe('Views')
		expect([queue?.checked, lyrics?.checked]).toEqual([true, false])
		expect(queue?.name).toBe(lyrics?.name)
		expect(isSpaceKeyTarget(queue)).toBe(true)

		lyrics?.click()
		flushSync()
		expect(onchange).toHaveBeenCalledExactlyOnceWith('lyrics')
		expect(lyrics?.checked).toBe(true)
	})
})

describe('split button', () => {
	const render = (disabled = false) => {
		const onclick = vi.fn()
		const action = vi.fn()
		component = mount(SplitButton, {
			target: document.body,
			props: {
				label: 'Play',
				icon: 'play',
				disabled,
				onclick,
				menuItems: [{ label: 'Play next', action }],
			},
		})
		flushSync()

		return { onclick, action }
	}

	it('keeps the main action apart from the menu', () => {
		const { onclick, action } = render()
		const [main, trigger] = document.querySelectorAll<HTMLButtonElement>('.np-button')

		main?.click()
		expect(onclick).toHaveBeenCalledTimes(1)
		expect(trigger?.getAttribute('aria-haspopup')).toBe('menu')

		const item = document.querySelector<HTMLElement>('[role="menuitem"]')
		item?.click()
		expect(action).toHaveBeenCalledTimes(1)
		expect(onclick).toHaveBeenCalledTimes(1)
		expect(isSpaceKeyTarget(item)).toBe(true)
	})

	it('disables both parts', () => {
		render(true)

		for (const button of document.querySelectorAll<HTMLButtonElement>('.np-button')) {
			expect(button.disabled).toBe(true)
		}
	})
})

describe('space key', () => {
	it('belongs to a button only for those who got there with the keyboard', () => {
		document.body.innerHTML = '<button type="button">Shuffle</button>'
		const button = document.querySelector('button')
		button?.dispatchEvent(new Event('pointerdown', { bubbles: true }))
		expect(isSpaceKeyTarget(button)).toBe(false)

		button?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
		expect(isSpaceKeyTarget(button)).toBe(true)
	})
})
