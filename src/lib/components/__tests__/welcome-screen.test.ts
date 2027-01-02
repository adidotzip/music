import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import WelcomeScreen from '#lib/components/WelcomeScreen.svelte'

let component: Record<string, unknown> | undefined

const closePage = async () => {
	if (component) {
		await unmount(component)
		component = undefined
	}
	document.body.innerHTML = ''
}

const openPage = async () => {
	await closePage()
	component = mount(WelcomeScreen, { target: document.body })
	flushSync()

	return document.querySelector('dialog')
}

beforeEach(() => {
	localStorage.clear()
	vi.spyOn(HTMLDialogElement.prototype, 'showModal').mockImplementation(() => {})
})

afterEach(async () => {
	await closePage()
	vi.restoreAllMocks()
})

it('greets until it was finished, also when the page loads again in between', async () => {
	expect(await openPage()).not.toBeNull()
	// Stored by the app itself on every start.
	localStorage.setItem('snaeplayer-player.queueRows', '{}')
	const dialog = await openPage()
	expect(dialog).not.toBeNull()

	const buttons = dialog?.querySelectorAll('button') ?? []
	buttons[buttons.length - 1]?.click()
	expect(await openPage()).toBeNull()
})

it('does not greet those who used the app before', async () => {
	localStorage.setItem('snaeplayer-player.volume', '50')

	expect(await openPage()).toBeNull()
})
