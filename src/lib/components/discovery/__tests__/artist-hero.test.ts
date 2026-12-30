import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ArtistHero from '#lib/components/discovery/ArtistHero.svelte'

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

		expect(body.querySelectorAll('img')).toHaveLength(2)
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

	it('offers to play and shuffle only when there are songs', () => {
		const onplay = vi.fn()
		const body = render({ canPlay: false, onplay })
		const buttons = [...body.querySelectorAll('button')]

		expect(buttons).toHaveLength(2)
		expect(buttons.every((button) => button.disabled)).toBe(true)
	})
})
