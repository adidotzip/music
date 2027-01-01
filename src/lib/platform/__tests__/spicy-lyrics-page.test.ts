import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const page = readFileSync('static/spicy-lyrics.js', 'utf8')
const KEY = /sl_pk_[\w-]+/

interface PageWindow extends Window {
	spicyLyrics: {
		request: (request: Record<string, unknown>) => {
			isCheckVisible: boolean
			answer?: { value?: unknown; error?: string }
		}
	}
}

/** What the page of the website does for the installed apps, with an SDK of the test. */
describe('the page for the installed apps', () => {
	const sdk = { getLyrics: vi.fn(), search: vi.fn(), destroy: vi.fn() }
	const load = vi.fn()
	let options: { onChallenge: (isVisible: boolean) => void }

	const request = (id: number, method = 'getLyrics') =>
		(window as unknown as PageWindow).spicyLyrics.request({
			id,
			method,
			argument: 'song',
			checkMessage: 'Click the box',
		})

	beforeEach(() => {
		vi.resetAllMocks()
		document.body.innerHTML = '<p id="message"></p><div id="check"></div>'
		load.mockResolvedValue({
			createClient: (given: typeof options) => {
				options = given

				return sdk
			},
		})
		// Nothing but the import differs from what the website serves.
		const script = page.replace('await import(', 'await load(')
		expect(script).not.toBe(page)
		new Function('load', script)(load)
	})

	it('uses the key of the website', () => {
		const website = readFileSync('src/lib/discovery/lyrics/spicy-lyrics-sdk.ts', 'utf8')

		expect(KEY.exec(page)?.[0]).toBe(KEY.exec(website)?.[0])
	})

	it('asks once and keeps the answer for a script that runs late', async () => {
		sdk.getLyrics.mockResolvedValue({ Type: 'Line' })
		expect(request(1)).toEqual({ isCheckVisible: false, answer: undefined })
		await vi.waitFor(() => expect(request(1).answer).toEqual({ value: { Type: 'Line' } }))

		expect(request(1).answer).toEqual({ value: { Type: 'Line' } })
		expect(sdk.getLyrics.mock.calls).toEqual([['song']])
	})

	it('forgets old answers', async () => {
		sdk.getLyrics.mockResolvedValue({})
		for (let id = 0; id < 40; id += 1) {
			request(id)
		}
		await vi.waitFor(() => expect(request(39).answer).toBeDefined())
		sdk.getLyrics.mockClear()
		request(40)
		await vi.waitFor(() => expect(request(40).answer).toBeDefined())

		expect(request(0).answer).toBeUndefined()
	})

	it('reports the code of an error, and nothing but the two methods', async () => {
		sdk.getLyrics.mockRejectedValue(
			Object.assign(new Error('None'), { code: 'lyrics_not_found' }),
		)
		request(1)
		request(2, 'destroy')

		await vi.waitFor(() => expect(request(1).answer).toEqual({ error: 'lyrics_not_found' }))
		expect(request(2, 'destroy').answer).toEqual({ error: 'invalid_argument' })
		expect(sdk.destroy).not.toHaveBeenCalled()
	})

	it('loads the SDK again after it could not be loaded', async () => {
		load.mockRejectedValueOnce(new TypeError('Failed to fetch module'))
		sdk.getLyrics.mockResolvedValue({})
		request(1)
		await vi.waitFor(() => expect(request(1).answer).toEqual({ error: 'network_error' }))
		request(2)

		await vi.waitFor(() => expect(request(2).answer).toEqual({ value: {} }))
		expect(new Set(load.mock.calls.flat()).size).toBe(2)
	})

	it('says when the check needs a click', async () => {
		sdk.getLyrics.mockReturnValue(new Promise(() => {}))
		request(1)
		await vi.waitFor(() => expect(options).toBeDefined())
		options.onChallenge(true)

		expect(request(1).isCheckVisible).toBe(true)
		expect(document.querySelector('#message')?.textContent).toBe('Click the box')
	})
})
