import { afterEach, describe, expect, it, vi } from 'vitest'
import {
	getNativeDirectoryRelation,
	isSameNativeFile,
	type NativeDirectory,
	type NativeFile,
	readNativeTags,
} from '../native-file.ts'
import { getNativeAccessError } from '../native-library.ts'

const STORAGE = 'content://com.android.externalstorage.documents'

const directory = (id: string, provider = STORAGE): NativeDirectory => ({
	kind: 'native-directory',
	uri: `${provider}/tree/${encodeURIComponent(id)}`,
	name: id,
})
const file = (tree: string, id: string): NativeFile => ({
	kind: 'native-file',
	uri: `${directory(tree).uri}/document/${encodeURIComponent(id)}`,
	name: 'song.mp3',
	size: 1,
	lastModified: 0,
})

const createFrame = (header: unknown, body: number[]): ArrayBuffer => {
	const json = new TextEncoder().encode(JSON.stringify(header))
	const frame = new Uint8Array(4 + json.length + body.length)
	new DataView(frame.buffer).setUint32(0, json.length, true)
	frame.set(json, 4)
	frame.set(body, 4 + json.length)

	return frame.buffer
}

describe('native library', () => {
	afterEach(() => {
		vi.restoreAllMocks()
	})

	it.each([
		['existing', 'primary:Music', 'primary:Music'],
		['child', 'primary:Music', 'primary:Music/Rock'],
		['parent', 'primary:Music/Rock', 'primary:Music'],
		['child', 'primary:', 'primary:Music'],
		[undefined, 'primary:Music', 'primary:Music Videos'],
		[undefined, 'primary:Music', '1A2B-3C4D:Music'],
	])('is %s for %s and %s', (relation, existing, added) => {
		expect(getNativeDirectoryRelation(directory(existing), directory(added))).toBe(relation)
	})

	it('does not guess how folders of other providers relate', () => {
		const provider = 'content://com.example.cloud'

		expect(
			getNativeDirectoryRelation(directory('a', provider), directory('a/b', provider)),
		).toBeUndefined()
		expect(
			getNativeDirectoryRelation(directory('primary:a', provider), directory('primary:a')),
		).toBeUndefined()
	})

	it('recognizes a file that is reached through another folder', () => {
		const id = 'primary:Music/Rock/song.mp3'

		expect(isSameNativeFile(file('primary:Music/Rock', id), file('primary:Music', id))).toBe(
			true,
		)
		expect(
			isSameNativeFile(
				file('primary:Music', id),
				file('primary:Music', 'primary:Music/song.mp3'),
			),
		).toBe(false)
	})

	it('reads tags and cover of a file', async () => {
		const response = createFrame({ title: 'Song', pictureType: 'image/png' }, [1, 2, 3])
		const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(response))
		const song = file('primary:Music', 'primary:Music/a & b.mp3')

		const { tags, picture } = await readNativeTags(song)

		expect(fetchMock).toHaveBeenCalledWith(
			`http://library.localhost/tags?${encodeURIComponent(song.uri)}`,
		)
		expect(tags.title).toBe('Song')
		expect(picture).toMatchObject({ size: 3, type: 'image/png' })
	})

	it('rejects files that cannot be read', async () => {
		vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('gone', { status: 404 }))

		await expect(readNativeTags(file('primary:Music', 'x'))).rejects.toThrow('gone')
	})

	it('knows why access failed', () => {
		expect(getNativeAccessError({ code: 'permission-denied' })).toBe('permission-denied')
		expect(getNativeAccessError('failed')).toBe('error')
	})
})
