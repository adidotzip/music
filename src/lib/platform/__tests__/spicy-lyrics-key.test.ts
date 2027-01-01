import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { invokeNative } from '#lib/platform/desktop.ts'

vi.mock('#lib/platform/desktop.ts', () => ({ invokeNative: vi.fn() }))

const valid = { state: 'valid', isPersistent: true }
const invoke = vi.mocked(invokeNative)
let keys: typeof import('#lib/platform/spicy-lyrics-key.ts')

beforeEach(async () => {
	vi.resetModules()
	keys = await import('#lib/platform/spicy-lyrics-key.ts')
})

afterEach(() => {
	vi.resetAllMocks()
	localStorage.clear()
})

it('asks the native side only once', async () => {
	invoke.mockResolvedValue(valid)
	await Promise.all([keys.getSpicyLyricsKeyStatus(), keys.getSpicyLyricsKeyStatus()])
	await keys.getSpicyLyricsKeyStatus()

	expect(invoke.mock.calls).toEqual([['spicy_lyrics_key_status']])
})

it('asks again after the key was refused, or reading it failed', async () => {
	invoke.mockRejectedValueOnce(new Error('locked')).mockResolvedValue(valid)
	await expect(keys.getSpicyLyricsKeyStatus()).rejects.toThrow('locked')
	await keys.getSpicyLyricsKeyStatus()
	keys.invalidateSpicyLyricsKeyStatus()
	await keys.getSpicyLyricsKeyStatus()

	expect(invoke).toHaveBeenCalledTimes(3)
})

it('uses the result of the check when a key is saved, and keeps the key nowhere', async () => {
	invoke.mockResolvedValue(valid)
	await keys.saveSpicyLyricsKey('sl_sk_secret')

	expect(await keys.getSpicyLyricsKeyStatus()).toEqual(valid)
	expect(invoke.mock.calls).toEqual([['spicy_lyrics_key_save', { key: 'sl_sk_secret' }]])
	expect(JSON.stringify(localStorage)).not.toContain('sl_sk_secret')
})

it('keeps the previous state when another key is refused', async () => {
	invoke.mockResolvedValueOnce(valid).mockRejectedValueOnce('rejected')
	await keys.getSpicyLyricsKeyStatus()

	await expect(keys.saveSpicyLyricsKey('wrong')).rejects.toBe('rejected')
	expect(await keys.getSpicyLyricsKeyStatus()).toEqual(valid)
})

it('forgets the state with the key', async () => {
	invoke.mockResolvedValueOnce(valid).mockResolvedValueOnce(undefined)
	invoke.mockResolvedValue({ state: 'missing', isPersistent: true })
	await keys.getSpicyLyricsKeyStatus()
	await keys.removeSpicyLyricsKey()

	expect((await keys.getSpicyLyricsKeyStatus()).state).toBe('missing')
})
