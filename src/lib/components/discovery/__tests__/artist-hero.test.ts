import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ArtistHero from '#lib/components/discovery/ArtistHero.svelte'

const mainStore = vi.hoisted((): { pageArtworkSrc?: string } => ({}))
vi.mock('#lib/stores/main/use-store.ts', () => ({ useMainStore: () => mainStore }))

describe('artist header', () => {
	let component: Record<string, unknown> | undefined

	const render = (props: Partial<Parameters<typeof ArtistHero>[1]> = {}) => {
		component = mount(ArtistHero, {
			target: document.body,
			props: {
				name: 'Post Malone',
				canPlay: true,
				onplay: vi.fn(),
				onshuffle: vi.fn(),
				...props,
			},
		})
		flushSync()

		return document.body
	}

	afterEach(async () => {
		if (component) {
			await unmount(component)
		}
		document.body.innerHTML = ''
	})

	it('shows only what is known about the artist', () => {
		const body = render()

		expect(body.querySelector('h1')?.textContent).toContain('Post Malone')
		expect(body.querySelector('img')).toBeNull()
		expect(body.querySelector('[role="img"]')).toBeNull()
		expect(body.querySelectorAll('p')).toHaveLength(0)
	})

	it('shows the pictures, the badge, the facts and the biography', () => {
		const body = render({
			image: 'https://yt3.ggpht.com/a',
			banner: 'https://yt3.ggpht.com/b',
			isVerified: true,
			facts: ['36M subscribers', null],
			description: 'Biography',
		})

		expect(body.querySelectorAll('img')).toHaveLength(1)
		expect(body.querySelector('img')?.src).toBe('https://yt3.ggpht.com/b')
		expect(body.querySelector('[role="img"]')).not.toBeNull()
		expect([...body.querySelectorAll('p')].map((p) => p.textContent?.trim())).toEqual([
			'36M subscribers',
			'Biography',
		])
	})

	it('replaces a broken picture with the placeholder', () => {
		const body = render({ image: 'https://yt3.ggpht.com/broken' })
		body.querySelector('img')?.dispatchEvent(new Event('error'))
		flushSync()

		expect(body.querySelector('img')).toBeNull()
	})

	it('falls back to the portrait when the banner is broken', () => {
		const body = render({
			image: 'https://yt3.ggpht.com/a',
			banner: 'https://yt3.ggpht.com/broken',
		})
		body.querySelector('img')?.dispatchEvent(new Event('error'))
		flushSync()

		expect(body.querySelector('img')?.src).toBe('https://yt3.ggpht.com/a')
	})

	it('offers its picture as the color of the page until it is gone', async () => {
		render({ image: 'https://yt3.ggpht.com/a' })
		expect(mainStore.pageArtworkSrc).toBe('https://yt3.ggpht.com/a')

		await unmount(component as Record<string, unknown>)
		component = undefined
		expect(mainStore.pageArtworkSrc).toBeUndefined()
	})

	it('offers a radio only for artists that can be streamed', () => {
		const onradio = vi.fn()
		const body = render({ onradio })
		const buttons = [...body.querySelectorAll('button')]
		buttons[0]?.click()

		expect(buttons).toHaveLength(3)
		expect(onradio).toHaveBeenCalledOnce()
	})

	it('offers to play and shuffle only when there are songs', () => {
		const onplay = vi.fn()
		const body = render({ canPlay: false, onplay })
		const buttons = [...body.querySelectorAll('button')]

		expect(buttons).toHaveLength(2)
		expect(buttons.every((button) => button.disabled)).toBe(true)
	})
})
